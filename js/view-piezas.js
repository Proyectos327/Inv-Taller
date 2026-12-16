// =========================================================================
// PIEZAS INDIVIDUALES (TABLA, FILTROS Y ACCIONES DE INVENTARIO)
// =========================================================================
import {
  updateDoc,
  deleteDoc,
  doc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import { db } from "./firebase-init.js";
import { getPendingRequestForTarget, state } from "./state.js";
import { escapeHTML, formatSerialHTML, getStatusClass } from "./utils.js";
import { logAudit } from "./audit.js";
import { createEditRequest } from "./requests.js";
import { initPieceFormEvents, openEditPieceModal } from "./forms/form-pieza.js";

export function renderInventory() {
  const tbody = document.getElementById("inventory-tbody");
  const term = document.getElementById("search-input").value.toLowerCase().trim();
  const catFilter = document.getElementById("filter-category").value;
  const statusFilter = document.getElementById("filter-status").value;
  const serialFilter = document.getElementById("filter-serial").value;
  const isAdmin = state.currentRole === "admin";

  const pendingTargetIds = new Set(
    state.editRequestsList
      .filter((r) => r.targetCollection === "inventario" && r.status === "pendiente")
      .map((r) => r.targetId)
  );

  const filtered = state.inventoryList.filter((item) => {
    const hasSerial = Boolean(!item.noSerial && item.serial);
    const matchText =
      !term ||
      (item.code && item.code.toLowerCase().includes(term)) ||
      (item.name && item.name.toLowerCase().includes(term)) ||
      (item.brand && item.brand.toLowerCase().includes(term)) ||
      (item.serial && item.serial.toLowerCase().includes(term)) ||
      (item.location && item.location.toLowerCase().includes(term));
    const matchCat = !catFilter || item.category === catFilter;
    const matchStatus = !statusFilter || item.status === statusFilter;
    const matchSerial =
      !serialFilter ||
      (serialFilter === "con" && hasSerial) ||
      (serialFilter === "sin" && !hasSerial);
    return matchText && matchCat && matchStatus && matchSerial;
  });

  const filteredUnits = filtered.reduce((acc, i) => acc + Number(i.qty || 0), 0);
  document.getElementById("piezas-filtered-units").textContent = filteredUnits;
  document.getElementById("piezas-filtered-rows").textContent = filtered.length;

  const hasFilters = Boolean(term || catFilter || statusFilter || serialFilter);
  document.getElementById("btn-clear-piezas-filters").classList.toggle("hidden", !hasFilters);

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" class="text-center">No se encontraron piezas individuales con los filtros actuales.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map((item) => {
      const hasSerial = Boolean(!item.noSerial && item.serial);
      const hasPendingReq = pendingTargetIds.has(item.id);
      const editBtnLabel = hasPendingReq
        ? "🔒 Bloqueada"
        : isAdmin
        ? "Editar"
        : "Solicitar Edición";
      return `
    <tr class="${hasPendingReq ? "row-has-pending" : ""}">
      <td>
        <span class="code-badge">${escapeHTML(item.code)}</span>
        ${hasPendingReq ? `<br><span class="pending-approval-chip" title="Tiene una solicitud activa; no se puede modificar hasta resolverla">🔒 Con solicitud activa</span>` : ""}
      </td>
      <td>
        <strong>${escapeHTML(item.name)}</strong>
        ${item.notes ? `<br><small style="color:var(--text-muted)">${escapeHTML(item.notes)}</small>` : ""}
      </td>
      <td>${escapeHTML(item.category)}</td>
      <td>${escapeHTML(item.brand || "-")}</td>
      <td>${formatSerialHTML(item)}</td>
      <td>
        ${
          hasSerial
            ? `<span class="stock-num" title="Pieza identificada por serial único">1</span>`
            : `<div class="stock-controls">
                <button class="btn btn-outline btn-xs" onclick="window.adjustStock('${item.id}', -1)" ${hasPendingReq ? "disabled" : ""} title="${hasPendingReq ? "Bloqueada por solicitud pendiente" : isAdmin ? "Restar 1" : "Solicitar restar 1 al administrador"}">-1</button>
                <span class="stock-num ${Number(item.qty) <= 2 ? "stock-low" : ""}">${item.qty}</span>
                <button class="btn btn-outline btn-xs" onclick="window.adjustStock('${item.id}', 1)" ${hasPendingReq ? "disabled" : ""} title="${hasPendingReq ? "Bloqueada por solicitud pendiente" : isAdmin ? "Sumar 1" : "Solicitar sumar 1 al administrador"}">+1</button>
              </div>`
        }
      </td>
      <td><span class="status-pill ${getStatusClass(item.status)}">${escapeHTML(item.status)}</span></td>
      <td>${escapeHTML(item.location || "Sin asignar")}</td>
      <td class="col-actions">
        <div class="action-btns">
          ${
            Number(item.qty || 0) > 0
              ? `<button
                  class="btn btn-warning btn-xs"
                  onclick="window.openSalidaForPiece('${item.id}')"
                  ${hasPendingReq ? 'disabled title="Bloqueada por solicitud pendiente"' : 'title="Registrar salida de esta pieza y generar comprobante imprimible"'}
                >Salida</button>`
              : ""
          }
          <button
            class="btn ${hasPendingReq ? "btn-locked" : "btn-outline"} btn-xs"
            onclick="window.editItem('${item.id}')"
            ${hasPendingReq ? 'disabled title="Esta pieza tiene una solicitud pendiente y no puede modificarse hasta que se resuelva"' : ""}
          >${editBtnLabel}</button>
          ${
            isAdmin
              ? `<button class="btn btn-danger btn-xs" onclick="window.deleteItemAdmin('${item.id}')" ${hasPendingReq ? 'disabled title="Resuelva la solicitud pendiente antes de eliminar"' : 'title="Eliminar registro"'}>Eliminar</button>`
              : ""
          }
        </div>
      </td>
    </tr>
  `;
    })
    .join("");
}

