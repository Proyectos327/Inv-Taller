// =========================================================================
// SINCRONIZACIÓN LOCAL-FIRST + INCREMENTAL (AHORRO DE LECTURAS)
// =========================================================================
import {
  collection,
  onSnapshot,
  query,
  orderBy,
  where
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import { db } from "./firebase-init.js";
import { LOCAL_CACHE_KEY, state, switchTab, updateConnectionBadge } from "./state.js";
import { loadAuditOnce } from "./audit.js";
import { playNotificationSound, showToast } from "./utils.js";
import { renderEditRequests, updateAdminNotificationUI } from "./requests.js";

let refreshCallback = null;

export function setRefreshCallback(fn) {
  refreshCallback = fn;
}

export function refreshAllViews() {
  if (typeof refreshCallback === "function") {
    refreshCallback();
  }
}

export function saveLocalSnapshot() {
  try {
    const payload = {
      savedAt: Date.now(),
      inventoryList: state.inventoryList,
      equipmentList: state.equipmentList
    };
    localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(payload));
  } catch (_) {}
}

export function loadLocalSnapshot() {
  try {
    const raw = localStorage.getItem(LOCAL_CACHE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    let loaded = false;
    if (Array.isArray(parsed.inventoryList) && parsed.inventoryList.length > 0) {
      state.inventoryList = parsed.inventoryList;
      loaded = true;
    }
    if (Array.isArray(parsed.equipmentList) && parsed.equipmentList.length > 0) {
      state.equipmentList = parsed.equipmentList;
      loaded = true;
    }
    return loaded;
  } catch (_) {
    return false;
  }
}

export function subscribeToData() {
  if (loadLocalSnapshot()) {
    refreshAllViews();
  }
  updateConnectionBadge();

  const qInv = query(collection(db, "inventario"), orderBy("name", "asc"));
  const unsubInv = onSnapshot(
    qInv,
    { includeMetadataChanges: true },
    (snapshot) => {
      state.invFromCache = snapshot.metadata.fromCache;
      state.inventoryList = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      saveLocalSnapshot();
      refreshAllViews();
      updateConnectionBadge();
    },
    (err) => {
      console.error("Error escuchando inventario:", err);
      state.invFromCache = true;
      updateConnectionBadge();
      if (state.inventoryList.length === 0) {
        document.getElementById("inventory-tbody").innerHTML =
          `<tr><td colspan="9" class="text-center">No se pudo cargar el inventario de piezas.</td></tr>`;
      }
    }
  );
  state.unsubscribers.push(unsubInv);

  const qEq = query(collection(db, "equipos"), orderBy("name", "asc"));
  const unsubEq = onSnapshot(
    qEq,
    { includeMetadataChanges: true },
    (snapshot) => {
      state.eqFromCache = snapshot.metadata.fromCache;
      state.equipmentList = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      saveLocalSnapshot();
      refreshAllViews();
      updateConnectionBadge();
    },
    (err) => {
      console.error("Error escuchando equipos:", err);
      state.eqFromCache = true;
      updateConnectionBadge();
      if (state.equipmentList.length === 0) {
        document.getElementById("equipos-tbody").innerHTML =
          `<tr><td colspan="8" class="text-center">No se pudieron cargar los equipos. Verifique firestore.rules.</td></tr>`;
      }
    }
  );
  state.unsubscribers.push(unsubEq);

  // Suscripción en tiempo real a solicitudes de edición
  // Nota: Para técnicos se filtra por requestedByUid y se ordena en cliente para evitar requerir índice compuesto en Firestore.
  const isAdmin = state.currentRole === "admin";
  const qReq = isAdmin
    ? query(collection(db, "solicitudes_edicion"), orderBy("createdAt", "desc"))
    : query(
        collection(db, "solicitudes_edicion"),
        where("requestedByUid", "==", state.currentUser.uid)
      );

  const unsubReq = onSnapshot(
    qReq,
    (snapshot) => {
      const prevMap = new Map(state.editRequestsList.map((r) => [r.id, r]));
      const nextList = snapshot.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => {
          const tA = a.createdAt?.toMillis ? a.createdAt.toMillis() : Date.now();
          const tB = b.createdAt?.toMillis ? b.createdAt.toMillis() : Date.now();
          return tB - tA;
        });

      if (state.initialRequestsLoaded && !snapshot.metadata.fromCache) {
        snapshot.docChanges().forEach((change) => {
          const data = { id: change.doc.id, ...change.doc.data() };
          if (isAdmin && change.type === "added" && data.status === "pendiente") {
            playNotificationSound();
            showToast(
              "Nueva Solicitud de Edición",
              `${data.requestedByEmail} solicitó modificar ${data.targetCode} (${data.targetName}).`,
              "warning",
              () => {
                const filterSel = document.getElementById("req-filter-status");
                if (filterSel) filterSel.value = "pendiente";
                renderEditRequests();
                switchTab("tab-solicitudes");
              }
            );
          } else if (!isAdmin && change.type === "modified") {
            const oldDoc = prevMap.get(data.id);
            if (oldDoc && oldDoc.status === "pendiente" && data.status !== "pendiente") {
              playNotificationSound();
              const approved = data.status === "aprobada";
              showToast(
                approved ? "Solicitud Aprobada" : "Solicitud Rechazada",
                approved
                  ? `El administrador aprobó tu edición en ${data.targetCode}.`
                  : `El administrador rechazó tu edición en ${data.targetCode}.`,
                approved ? "success" : "danger",
                () => switchTab("tab-solicitudes")
              );
            }
          }
        });
      }

      state.editRequestsList = nextList;
      state.initialRequestsLoaded = true;
      updateAdminNotificationUI();
      renderEditRequests();
    },
    (err) => {
      console.error("Error escuchando solicitudes_edicion:", err);
    }
  );
  state.unsubscribers.push(unsubReq);

  if (isAdmin) {
    loadAuditOnce(120);
  }
}
