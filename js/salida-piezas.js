// =========================================================================
// MÓDULO INDEPENDIENTE: SALIDA DE PIEZAS Y COMPROBANTE IMPRIMIBLE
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
import { getPendingRequestForTarget, state } from "./state.js";
import { escapeHTML, generateRandomCode, showToast } from "./utils.js";
import { logAudit } from "./audit.js";
import { createEditRequest } from "./requests.js";

let isSubmittingSalida = false;
let selectedItemsForSalida = []; // [{ id, code, name, category, brand, serial, noSerial, maxQty, outQty, location, status }]

function getSalidaElements() {
  return {
    modal: document.getElementById("salida-modal"),
    form: document.getElementById("salida-form"),
    techNotice: document.getElementById("salida-tech-notice"),
    searchPieceInput: document.getElementById("salida-piece-search"),
    pieceSelect: document.getElementById("salida-piece-select"),
    btnAddPiece: document.getElementById("btn-salida-add-piece"),
    selectedListContainer: document.getElementById("salida-selected-list"),
    reasonSelect: document.getElementById("salida-reason-type"),
    equipGroup: document.getElementById("salida-equip-group"),
    equipSelect: document.getElementById("salida-equip-select"),
    recipientInput: document.getElementById("salida-recipient"),
    notesInput: document.getElementById("salida-notes"),
    btnSubmit: document.getElementById("btn-confirm-salida")
  };
}

export function closeSalidaModal() {
  const el = getSalidaElements();
  if (!el.modal) return;
  el.modal.classList.add("hidden");
  el.form.reset();
  selectedItemsForSalida = [];
  renderSelectedSalidaItems();
}

function populateEquipmentSelect() {
  const el = getSalidaElements();
  if (!el.equipSelect) return;
  const activeEqs = state.equipmentList.filter((e) => e.status !== "Dañado / Descarte");
  el.equipSelect.innerHTML =
    `<option value="">-- Seleccione un equipo registrado (opcional) --</option>` +
    activeEqs
      .map(
        (eq) =>
          `<option value="${escapeHTML(eq.id)}">${escapeHTML(eq.code)} — ${escapeHTML(eq.name)} (${escapeHTML(eq.type || "Equipo")})</option>`
      )
      .join("");
}

function populatePieceSelector(filterTerm = "") {
  const el = getSalidaElements();
  if (!el.pieceSelect) return;
  const term = filterTerm.toLowerCase().trim();
  const alreadyIds = new Set(selectedItemsForSalida.map((i) => i.id));

  const available = state.inventoryList.filter((item) => {
    if (Number(item.qty || 0) <= 0) return false;
    if (alreadyIds.has(item.id)) return false;
    if (!term) return true;
    return (
      (item.code && item.code.toLowerCase().includes(term)) ||
      (item.name && item.name.toLowerCase().includes(term)) ||
      (item.brand && item.brand.toLowerCase().includes(term)) ||
      (item.serial && item.serial.toLowerCase().includes(term))
    );
  });

  if (available.length === 0) {
    el.pieceSelect.innerHTML = `<option value="">No hay piezas disponibles con ese criterio</option>`;
    return;
  }

  el.pieceSelect.innerHTML =
    `<option value="">-- Seleccione una pieza disponible (${available.length}) --</option>` +
    available
      .map((item) => {
        const hasSerial = Boolean(!item.noSerial && item.serial);
        const pending = Boolean(getPendingRequestForTarget("inventario", item.id));
        const serialLabel = hasSerial ? `S/N: ${item.serial}` : `Lote: ${item.qty} disp.`;
        return `<option value="${escapeHTML(item.id)}" ${pending ? "disabled" : ""}>
          [${escapeHTML(item.code)}] ${escapeHTML(item.name)} — ${escapeHTML(serialLabel)}${pending ? " (🔒 Solicitud activa)" : ""}
        </option>`;
      })
      .join("");
}

