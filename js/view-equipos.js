// =========================================================================
// EQUIPOS COMPLETOS (TABLA, DETALLE Y DESPIECE / SOLICITUD)
// =========================================================================
import {
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import { db } from "./firebase-init.js";
import { getCategoryPrefix, getPendingRequestForTarget, state } from "./state.js";
import { escapeHTML, formatSerialHTML, generateRandomCode, getStatusClass } from "./utils.js";
import { logAudit } from "./audit.js";
import { createEditRequest } from "./requests.js";
import { initEquipFormEvents, openEditEquipModal } from "./forms/form-equipo.js";

const detailModal = document.getElementById("equip-detail-modal");

export function renderEquipos() {
  const tbody = document.getElementById("equipos-tbody");
  const term = document.getElementById("eq-search-input").value.toLowerCase().trim();
  const typeFilter = document.getElementById("eq-filter-type").value;
  const statusFilter = document.getElementById("eq-filter-status").value;
  const isAdmin = state.currentRole === "admin";

  const pendingTargetIds = new Set(
    state.editRequestsList
      .filter((r) => r.targetCollection === "equipos" && r.status === "pendiente")
      .map((r) => r.targetId)
  );

  const filtered = state.equipmentList.filter((eq) => {
    const parts = Array.isArray(eq.parts) ? eq.parts : [];
    const partsText = parts
      .map((p) => `${p.name || ""} ${p.category || ""} ${p.brand || ""} ${p.serial || ""}`)
      .join(" ")
      .toLowerCase();

    const matchText =
      !term ||
      (eq.code && eq.code.toLowerCase().includes(term)) ||
      (eq.name && eq.name.toLowerCase().includes(term)) ||
      (eq.brand && eq.brand.toLowerCase().includes(term)) ||
      (eq.serial && eq.serial.toLowerCase().includes(term)) ||
      (eq.location && eq.location.toLowerCase().includes(term)) ||
      partsText.includes(term);

    const matchType = !typeFilter || eq.type === typeFilter;
    const matchStatus = !statusFilter || eq.status === statusFilter;
    return matchText && matchType && matchStatus;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="text-center">No se encontraron equipos con los filtros actuales.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map((eq) => {
      const parts = Array.isArray(eq.parts) ? eq.parts : [];
      const hasPendingReq = pendingTargetIds.has(eq.id);
      const editBtnLabel = hasPendingReq
        ? "🔒 Bloqueado"
        : isAdmin
        ? "Editar"
        : "Solicitar Edición";
      const chips =
        parts.length === 0
          ? `<small style="color:var(--text-muted);">Sin piezas asignadas</small>`
          : `<div class="eq-parts-summary-list">
              ${parts
                .slice(0, 3)
                .map((p) => `<span class="eq-mini-chip">${escapeHTML(p.name)}</span>`)
                .join("")}
              ${parts.length > 3 ? `<span class="eq-mini-chip">+${parts.length - 3} más</span>` : ""}
            </div>`;

      return `
      <tr class="${hasPendingReq ? "row-has-pending" : ""}">
        <td>
          <span class="code-badge">${escapeHTML(eq.code)}</span>
          ${hasPendingReq ? `<br><span class="pending-approval-chip" title="Tiene una solicitud activa; no se puede modificar hasta resolverla">🔒 Con solicitud activa</span>` : ""}
        </td>
        <td>
          <strong>${escapeHTML(eq.name)}</strong>
          ${eq.notes ? `<br><small style="color:var(--text-muted)">${escapeHTML(eq.notes)}</small>` : ""}
        </td>
        <td>
          ${escapeHTML(eq.type || "-")}<br>
          <small style="color:var(--text-muted)">${escapeHTML(eq.brand || "-")}</small>
        </td>
        <td>${formatSerialHTML(eq)}</td>
        <td>
          <div style="margin-bottom:4px;"><strong>${parts.length}</strong> componente(s)</div>
          ${chips}
        </td>
        <td><span class="status-pill ${getStatusClass(eq.status)}">${escapeHTML(eq.status)}</span></td>
        <td>${escapeHTML(eq.location || "Sin asignar")}</td>
        <td class="col-actions">
          <div class="action-btns">
            <button class="btn btn-outline btn-xs" onclick="window.viewEquipmentDetails('${eq.id}')">Ver Piezas</button>
            <button
              class="btn ${hasPendingReq ? "btn-locked" : "btn-outline"} btn-xs"
              onclick="window.editEquipment('${eq.id}')"
              ${hasPendingReq ? 'disabled title="Este equipo tiene una solicitud pendiente y no puede modificarse hasta que se resuelva"' : ""}
            >${editBtnLabel}</button>
            ${
              parts.length > 0
                ? `<button class="btn btn-warning btn-xs" onclick="window.dismantleEquipment('${eq.id}')" ${hasPendingReq ? "disabled" : ""} title="${hasPendingReq ? "Bloqueado por solicitud pendiente" : isAdmin ? "Extraer piezas al inventario individual" : "Solicitar despiece al administrador"}">Despiezar</button>`
                : ""
            }
            ${
              isAdmin
                ? `<button class="btn btn-danger btn-xs" onclick="window.deleteEquipmentAdmin('${eq.id}')" ${hasPendingReq ? 'disabled title="Resuelva la solicitud pendiente antes de eliminar"' : ""}>Eliminar</button>`
                : ""
            }
          </div>
        </td>
      </tr>
    `;
    })
    .join("");
}

export function initEquiposEvents() {
  initEquipFormEvents();

  document.getElementById("eq-search-input").addEventListener("input", renderEquipos);
  document.getElementById("eq-filter-type").addEventListener("change", renderEquipos);
  document.getElementById("eq-filter-status").addEventListener("change", renderEquipos);

  document.getElementById("btn-close-detail-modal").addEventListener("click", () => detailModal.classList.add("hidden"));
  document.getElementById("btn-close-detail-footer").addEventListener("click", () => detailModal.classList.add("hidden"));

  window.editEquipment = openEditEquipModal;

  window.viewEquipmentDetails = (id) => {
    const eq = state.equipmentList.find((e) => e.id === id);
    if (!eq) return;

    document.getElementById("detail-eq-title").textContent = `${eq.name} (${eq.code})`;
    const parts = Array.isArray(eq.parts) ? eq.parts : [];

    const partsTable =
      parts.length === 0
        ? `<p style="color:#64748b; margin-top:10px;">Este equipo aún no tiene piezas internas detalladas.</p>`
        : `
        <div class="table-responsive" style="margin-top:12px;">
          <table>
            <thead>
              <tr>
                <th>Categoría</th>
                <th>Pieza</th>
                <th>Marca / Modelo</th>
                <th>Serial (S/N)</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              ${parts
                .map(
                  (p) => `
                <tr>
                  <td>${escapeHTML(p.category)}</td>
                  <td><strong>${escapeHTML(p.name)}</strong></td>
                  <td>${escapeHTML(p.brand || "-")}</td>
                  <td>${formatSerialHTML(p)}</td>
                  <td><span class="status-pill ${getStatusClass(p.status)}">${escapeHTML(p.status)}</span></td>
                </tr>
              `
                )
                .join("")}
            </tbody>
          </table>
        </div>
      `;

    document.getElementById("detail-eq-body").innerHTML = `
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:10px; background:#f8fafc; padding:12px; border-radius:8px; border:1px solid var(--border);">
        <div><small style="color:#64748b;">Tipo:</small><br><strong>${escapeHTML(eq.type || "-")}</strong></div>
        <div><small style="color:#64748b;">Marca / Modelo:</small><br><strong>${escapeHTML(eq.brand || "-")}</strong></div>
        <div><small style="color:#64748b;">Serial Equipo:</small><br>${formatSerialHTML(eq)}</div>
        <div><small style="color:#64748b;">Ubicación:</small><br><strong>${escapeHTML(eq.location || "Sin asignar")}</strong></div>
      </div>
      ${eq.notes ? `<p style="margin-top:10px; font-size:0.86rem; color:#475569;"><strong>Observaciones:</strong> ${escapeHTML(eq.notes)}</p>` : ""}
      <h4 style="margin-top:16px; color:var(--primary);">Componentes Instalados (${parts.length})</h4>
      ${partsTable}
    `;

    detailModal.classList.remove("hidden");
  };

  window.dismantleEquipment = async (id) => {
    const eq = state.equipmentList.find((e) => e.id === id);
    if (!eq) return;
    if (getPendingRequestForTarget("equipos", id)) {
      alert(`El equipo "${eq.name}" (${eq.code}) tiene una solicitud pendiente y no puede modificarse hasta que sea resuelta.`);
      return;
    }
    const parts = Array.isArray(eq.parts) ? eq.parts : [];

    if (parts.length === 0) {
      alert("Este equipo no tiene piezas internas registradas para extraer.");
      return;
    }

    if (state.currentRole !== "admin") {
      const ok = confirm(
        `Como Técnico, el despiece de "${eq.name}" (${eq.code}) con ${parts.length} pieza(s) requiere aprobación del Administrador.\n\n¿Desea enviar la solicitud de despiece al Administrador?`
      );
      if (!ok) return;

      try {
        await createEditRequest({
          targetCollection: "equipos",
          targetId: id,
          targetCode: eq.code,
          targetName: eq.name,
          requestKind: "despiece_equipo",
          reason: `Solicitud de despiece para extraer ${parts.length} pieza(s) al inventario individual.`,
          originalData: {
            name: eq.name,
            location: eq.location || "Taller - Despiece",
            status: eq.status,
            parts
          },
          proposedData: {
            status: "Para Despiece",
            parts: []
          }
        });
      } catch (err) {
        alert("Error al enviar solicitud de despiece: " + (err?.message || "Error inesperado"));
      }
      return;
    }

    const ok = confirm(
      `¿Extraer las ${parts.length} piezas de "${eq.name}" (${eq.code}) hacia el inventario de Piezas Individuales?\n\n` +
        `Cada pieza recibirá su código según su categoría (ej. RAM-, CPU-, ALM-) y conservará su serial.`
    );
    if (!ok) return;

    try {
      for (const p of parts) {
        const cat = p.category || "Otro";
        const newCode = generateRandomCode(getCategoryPrefix(cat));
        const noSerial = Boolean(p.noSerial || !p.serial);
        await addDoc(collection(db, "inventario"), {
          code: newCode,
          name: p.name,
          category: cat,
          brand: p.brand || "",
          serial: noSerial ? "" : p.serial,
          noSerial,
          qty: 1,
          status: p.status || "Operativo (Usado)",
          location: eq.location || "Taller - Despiece",
          notes: `Extraída del equipo ${eq.code} (${eq.name})`,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedBy: state.currentUser.email
        });
      }

      await updateDoc(doc(db, "equipos", id), {
        parts: [],
        status: "Para Despiece",
        updatedAt: serverTimestamp(),
        updatedBy: state.currentUser.email
      });

      await logAudit(
        "DESPIECE DE EQUIPO",
        eq.code,
        `Extrajo ${parts.length} piezas de "${eq.name}" hacia Piezas Individuales.`,
        true
      );

      alert(`Se extrajeron ${parts.length} piezas correctamente al inventario individual.`);
    } catch (err) {
      alert("Error durante el despiece: " + (err?.message || "Error inesperado"));
    }
  };

  window.deleteEquipmentAdmin = async (id) => {
    if (state.currentRole !== "admin") return;
    const eq = state.equipmentList.find((e) => e.id === id);
    if (!eq) return;
    if (getPendingRequestForTarget("equipos", id)) {
      alert(`El equipo "${eq.name}" (${eq.code}) tiene una solicitud pendiente. Resuelva primero la solicitud antes de eliminar.`);
      return;
    }

    if (confirm(`¿Eliminar definitivamente el equipo "${eq.name}" (${eq.code}) y su registro de piezas internas?`)) {
      try {
        await deleteDoc(doc(db, "equipos", id));
        await logAudit(
          "ELIMINACIÓN DE EQUIPO",
          eq.code,
          `Eliminó definitivamente el equipo "${eq.name}".`,
          true
        );
      } catch (err) {
        alert("Error al eliminar el equipo: " + (err?.message || "Error inesperado"));
      }
    }
  };
}