export function initPiezasEvents() {
  initPieceFormEvents();

  document.getElementById("search-input").addEventListener("input", renderInventory);
  document.getElementById("filter-category").addEventListener("change", renderInventory);
  document.getElementById("filter-status").addEventListener("change", renderInventory);
  document.getElementById("filter-serial").addEventListener("change", renderInventory);

  document.getElementById("btn-clear-piezas-filters").addEventListener("click", () => {
    document.getElementById("search-input").value = "";
    document.getElementById("filter-category").value = "";
    document.getElementById("filter-status").value = "";
    document.getElementById("filter-serial").value = "";
    renderInventory();
  });

  window.editItem = openEditPieceModal;

  window.adjustStock = async (id, delta) => {
    const item = state.inventoryList.find((i) => i.id === id);
    if (!item) return;
    if (getPendingRequestForTarget("inventario", id)) {
      alert(`La pieza "${item.name}" (${item.code}) tiene una solicitud pendiente y no puede modificarse hasta que sea resuelta.`);
      return;
    }
    const newQty = Math.max(0, Number(item.qty) + delta);
    if (newQty === Number(item.qty)) return;

    if (state.currentRole !== "admin") {
      const ok = confirm(
        `Como Técnico, este ajuste de stock (${item.qty} → ${newQty} en "${item.name}") requiere aprobación del Administrador.\n\n¿Desea enviar la solicitud ahora?`
      );
      if (!ok) return;

      try {
        await createEditRequest({
          targetCollection: "inventario",
          targetId: id,
          targetCode: item.code,
          targetName: item.name,
          requestKind: "stock_piezas",
          reason: delta > 0 ? "Solicitud de entrada de stock (+1)" : "Solicitud de salida de stock (-1)",
          originalData: { qty: Number(item.qty) },
          proposedData: { qty: newQty }
        });
      } catch (err) {
        alert("Error enviando solicitud de ajuste de stock: " + (err?.message || "Error inesperado"));
      }
      return;
    }

    try {
      await updateDoc(doc(db, "inventario", id), {
        qty: newQty,
        updatedAt: serverTimestamp(),
        updatedBy: state.currentUser.email
      });
      await logAudit(
        delta > 0 ? "ENTRADA STOCK (+1)" : "SALIDA STOCK (-1)",
        item.code,
        `Pieza "${item.name}": stock cambió de ${item.qty} a ${newQty}.`
      );
    } catch (err) {
      alert("Error actualizando existencias: " + (err?.message || "Error inesperado"));
    }
  };

  window.deleteItemAdmin = async (id) => {
    if (state.currentRole !== "admin") return;
    const item = state.inventoryList.find((i) => i.id === id);
    if (!item) return;
    if (getPendingRequestForTarget("inventario", id)) {
      alert(`La pieza "${item.name}" (${item.code}) tiene una solicitud pendiente. Resuelva primero la solicitud antes de eliminar.`);
      return;
    }

    if (confirm(`¿Eliminar definitivamente "${item.name}" (${item.code}) del inventario?`)) {
      try {
        await deleteDoc(doc(db, "inventario", id));
        await logAudit(
          "ELIMINACIÓN DE PIEZA",
          item.code,
          `Eliminó definitivamente "${item.name}" del inventario.`,
          true
        );
      } catch (err) {
        alert("Error al eliminar el registro: " + (err?.message || "Error inesperado"));
      }
    }
  };
}
