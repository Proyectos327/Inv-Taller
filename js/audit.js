// =========================================================================
// BITÁCORA DE AUDITORÍA (ACCESOS Y ACCIONES — CONSULTA BAJO DEMANDA)
// =========================================================================
import {
  collection,
  addDoc,
  getDocs,
  query,
  orderBy,
  limit,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import { db } from "./firebase-init.js";
import { state } from "./state.js";
import { escapeHTML } from "./utils.js";

export async function logAudit(actionType, itemCode, details, isCritical = false, forcedRole = null) {
  try {
    const roleLabel = forcedRole || (state.currentRole === "admin" ? "ADMINISTRADOR" : "TÉCNICO");
    await addDoc(collection(db, "auditoria"), {
      timestamp: serverTimestamp(),
      userEmail: state.currentUser ? state.currentUser.email : "Desconocido",
      userRole: roleLabel,
      actionType,
      itemCode,
      details,
      isCritical
    });
  } catch (error) {
    console.error("Error guardando bitácora:", error);
  }
}

export async function loadAuditOnce(limitCount = 120) {
  if (state.currentRole !== "admin") return;
  const tbody = document.getElementById("audit-tbody");
  try {
    const qAudit = query(collection(db, "auditoria"), orderBy("timestamp", "desc"), limit(limitCount));
    const snap = await getDocs(qAudit);
    state.auditList = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderAudit();
  } catch (err) {
    console.error("Error consultando bitácora:", err);
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="6" class="text-center">No se pudo cargar la bitácora (sin conexión o sin caché).</td></tr>`;
    }
  }
}

export function renderAudit() {
  const tbody = document.getElementById("audit-tbody");
  if (state.auditList.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center">Aún no hay registros en la bitácora.</td></tr>`;
    return;
  }

  tbody.innerHTML = state.auditList
    .map((log) => {
      const dateStr = log.timestamp?.toDate
        ? log.timestamp.toDate().toLocaleString("es-VE")
        : "Sincronizando...";
      let tagClass = "audit-tag";
      if (log.isCritical) tagClass += " audit-critical";
      else if (log.actionType.includes("SESIÓN")) tagClass += " audit-login";

      return `
      <tr>
        <td>${dateStr}</td>
        <td><strong>${escapeHTML(log.userEmail)}</strong></td>
        <td><span class="audit-tag">${escapeHTML(log.userRole || "-")}</span></td>
        <td><span class="${tagClass}">${escapeHTML(log.actionType)}</span></td>
        <td><code>${escapeHTML(log.itemCode || "-")}</code></td>
        <td>${escapeHTML(log.details)}</td>
      </tr>
    `;
    })
    .join("");
}

export function initAuditEvents() {
  const btnRefreshAudit = document.getElementById("btn-refresh-audit");
  if (btnRefreshAudit) {
    btnRefreshAudit.addEventListener("click", () => loadAuditOnce(120));
  }
}