function addPieceToSalidaList(itemId) {
  if (!itemId) return;
  if (selectedItemsForSalida.some((i) => i.id === itemId)) return;

  const item = state.inventoryList.find((i) => i.id === itemId);
  if (!item || Number(item.qty || 0) <= 0) return;

  if (getPendingRequestForTarget("inventario", itemId)) {
    alert(`La pieza "${item.name}" (${item.code}) tiene una solicitud activa pendiente de aprobación y está bloqueada temporalmente.`);
    return;
  }

  const hasSerial = Boolean(!item.noSerial && item.serial);
  selectedItemsForSalida.push({
    id: item.id,
    code: item.code,
    name: item.name,
    category: item.category || "Otro",
    brand: item.brand || "",
    serial: hasSerial ? item.serial : "",
    noSerial: !hasSerial,
    maxQty: hasSerial ? 1 : Number(item.qty || 1),
    outQty: 1,
    location: item.location || "Sin asignar",
    status: item.status || "Operativo (Usado)"
  });

  const el = getSalidaElements();
  populatePieceSelector(el.searchPieceInput ? el.searchPieceInput.value : "");
  renderSelectedSalidaItems();
}

function renderSelectedSalidaItems() {
  const el = getSalidaElements();
  if (!el.selectedListContainer) return;

  if (selectedItemsForSalida.length === 0) {
    el.selectedListContainer.innerHTML = `
      <div class="salida-empty-box">
        Aún no ha agregado piezas a la orden de salida. Seleccione una o varias piezas del listado superior.
      </div>
    `;
    return;
  }

  el.selectedListContainer.innerHTML = selectedItemsForSalida
    .map((item, idx) => {
      const hasSerial = Boolean(!item.noSerial && item.serial);
      const willRemoveCompletely = hasSerial || item.outQty >= item.maxQty;
      return `
      <div class="salida-item-card">
        <div class="salida-item-info">
          <div class="salida-item-top">
            <span class="code-badge">${escapeHTML(item.code)}</span>
            <strong>${escapeHTML(item.name)}</strong>
          </div>
          <div class="salida-item-meta">
            <span>Categoría: ${escapeHTML(item.category)}</span>
            ${item.brand ? `<span> · Marca: ${escapeHTML(item.brand)}</span>` : ""}
            <span> · ${hasSerial ? `Serial: <code>${escapeHTML(item.serial)}</code>` : `Disponible: <strong>${item.maxQty}</strong>`}</span>
          </div>
          <div class="salida-item-badge-row">
            ${
              willRemoveCompletely
                ? `<span class="salida-delete-hint">🗑️ Se eliminará del listado activo al confirmar</span>`
                : `<span class="salida-keep-hint">📉 Quedarán ${item.maxQty - item.outQty} unidad(es) en inventario</span>`
            }
          </div>
        </div>
        <div class="salida-item-controls">
          <div class="salida-qty-box">
            <label>Cant. Salida</label>
            <input
              type="number"
              min="1"
              max="${item.maxQty}"
              value="${item.outQty}"
              ${hasSerial ? "readonly title='Pieza con serial único: salida de 1 unidad'" : ""}
              onchange="window.updateSalidaItemQty(${idx}, this.value)"
            />
          </div>
          <button type="button" class="btn btn-danger btn-xs" onclick="window.removeSalidaItem(${idx})" title="Quitar de esta orden">✕</button>
        </div>
      </div>
    `;
    })
    .join("");
}

function syncSalidaReasonUI() {
  const el = getSalidaElements();
  if (!el.reasonSelect || !el.equipGroup) return;
  const isEquipInstall = el.reasonSelect.value === "Instalación / Reparación en Equipo";
  el.equipGroup.classList.toggle("hidden", !isEquipInstall);
}

export function openSalidaModal(preselectedItemId = null) {
  const el = getSalidaElements();
  if (!el.modal) return;

  el.form.reset();
  selectedItemsForSalida = [];

  const isAdmin = state.currentRole === "admin";
  if (el.techNotice) {
    el.techNotice.classList.toggle("hidden", isAdmin);
  }
  if (el.btnSubmit) {
    el.btnSubmit.textContent = isAdmin
      ? "Confirmar Salida e Imprimir"
      : "Solicitar Salida al Admin";
  }

  populateEquipmentSelect();
  syncSalidaReasonUI();
  populatePieceSelector("");

  if (preselectedItemId) {
    addPieceToSalidaList(preselectedItemId);
  } else {
    renderSelectedSalidaItems();
  }

  el.modal.classList.remove("hidden");
}

