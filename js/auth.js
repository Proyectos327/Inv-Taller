// =========================================================================
// AUTENTICACIÓN ESTRICTA POR SESIÓN Y VERIFICACIÓN DE PERFIL EN SERVIDOR
// =========================================================================
import {
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import { auth, authPersistenceReady, db } from "./firebase-init.js";
import {
  state,
  dom,
  showView,
  showLoginError,
  hideLoginError,
  clearSubscriptions,
  updateConnectionBadge,
  switchTab,
  LOCAL_CACHE_KEY
} from "./state.js";
import { logAudit } from "./audit.js";
import { loadLocalSnapshot, refreshAllViews, subscribeToData } from "./sync.js";


function resetSessionUIState() {
  state.inventoryList = [];
  state.equipmentList = [];
  state.editRequestsList = [];
  state.auditList = [];
  try { localStorage.removeItem(LOCAL_CACHE_KEY); } catch (_) {}
  document.querySelectorAll(".modal-backdrop").forEach((m) => m.classList.add("hidden"));
  const bellBtn = document.getElementById("btn-admin-notif-bell");
  const banner = document.getElementById("admin-pending-banner");
  const tabBadge = document.getElementById("tab-req-badge");
  if (bellBtn) bellBtn.classList.add("hidden");
  if (banner) banner.classList.add("hidden");
  if (tabBadge) tabBadge.classList.add("hidden");
}

function purgeLegacyProfileCaches() {
  try {
    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith("inv_taller_profile_") || k.startsWith("firebase:authUser:"))) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch (_) {}
}

export function applyRoleInterface(user, profile) {
  const isAdmin = state.currentRole === "admin";
  document.getElementById("current-user-email").textContent = profile.name
    ? `${profile.name} (${user.email})`
    : user.email;

  const roleBadge = document.getElementById("current-user-role");
  const topbar = document.getElementById("main-topbar");

  if (isAdmin) {
    roleBadge.textContent = "Administrador";
    roleBadge.classList.add("role-admin");
    topbar.classList.add("topbar-admin");
    document.querySelectorAll(".admin-only").forEach((el) => el.classList.remove("hidden"));
  } else {
    roleBadge.textContent = "Técnico";
    roleBadge.classList.remove("role-admin");
    topbar.classList.remove("topbar-admin");
    document.querySelectorAll(".admin-only").forEach((el) => el.classList.add("hidden"));
    switchTab("tab-general");
  }
}

export async function initAuth() {
  purgeLegacyProfileCaches();
  await authPersistenceReady;

  // Garantizar que al recargar la página no quede ninguna sesión previa activa
  if (auth.currentUser) {
    try {
      await signOut(auth);
    } catch (_) {}
  }

  onAuthStateChanged(auth, async (user) => {
    clearSubscriptions();

    if (!user) {
      state.currentUser = null;
      state.currentRole = null;
      resetSessionUIState();
      showView(dom.loginView);
      return;
    }

    state.currentUser = user;

    // Verificación obligatoria en Firestore antes de abrir el entorno
    try {
      const userDocRef = doc(db, "usuarios", user.uid);
      const userSnap = await getDoc(userDocRef);

      if (!userSnap.exists() || userSnap.data()?.active === false) {
        state.currentRole = null;
        document.getElementById("unassigned-email").textContent = user.email || "Cuenta sin correo";
        document.getElementById("unassigned-uid").textContent = user.uid;
        showView(dom.unassignedView);
        return;
      }

      const profile = userSnap.data() || {};
      state.currentRole = profile.role === "admin" ? "admin" : "user";

      applyRoleInterface(user, profile);
      if (loadLocalSnapshot()) {
        refreshAllViews();
      }
      updateConnectionBadge();
      showView(dom.appView);
      subscribeToData();
    } catch (err) {
      console.error("Error verificando perfil:", err);
      const code = err?.code || "";
      if (code === "permission-denied") {
        showLoginError("Permisos insuficientes en la base de datos para leer el perfil. Revise las reglas de acceso.");
      } else if (code === "unavailable") {
        showLoginError("Sin conexión con el servidor para validar sus credenciales.");
      } else {
        showLoginError("No se pudieron verificar los permisos de la cuenta en el programa.");
      }
      try {
        await signOut(auth);
      } catch (_) {}
      showView(dom.loginView);
    }
  });

  dom.loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.isLoggingIn) return;
    hideLoginError();

    const email = document.getElementById("login-email").value.trim();
    const pass = document.getElementById("login-pass").value;

    if (!email || !pass) {
      showLoginError("Debe ingresar su correo electrónico y contraseña.");
      return;
    }

    state.isLoggingIn = true;
    dom.btnLogin.disabled = true;
    const prevBtnText = dom.btnLogin.textContent;
    dom.btnLogin.textContent = "Verificando acceso...";

    try {
      await authPersistenceReady;
      const cred = await signInWithEmailAndPassword(auth, email, pass);
      const snap = await getDoc(doc(db, "usuarios", cred.user.uid));
      if (snap.exists() && snap.data()?.active !== false) {
        const roleLabel = snap.data()?.role === "admin" ? "ADMINISTRADOR" : "TÉCNICO";
        await logAudit("INICIO DE SESIÓN", "PROGRAMA", `Acceso autorizado al entorno (${roleLabel}).`, false, roleLabel);
      }
      dom.loginForm.reset();
    } catch (err) {
      console.error("Error de inicio de sesión:", err);
      const code = err?.code || "";
      if (
        code === "auth/invalid-credential" ||
        code === "auth/user-not-found" ||
        code === "auth/wrong-password" ||
        code === "auth/invalid-email"
      ) {
        showLoginError("Acceso denegado: Verifique su correo electrónico o contraseña.");
      } else if (code === "auth/too-many-requests") {
        showLoginError("Demasiados intentos fallidos. Espere unos minutos e intente de nuevo.");
      } else if (code === "auth/network-request-failed") {
        showLoginError("Error de red al conectar con el programa. Revise su conexión a internet.");
      } else {
        showLoginError("No fue posible iniciar sesión en este momento.");
      }
    } finally {
      state.isLoggingIn = false;
      dom.btnLogin.disabled = false;
      dom.btnLogin.textContent = prevBtnText;
    }
  });

  document.getElementById("btn-logout").addEventListener("click", async () => {
    if (state.currentUser && state.currentRole && navigator.onLine) {
      await logAudit("CIERRE DE SESIÓN", "PROGRAMA", "El usuario cerró sesión manualmente.");
    }
    await signOut(auth);
  });

  document.getElementById("btn-unassigned-logout").addEventListener("click", async () => {
    await signOut(auth);
  });

  document.getElementById("btn-change-pass").addEventListener("click", async () => {
    if (!state.currentUser?.email) return;
    if (confirm(`¿Desea recibir un enlace seguro en ${state.currentUser.email} para cambiar su contraseña?`)) {
      try {
        await sendPasswordResetEmail(auth, state.currentUser.email);
        alert("Se ha enviado un enlace de actualización de contraseña a su correo electrónico.");
        await logAudit("SOLICITUD CAMBIO CLAVE", "SEGURIDAD", "Solicitó enlace de cambio de contraseña a su correo.");
      } catch (err) {
        alert("No se pudo enviar el enlace de actualización: " + (err?.message || "Error inesperado"));
      }
    }
  });
}
