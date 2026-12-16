// =========================================================================
// SOLICITUDES DE EDICIÓN DE TÉCNICOS Y BANDEJA DE REVISIÓN
// =========================================================================
import {
  collection,
  addDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import { db } from "./firebase-init.js";
import { state, switchTab } from "./state.js";
import { escapeHTML, showToast } from "./utils.js";
import { logAudit } from "./audit.js";
import { initReviewFormEvents } from "./forms/form-solicitud.js";

function buildChangesSummary(req) {
  const orig = req.originalData || {};
  const prop = req.proposedData || {};
  const diffs = [];

  if (req.requestKind === "stock_piezas") {
    diffs.push(`Cantidad en stock: ${orig.qty ?? 0} → ${prop.qty ?? 0}`);
    return diffs;
  }

  if (req.requestKind === "salida_piezas") {
    const outQty = prop.outQty ?? 1;
    const rem = prop.remainingQty ?? 0;
    diffs.push(
      `Salida de ${outQty} unidad(es) · Motivo: ${prop.reasonType || "-"} · Destino: ${prop.recipient || "-"}`
    );
    diffs.push(
      rem <= 0 || !orig.noSerial
        ? "Acción al aprobar: Eliminar del listado activo"
        : `Acción al aprobar: Reducir stock (${orig.qty ?? 0} → ${rem})`
    );
    return diffs;
  }

  if (req.requestKind === "despiece_equipo") {
    const count = Array.isArray(orig.parts) ? orig.parts.length : 0;
    diffs.push(`Extraer ${count} pieza(s) interna(s) al inventario individual y marcar equipo como "Para Despiece"`);
    return diffs;
  }

  const fieldLabels = {
    name: "Nombre",
    category: "Categoría",
    type: "Tipo",
    brand: "Marca/Modelo",
    serial: "Serial",
    noSerial: "Sin Serial",
    qty: "Cantidad",
    status: "Estado",
    location: "Ubicación",
    notes: "Observaciones"
  };

  for (const [key, label] of Object.entries(fieldLabels)) {
    if (!(key in prop)) continue;
    const oldVal = orig[key] ?? "";
    const newVal = prop[key] ?? "";
    if (String(oldVal) !== String(newVal)) {
      if (key === "noSerial") {
        diffs.push(`${label}: ${oldVal ? "Sí" : "No"} → ${newVal ? "Sí" : "No"}`);
      } else {
        diffs.push(`${label}: "${oldVal || "-"}" → "${newVal || "-"}"`);
      }
    }
  }

  if (req.targetCollection === "equipos" && Array.isArray(prop.parts)) {
    const oldParts = Array.isArray(orig.parts) ? orig.parts : [];
    const newParts = prop.parts;
    if (JSON.stringify(oldParts) !== JSON.stringify(newParts)) {
      diffs.push(`Piezas internas: ${oldParts.length} → ${newParts.length} componente(s) modificados`);
    }
  }

  return diffs;
}

export async function createEditRequest({
  targetCollection,
  targetId,
  targetCode,
  targetName,
  requestKind,
  reason,
  originalData,
  proposedData
}) {
  // Bloquear si ya existe cualquier solicitud pendiente sobre este registro
  const existingPending = state.editRequestsList.find(
    (r) =>
      r.targetCollection === targetCollection &&
      r.targetId === targetId &&
      r.status === "pendiente"
  );
  if (existingPending) {
    alert(
      `Este registro (${targetCode} - ${targetName}) ya tiene una solicitud de modificación activa pendiente de aprobación. No se puede modificar hasta que el Administrador la resuelva.`
    );
    return false;
  }

  const diffs = buildChangesSummary({
    targetCollection,
    requestKind,
    originalData,
    proposedData
  });

  if (diffs.length === 0) {
    alert("No se detectaron cambios respecto a los datos actuales del registro.");
    return false;
  }

  const payload = {
    targetCollection,
    targetId,
    targetCode,
    targetName,
    requestKind,
    reason: reason || "Corrección solicitada por técnico",
    originalData,
    proposedData,
    changesSummary: diffs,
    status: "pendiente",
    requestedByUid: state.currentUser.uid,
    requestedByEmail: state.currentUser.email,
    createdAt: serverTimestamp(),
    reviewedByEmail: "",
    reviewedAt: null,
    adminComment: ""
  };

  await addDoc(collection(db, "solicitudes_edicion"), payload);

  await logAudit(
    "SOLICITUD DE EDICIÓN",
    targetCode,
    `Técnico solicitó edición en "${targetName}": ${diffs.join("; ")}. Motivo: ${payload.reason}`,
    false
  );

  showToast(
    "Solicitud enviada al Administrador",
    `Se notificó al administrador para aprobar los cambios en ${targetCode}.`,
    "success"
  );
  return true;
}

export function updateAdminNotificationUI() {
  const isAdmin = state.currentRole === "admin";
  const pendingCount = state.editRequestsList.filter((r) => r.status === "pendiente").length;

  const bellBtn = document.getElementById("btn-admin-notif-bell");
  const bellBadge = document.getElementById("admin-notif-count");
  const banner = document.getElementById("admin-pending-banner");
  const bannerText = document.getElementById("admin-pending-banner-text");
  const tabBadge = document.getElementById("tab-req-badge");

  if (tabBadge) {
    if (pendingCount > 0) {
      tabBadge.textContent = pendingCount;
      tabBadge.classList.remove("hidden");
    } else {
      tabBadge.classList.add("hidden");
    }
  }

  if (!isAdmin || pendingCount === 0) {
    if (bellBtn) bellBtn.classList.add("hidden");
    if (banner) banner.classList.add("hidden");
    return;
  }

  if (bellBtn) bellBtn.classList.remove("hidden");
  if (bellBadge) {
    bellBadge.textContent = pendingCount;
    bellBadge.classList.remove("hidden");
  }

  if (banner && bannerText) {
    bannerText.textContent =
      pendingCount === 1
        ? "Notificación: Hay 1 solicitud de edición de un técnico esperando aprobación."
        : `Notificación: Hay ${pendingCount} solicitudes de edición de técnicos esperando aprobación.`;
    banner.classList.remove("hidden");
  }
}

export function renderEditRequests() {
  const tbody = document.getElementById("requests-tbody");
  if (!tbody) return;

  const isAdmin = state.currentRole === "admin";
  const statusFilter = document.getElementById("req-filter-status")?.value || "";

  const titleEl = document.getElementById("req-section-title");
  const subtitleEl = document.getElementById("req-section-subtitle");
  if (titleEl && subtitleEl) {
    if (isAdmin) {
      titleEl.textContent = "Bandeja de Aprobación de Ediciones (Administrador)";
      subtitleEl.textContent = "Revise los cambios solicitados por los técnicos y decida si aprueba o rechaza cada modificación.";
    } else {
      titleEl.textContent = "Mis Solicitudes de Edición";
      subtitleEl.textContent = "Historial y estado de las solicitudes de cambio enviadas al administrador.";
    }
  }

  const filtered = state.editRequestsList.filter((req) => {
    if (!statusFilter) return true;
    return req.status === statusFilter;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center">No hay solicitudes de edición en esta vista.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map((req) => {
      const dateStr = req.createdAt?.toDate
        ? req.createdAt.toDate().toLocaleString("es-VE")
        : "Sincronizando...";

      const kindLabel =
        req.requestKind === "salida_piezas"
          ? "📤 Salida de Pieza"
          : req.requestKind === "stock_piezas"
          ? "Ajuste de Stock"
          : req.requestKind === "despiece_equipo"
          ? "Despiece de Equipo"
          : req.targetCollection === "equipos"
          ? "Edición de Equipo"
          : "Edición de Pieza";

      const summaryList = Array.isArray(req.changesSummary) ? req.changesSummary : buildChangesSummary(req);

      let statusHTML = `<span class="status-pill status-revision">Pendiente</span>`;
      if (req.status === "aprobada") {
        statusHTML = `<span class="status-pill status-nuevo">Aprobada</span>`;
      } else if (req.status === "rechazada") {
        statusHTML = `<span class="status-pill status-danado">Rechazada</span>`;
      }

      const printBtnHTML =
        req.requestKind === "salida_piezas"
          ? `<button class="btn btn-warning btn-xs" onclick="window.printSalidaFromRequest('${req.id}')" title="Imprimir comprobante de salida">🖨️ Imprimir</button>`
          : "";

      const actionsHTML = `
        <div class="action-btns">
          ${printBtnHTML}
          ${
            isAdmin && req.status === "pendiente"
              ? `<button class="btn btn-primary btn-xs" onclick="window.openRequestReview('${req.id}')">Revisar y Aprobar</button>`
              : `<button class="btn btn-outline btn-xs" onclick="window.openRequestReview('${req.id}')">Ver Detalle</button>`
          }
        </div>
      `;

      return `
      <tr>
        <td>${dateStr}</td>
        <td><strong>${escapeHTML(req.requestedByEmail || "-")}</strong></td>
        <td>
          <span class="code-badge">${escapeHTML(req.targetCode)}</span><br>
          <strong>${escapeHTML(req.targetName)}</strong><br>
          <small style="color:#64748b">${escapeHTML(kindLabel)}</small>
        </td>
        <td>
          <div style="font-size:0.83rem; margin-bottom:4px;"><strong>Motivo:</strong> ${escapeHTML(req.reason || "-")}</div>
          <ul style="padding-left:16px; margin:0; font-size:0.8rem; color:#334155;">
            ${summaryList.map((d) => `<li>${escapeHTML(d)}</li>`).join("")}
          </ul>
          ${
            req.adminComment
              ? `<div style="margin-top:5px; font-size:0.78rem; color:#1e3a8a;"><strong>Respuesta Admin:</strong> ${escapeHTML(req.adminComment)}</div>`
              : ""
          }
        </td>
        <td>
          ${statusHTML}
          ${
            req.reviewedByEmail
              ? `<br><small style="color:#64748b">Por: ${escapeHTML(req.reviewedByEmail)}</small>`
              : ""
          }
        </td>
        <td>${actionsHTML}</td>
      </tr>
    `;
    })
    .join("");
}

export function initRequestsEvents() {
  initReviewFormEvents();

  const filterSelect = document.getElementById("req-filter-status");
  if (filterSelect) {
    filterSelect.addEventListener("change", renderEditRequests);
  }

  const bellBtn = document.getElementById("btn-admin-notif-bell");
  if (bellBtn) {
    bellBtn.addEventListener("click", () => {
      if (filterSelect) filterSelect.value = "pendiente";
      renderEditRequests();
      switchTab("tab-solicitudes");
    });
  }

  const bannerBtn = document.getElementById("btn-banner-open-requests");
  if (bannerBtn) {
    bannerBtn.addEventListener("click", () => {
      if (filterSelect) filterSelect.value = "pendiente";
      renderEditRequests();
      switchTab("tab-solicitudes");
    });
  }
}