// =========================================================================
// GENERADOR DE DOCUMENTO DE SALIDA PARA IMPRIMIR (VENTANA / FICHA FORMAL)
// =========================================================================
export function printSalidaDocument(docData) {
  const {
    voucherCode,
    dateStr,
    issuedBy,
    approvedBy,
    statusLabel,
    reasonType,
    equipmentLabel,
    recipient,
    notes,
    items
  } = docData;

  const totalUnits = items.reduce((acc, i) => acc + Number(i.outQty || 1), 0);

  const rowsHTML = items
    .map(
      (item, idx) => `
      <tr>
        <td style="text-align:center;">${idx + 1}</td>
        <td><code>${escapeHTML(item.code)}</code></td>
        <td>
          <strong>${escapeHTML(item.name)}</strong>
          ${item.brand ? `<br><span style="color:#475569; font-size:11px;">Marca/Modelo: ${escapeHTML(item.brand)}</span>` : ""}
        </td>
        <td>${escapeHTML(item.category || "-")}</td>
        <td>${item.noSerial || !item.serial ? "<em>Sin serial</em>" : `<code>${escapeHTML(item.serial)}</code>`}</td>
        <td style="text-align:center;"><strong>${Number(item.outQty || 1)}</strong></td>
        <td>${escapeHTML(item.status || "-")}</td>
      </tr>
    `
    )
    .join("");

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>Nota de Salida ${escapeHTML(voucherCode)}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: "Segoe UI", Arial, sans-serif;
      color: #0f172a;
      background: #f1f5f9;
      padding: 20px;
      font-size: 13px;
    }
    .print-toolbar {
      max-width: 820px;
      margin: 0 auto 14px;
      display: flex;
      justify-content: flex-end;
      gap: 10px;
    }
    .btn-print {
      background: #1e3a8a;
      color: #fff;
      border: none;
      padding: 9px 18px;
      border-radius: 6px;
      font-weight: 700;
      cursor: pointer;
      font-size: 13px;
    }
    .btn-close {
      background: #fff;
      color: #334155;
      border: 1px solid #cbd5e1;
      padding: 9px 16px;
      border-radius: 6px;
      font-weight: 600;
      cursor: pointer;
      font-size: 13px;
    }
    .sheet {
      max-width: 820px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 28px 32px;
      box-shadow: 0 4px 16px rgba(15, 23, 42, 0.08);
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 2px solid #1e3a8a;
      padding-bottom: 14px;
      margin-bottom: 18px;
      gap: 16px;
    }
    .header-logos {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .header-logos img {
      height: 40px;
      width: auto;
    }
    .doc-badge {
      text-align: right;
    }
    .doc-badge h1 {
      font-size: 17px;
      color: #1e3a8a;
      letter-spacing: 0.4px;
      text-transform: uppercase;
    }
    .doc-badge .voucher-num {
      display: inline-block;
      margin-top: 4px;
      background: #eff6ff;
      border: 1px solid #bfdbfe;
      color: #1e3a8a;
      font-family: monospace;
      font-weight: 700;
      font-size: 13px;
      padding: 3px 9px;
      border-radius: 5px;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 10px 18px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 12px 16px;
      margin-bottom: 18px;
    }
    .meta-item small {
      display: block;
      font-size: 10.5px;
      text-transform: uppercase;
      color: #64748b;
      font-weight: 700;
      margin-bottom: 2px;
    }
    .meta-item span {
      font-size: 13px;
      font-weight: 600;
      color: #0f172a;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 16px;
    }
    th {
      background: #1e3a8a;
      color: #ffffff;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      padding: 8px 10px;
      text-align: left;
      border: 1px solid #1e3a8a;
    }
    td {
      padding: 8px 10px;
      border: 1px solid #cbd5e1;
      vertical-align: middle;
      font-size: 12.5px;
    }
    tbody tr:nth-child(even) {
      background: #f8fafc;
    }
    code {
      font-family: Consolas, monospace;
      background: #f1f5f9;
      padding: 2px 5px;
      border-radius: 4px;
      font-size: 11.5px;
    }
    .totals-bar {
      display: flex;
      justify-content: flex-end;
      gap: 20px;
      font-size: 13px;
      margin-bottom: 16px;
      padding: 8px 12px;
      background: #f1f5f9;
      border-radius: 6px;
    }
    .notes-box {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 10px 14px;
      margin-bottom: 34px;
      background: #fffbeb;
      font-size: 12.5px;
    }
    .signatures {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 24px;
      margin-top: 42px;
      text-align: center;
    }
    .sig-line {
      border-top: 1px solid #334155;
      padding-top: 6px;
      font-size: 11.5px;
      color: #334155;
    }
    .sig-line strong {
      display: block;
      color: #0f172a;
      font-size: 12px;
    }
    .footer-note {
      margin-top: 24px;
      padding-top: 10px;
      border-top: 1px dashed #cbd5e1;
      text-align: center;
      font-size: 11px;
      color: #64748b;
    }
    @media print {
      body { background: #fff; padding: 0; }
      .print-toolbar { display: none !important; }
      .sheet {
        border: none;
        box-shadow: none;
        padding: 10px 14px;
        max-width: 100%;
      }
    }
  </style>
</head>
<body>
  <div class="print-toolbar">
    <button class="btn-close" onclick="window.close()">Cerrar Vista</button>
    <button class="btn-print" onclick="window.print()">🖨️ Imprimir Documento</button>
  </div>

  <div class="sheet">
    <div class="header">
      <div class="header-logos">
        <img src="assets/img/logo-taller.svg" alt="Logo Taller" onerror="this.style.display='none'">
        <img src="assets/img/logo-institucion.svg" alt="Logo Institución" onerror="this.style.display='none'">
      </div>
      <div class="doc-badge">
        <h1>Comprobante de Salida de Piezas</h1>
        <div class="voucher-num">N° ${escapeHTML(voucherCode)}</div>
      </div>
    </div>

    <div class="meta-grid">
      <div class="meta-item">
        <small>Fecha y Hora de Emisión</small>
        <span>${escapeHTML(dateStr)}</span>
      </div>
      <div class="meta-item">
        <small>Estado del Movimiento</small>
        <span>${escapeHTML(statusLabel)}</span>
      </div>
      <div class="meta-item">
        <small>Motivo de Salida</small>
        <span>${escapeHTML(reasonType)}</span>
      </div>
      <div class="meta-item">
        <small>Receptor / Destino / Área</small>
        <span>${escapeHTML(recipient)}</span>
      </div>
      ${
        equipmentLabel
          ? `<div class="meta-item" style="grid-column: span 2;">
              <small>Equipo Vinculado</small>
              <span>${escapeHTML(equipmentLabel)}</span>
            </div>`
          : ""
      }
      <div class="meta-item">
        <small>Registrado / Solicitado por</small>
        <span>${escapeHTML(issuedBy)}</span>
      </div>
      <div class="meta-item">
        <small>Autorizado por (Administrador)</small>
        <span>${escapeHTML(approvedBy)}</span>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th style="width:36px; text-align:center;">#</th>
          <th style="width:115px;">Código</th>
          <th>Pieza / Componente</th>
          <th>Categoría</th>
          <th style="width:130px;">Serial (S/N)</th>
          <th style="width:65px; text-align:center;">Cant.</th>
          <th style="width:125px;">Estado</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHTML}
      </tbody>
    </table>

    <div class="totals-bar">
      <span>Renglones retirados: <strong>${items.length}</strong></span>
      <span>Total unidades retiradas: <strong>${totalUnits}</strong></span>
    </div>

    ${
      notes
        ? `<div class="notes-box"><strong>Observaciones / Justificación:</strong> ${escapeHTML(notes)}</div>`
        : `<div style="margin-bottom:24px;"></div>`
    }

    <div class="signatures">
      <div class="sig-line">
        <strong>Entregado por (Taller)</strong>
        Firma y Cédula
      </div>
      <div class="sig-line">
        <strong>Autorizado por (Coordinación)</strong>
        Firma y Sello
      </div>
      <div class="sig-line">
        <strong>Recibido Conforme</strong>
        Nombre, Firma y Cédula
      </div>
    </div>

    <div class="footer-note">
      Documento generado por el Sistema de Control de Inventario · Taller de Computación
    </div>
  </div>

  <script>
    window.addEventListener("load", () => {
      setTimeout(() => { window.print(); }, 350);
    });
  </script>
</body>
</html>`;

  const printWin = window.open("", "_blank", "width=900,height=760");
  if (!printWin) {
    alert("El navegador bloqueó la ventana emergente de impresión. Por favor permita ventanas emergentes para este sitio e intente nuevamente.");
    return;
  }
  printWin.document.open();
  printWin.document.write(html);
  printWin.document.close();
}

// =========================================================================
// EJECUCIÓN DE SALIDA DIRECTA (ADMINISTRADOR)
// =========================================================================
export async function executeDirectSalida({
  voucherCode,
  reasonType,
  equipmentId,
  equipmentLabel,
  recipient,
  notes,
  items,
  requestedByEmail = null
}) {
  const actorEmail = state.currentUser.email;
  const approvedLabel = requestedByEmail
    ? `${actorEmail} (Aprobado a ${requestedByEmail})`
    : actorEmail;

  for (const outItem of items) {
    const liveItem = state.inventoryList.find((i) => i.id === outItem.id);
    if (!liveItem) {
      throw new Error(`La pieza "${outItem.name}" (${outItem.code}) ya no existe en el inventario activo.`);
    }

    const currentQty = Number(liveItem.qty || 0);
    const outQty = Number(outItem.outQty || 1);
    const hasSerial = Boolean(!liveItem.noSerial && liveItem.serial);

    if (outQty > currentQty) {
      throw new Error(`Stock insuficiente para "${liveItem.name}" (${liveItem.code}). Disponible: ${currentQty}, solicitado: ${outQty}.`);
    }

    const remainingQty = currentQty - outQty;

    if (hasSerial || remainingQty <= 0) {
      // Eliminar del listado activo al dar salida completa / serial único
      await deleteDoc(doc(db, "inventario", liveItem.id));
    } else {
      await updateDoc(doc(db, "inventario", liveItem.id), {
        qty: remainingQty,
        updatedAt: serverTimestamp(),
        updatedBy: approvedLabel
      });
    }

    await logAudit(
      "SALIDA DE PIEZA",
      liveItem.code,
      `[${voucherCode}] Salida de ${outQty} unid. de "${liveItem.name}" (${hasSerial ? `S/N: ${liveItem.serial}` : `Stock: ${currentQty} → ${remainingQty}`}). Motivo: ${reasonType}. Destino: ${recipient}${equipmentLabel ? ` (${equipmentLabel})` : ""}.${remainingQty <= 0 || hasSerial ? " Eliminada del listado activo." : ""}`,
      true
    );
  }

  // Si se vinculó a un equipo en "Instalación / Reparación en Equipo", agregar las piezas extraídas al equipo
  if (equipmentId) {
    const targetEq = state.equipmentList.find((e) => e.id === equipmentId);
    if (targetEq) {
      const currentParts = Array.isArray(targetEq.parts) ? [...targetEq.parts] : [];
      for (const outItem of items) {
        const count = Number(outItem.outQty || 1);
        for (let c = 0; c < count; c++) {
          currentParts.push({
            category: outItem.category || "Otro",
            name: outItem.name,
            brand: outItem.brand || "",
            serial: outItem.noSerial ? "" : outItem.serial || "",
            noSerial: Boolean(outItem.noSerial || !outItem.serial),
            status: outItem.status || "Operativo (Usado)"
          });
        }
      }
      await updateDoc(doc(db, "equipos", targetEq.id), {
        parts: currentParts,
        updatedAt: serverTimestamp(),
        updatedBy: approvedLabel
      });
    }
  }
}

export function initSalidaEvents() {
  const el = getSalidaElements();
  if (!el.modal) return;

  const btnOpenSalida = document.getElementById("btn-open-salida-modal");
  if (btnOpenSalida) {
    btnOpenSalida.addEventListener("click", () => openSalidaModal(null));
  }

  document.getElementById("btn-close-salida-modal")?.addEventListener("click", closeSalidaModal);
  document.getElementById("btn-cancel-salida-modal")?.addEventListener("click", closeSalidaModal);

  if (el.searchPieceInput) {
    el.searchPieceInput.addEventListener("input", () => {
      populatePieceSelector(el.searchPieceInput.value);
    });
  }

  if (el.btnAddPiece) {
    el.btnAddPiece.addEventListener("click", () => {
      addPieceToSalidaList(el.pieceSelect.value);
    });
  }

  if (el.reasonSelect) {
    el.reasonSelect.addEventListener("change", syncSalidaReasonUI);
  }

  window.openSalidaForPiece = (id) => openSalidaModal(id);

  window.updateSalidaItemQty = (idx, rawVal) => {
    const item = selectedItemsForSalida[idx];
    if (!item) return;
    const hasSerial = Boolean(!item.noSerial && item.serial);
    if (hasSerial) {
      item.outQty = 1;
    } else {
      const parsed = Math.max(1, Math.min(item.maxQty, parseInt(rawVal, 10) || 1));
      item.outQty = parsed;
    }
    renderSelectedSalidaItems();
  };

  window.removeSalidaItem = (idx) => {
    selectedItemsForSalida.splice(idx, 1);
    populatePieceSelector(el.searchPieceInput ? el.searchPieceInput.value : "");
    renderSelectedSalidaItems();
  };

  el.form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (isSubmittingSalida) return;

    if (selectedItemsForSalida.length === 0) {
      alert("Debe agregar al menos una pieza para registrar la salida.");
      return;
    }

    const reasonType = el.reasonSelect.value;
    const equipmentId =
      reasonType === "Instalación / Reparación en Equipo" ? el.equipSelect.value : "";
    const selectedEq = equipmentId
      ? state.equipmentList.find((eq) => eq.id === equipmentId)
      : null;
    const equipmentLabel = selectedEq ? `${selectedEq.code} — ${selectedEq.name}` : "";
    const recipient = el.recipientInput.value.trim();
    const notes = el.notesInput.value.trim();

    if (!recipient) {
      alert("Indique el receptor, técnico o área de destino de las piezas.");
      return;
    }

    const voucherCode = generateRandomCode("SAL");
    const itemsSnapshot = selectedItemsForSalida.map((i) => ({ ...i }));
    const isAdmin = state.currentRole === "admin";

    isSubmittingSalida = true;
    el.btnSubmit.disabled = true;

    try {
      if (isAdmin) {
        await executeDirectSalida({
          voucherCode,
          reasonType,
          equipmentId,
          equipmentLabel,
          recipient,
          notes,
          items: itemsSnapshot
        });

        const dateStr = new Date().toLocaleString("es-VE");
        closeSalidaModal();
        showToast(
          "Salida Registrada",
          `Orden ${voucherCode} procesada. Abriendo comprobante para imprimir...`,
          "success"
        );

        printSalidaDocument({
          voucherCode,
          dateStr,
          issuedBy: state.currentUser.email,
          approvedBy: state.currentUser.email,
          statusLabel: "APROBADA Y EJECUTADA",
          reasonType,
          equipmentLabel,
          recipient,
          notes,
          items: itemsSnapshot
        });
      } else {
        // Técnico: si es 1 pieza, bloquea ese registro con solicitud de salida; si son varias, crea solicitud por cada pieza vinculada al mismo voucherCode
        for (const item of itemsSnapshot) {
          const ok = await createEditRequest({
            targetCollection: "inventario",
            targetId: item.id,
            targetCode: item.code,
            targetName: item.name,
            requestKind: "salida_piezas",
            reason: `[Orden ${voucherCode}] ${reasonType} → Destino: ${recipient}${notes ? ` (${notes})` : ""}`,
            originalData: {
              qty: item.maxQty,
              serial: item.serial,
              noSerial: item.noSerial
            },
            proposedData: {
              voucherCode,
              outQty: item.outQty,
              remainingQty: item.maxQty - item.outQty,
              removeFromActive: item.noSerial ? item.outQty >= item.maxQty : true,
              reasonType,
              equipmentId,
              equipmentLabel,
              recipient,
              notes,
              itemSnapshot: item
            }
          });
          if (!ok) {
            isSubmittingSalida = false;
            el.btnSubmit.disabled = false;
            return;
          }
        }

        const dateStr = new Date().toLocaleString("es-VE");
        closeSalidaModal();

        if (
          confirm(
            `Solicitud de salida (${voucherCode}) enviada al Administrador.\n\n¿Desea imprimir ahora el comprobante preliminar de la solicitud?`
          )
        ) {
          printSalidaDocument({
            voucherCode,
            dateStr,
            issuedBy: state.currentUser.email,
            approvedBy: "Pendiente de Aprobación",
            statusLabel: "SOLICITUD PENDIENTE DE APROBACIÓN",
            reasonType,
            equipmentLabel,
            recipient,
            notes,
            items: itemsSnapshot
          });
        }
      }
    } catch (err) {
      alert("Error al procesar la salida de piezas: " + (err?.message || "Error inesperado"));
    } finally {
      isSubmittingSalida = false;
      el.btnSubmit.disabled = false;
    }
  });
}
