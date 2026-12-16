// =========================================================================
// MÓDULO INDEPENDIENTE: FORMULARIO DE REVISIÓN DE SOLICITUDES (ADMIN)
// =========================================================================
import {
  collection,
  addDoc,
  updateDoc,
  doc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import { db } from "../firebase-init.js";
import { getCategoryPrefix, state } from "../state.js";
import { escapeHTML, formatSerialHTML, generateRandomCode, getStatusClass, showToast } from "../utils.js";
import { logAudit } from "../audit.js";
import { executeDirectSalida, printSalidaDocument } from "../salida-piezas.js";

let activeReviewRequestId = null;
let isProcessingRequest = false;

export function getReviewModalElements() {
  return {
    modal: document.getElementById("request-review-modal"),
    title: document.getElementById("review-req-title"),
    body: document.getElementById("review-req-body"),
    commentBox: document.getElementById("review-admin-comment-box"),
    commentInput: document.getElementById("review-admin-comment"),
    btnApprove: document.getElementById("btn-approve-request"),
    btnReject: document.getElementById("btn-reject-request")
  };
}

export function closeReviewModal() {
  const el = getReviewModalElements();
  activeReviewRequestId = null;
  el.commentInput.value = "";
  el.modal.classList.add("hidden");
}

function buildComparisonTableHTML(req) {
  const orig = req.originalData || {};
  const prop = req.proposedData || {};

  if (req.requestKind === "salida_piezas") {
    const snap = prop.itemSnapshot || {};
    return `
      <div class="alert alert-warning" style="margin-top:8px; padding:9px 12px; font-size:0.82rem;">
        <strong>Orden de Salida ${escapeHTML(prop.voucherCode || "-")}</strong> · Motivo: <strong>${escapeHTML(prop.reasonType || "-")}</strong><br>
        Destino / Receptor: <strong>${escapeHTML(prop.recipient || "-")}</strong>
        ${prop.equipmentLabel ? `<br>Equipo vinculado: <strong>${escapeHTML(prop.equipmentLabel)}</strong>` : ""}
      </div>
      <div class="table-responsive" style="margin-top:8px; border:1px solid var(--border); border-radius:8px;">
        <table class="review-diff-table">
          <thead>
            <tr>
              <th>Código</th>
              <th>Pieza</th>
              <th>Serial</th>
              <th>Cant. Salida</th>
              <th>Efecto en Listado Activo</th>
            </tr>
          </thead>
          <tbody>
            <tr class="review-row-changed">
              <td><code>${escapeHTML(req.targetCode)}</code></td>
              <td><strong>${escapeHTML(req.targetName)}</strong></td>
              <td>${orig.noSerial || !orig.serial ? "Sin serial" : escapeHTML(orig.serial)}</td>
              <td><strong>${prop.outQty ?? 1}</strong></td>
              <td>${
                (prop.remainingQty ?? 0) <= 0 || !orig.noSerial
                  ? "🗑️ Eliminar del listado activo"
                  : `Reducir stock (${orig.qty ?? 0} → ${prop.remainingQty})`
              }</td>
            </tr>
          </tbody>
        </table>
      </div>
    `;
  }

  if (req.requestKind === "despiece_equipo") {
    const parts = Array.isArray(orig.parts) ? orig.parts : [];
    return `
      <div class="alert alert-warning" style="margin-top:8px; padding:8px 10px; font-size:0.81rem;">
        Se extraerán <strong>${parts.length}</strong> pieza(s) interna(s) de <strong>${escapeHTML(req.targetName)} (${escapeHTML(req.targetCode)})</strong> a Piezas Individuales y el equipo pasará a <em>"Para Despiece"</em>.
      </div>
      <div class="table-responsive" style="margin-top:8px; border:1px solid var(--border); border-radius:8px;">
        <table class="review-diff-table">
          <thead>
            <tr>
              <th>Categoría</th>
              <th>Pieza a Extraer</th>
              <th>Marca</th>
              <th>Serial</th>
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
  }

  const allRows = [
    ["Nombre", orig.name, prop.name],
    ["Categoría / Tipo", orig.category || orig.type, prop.category || prop.type],
    ["Marca / Modelo", orig.brand, prop.brand],
    [
      "Serial (S/N)",
      orig.noSerial ? "Sin serial" : orig.serial || "-",
      prop.noSerial ? "Sin serial" : prop.serial || "-"
    ],
    ...(req.targetCollection === "inventario"
      ? [["Cantidad en Stock", orig.qty, prop.qty]]
      : []),
    ["Estado", orig.status, prop.status],
    ["Ubicación", orig.location, prop.location],
    ["Observaciones", orig.notes, prop.notes]
  ].filter(([, oldV, newV]) => oldV !== undefined || newV !== undefined);

  const changedRows = allRows.filter(([, oldV, newV]) => String(oldV ?? "") !== String(newV ?? ""));
  const unchangedRows = allRows.filter(([, oldV, newV]) => String(oldV ?? "") === String(newV ?? ""));

  let partsComparison = "";
  if (req.targetCollection === "equipos") {
    const oldParts = Array.isArray(orig.parts) ? orig.parts : [];
    const newParts = Array.isArray(prop.parts) ? prop.parts : [];
    partsComparison = `
      <div style="margin-top:10px; font-size:0.82rem; font-weight:700; color:var(--primary);">
        Piezas Internas Propuestas (${newParts.length} vs ${oldParts.length} actuales)
      </div>
      <div class="table-responsive" style="margin-top:6px; border:1px solid var(--border); border-radius:8px;">
        <table class="review-diff-table">
          <thead>
            <tr>
              <th>Categoría</th>
              <th>Pieza</th>
              <th>Marca</th>
              <th>Serial</th>
              <th>Estado</th>
            </tr>
          </thead>
          <tbody>
            ${
              newParts.length === 0
                ? `<tr><td colspan="5" class="text-center">Sin piezas internas</td></tr>`
                : newParts
                    .map(
                      (p) => `
                  <tr>
                    <td>${escapeHTML(p.category)}</td>
                    <td><strong>${escapeHTML(p.name)}</strong></td>
                    <td>${escapeHTML(p.brand || "-")}</td>
                    <td>${formatSerialHTML(p)}</td>
                    <td>${escapeHTML(p.status)}</td>
                  </tr>
                `
                    )
                    .join("")
            }
          </tbody>
        </table>
      </div>
    `;
  }

  return `
    <div class="table-responsive" style="margin-top:8px; border:1px solid var(--border); border-radius:8px;">
      <table class="review-diff-table">
        <thead>
          <tr>
            <th style="width:24%;">Campo</th>
            <th style="width:38%;">Actual</th>
            <th style="width:38%;">Solicitado</th>
          </tr>
        </thead>
        <tbody>
          ${
            changedRows.length === 0
              ? `<tr><td colspan="3" class="text-center">Sin cambios en campos principales</td></tr>`
              : changedRows
                  .map(
                    ([label, oldV, newV]) => `
                <tr class="review-row-changed">
                  <td><strong>${escapeHTML(label)}</strong></td>
                  <td>${escapeHTML(oldV || "-")}</td>
                  <td>${escapeHTML(newV || "-")}</td>
                </tr>
              `
                  )
                  .join("")
          }
          ${unchangedRows
            .map(
              ([label, oldV, newV]) => `
              <tr class="review-unchanged-row hidden">
                <td>${escapeHTML(label)}</td>
                <td>${escapeHTML(oldV || "-")}</td>
                <td>${escapeHTML(newV || "-")}</td>
              </tr>
            `
            )
            .join("")}
        </tbody>
      </table>
    </div>
    ${
      unchangedRows.length > 0
        ? `<button type="button" class="review-toggle-unchanged" onclick="const rows=this.parentElement.querySelectorAll('.review-unchanged-row'); const hidden=rows[0]?.classList.contains('hidden'); rows.forEach(r=>r.classList.toggle('hidden', !hidden)); this.textContent = hidden ? 'Ocultar campos sin cambios (${unchangedRows.length})' : 'Ver también ${unchangedRows.length} campo(s) sin cambios';">Ver también ${unchangedRows.length} campo(s) sin cambios</button>`
        : ""
    }
    ${partsComparison}
  `;
}

async function applyApprovedRequest(req, adminComment) {
  if (req.targetCollection === "inventario") {
    const prop = req.proposedData || {};
    if (req.requestKind === "salida_piezas") {
      const snap = prop.itemSnapshot || {
        id: req.targetId,
        code: req.targetCode,
        name: req.targetName,
        category: "Otro",
        brand: "",
        serial: req.originalData?.serial || "",
        noSerial: Boolean(req.originalData?.noSerial),
        outQty: prop.outQty || 1,
        status: "Operativo (Usado)"
      };
      await executeDirectSalida({
        voucherCode: prop.voucherCode || generateRandomCode("SAL"),
        reasonType: prop.reasonType || "Salida aprobada",
        equipmentId: prop.equipmentId || "",
        equipmentLabel: prop.equipmentLabel || "",
        recipient: prop.recipient || "-",
        notes: prop.notes || req.reason || "",
        items: [{ ...snap, id: req.targetId, outQty: prop.outQty || 1 }],
        requestedByEmail: req.requestedByEmail
      });
    } else {
      const exists = state.inventoryList.some((i) => i.id === req.targetId);
      if (!exists) {
        throw new Error("El registro de inventario original ya no existe (pudo haber sido eliminado).");
      }
      const targetRef = doc(db, "inventario", req.targetId);
      await updateDoc(targetRef, {
        ...prop,
        updatedAt: serverTimestamp(),
        updatedBy: `${state.currentUser.email} (Aprobado de ${req.requestedByEmail})`
      });
    }
  } else if (req.targetCollection === "equipos") {
    const currentEq = state.equipmentList.find((e) => e.id === req.targetId);
    if (!currentEq) {
      throw new Error("El equipo original ya no existe en la base de datos.");
    }
    const targetRef = doc(db, "equipos", req.targetId);
    if (req.requestKind === "salida_piezas") {
    const snap = prop.itemSnapshot || {};
    return `
      <div class="alert alert-warning" style="margin-top:8px; padding:9px 12px; font-size:0.82rem;">
        <strong>Orden de Salida ${escapeHTML(prop.voucherCode || "-")}</strong> · Motivo: <strong>${escapeHTML(prop.reasonType || "-")}</strong><br>
        Destino / Receptor: <strong>${escapeHTML(prop.recipient || "-")}</strong>
        ${prop.equipmentLabel ? `<br>Equipo vinculado: <strong>${escapeHTML(prop.equipmentLabel)}</strong>` : ""}
      </div>
      <div class="table-responsive" style="margin-top:8px; border:1px solid var(--border); border-radius:8px;">
        <table class="review-diff-table">
          <thead>
            <tr>
              <th>Código</th>
              <th>Pieza</th>
              <th>Serial</th>
              <th>Cant. Salida</th>
              <th>Efecto en Listado Activo</th>
            </tr>
          </thead>
          <tbody>
            <tr class="review-row-changed">
              <td><code>${escapeHTML(req.targetCode)}</code></td>
              <td><strong>${escapeHTML(req.targetName)}</strong></td>
              <td>${orig.noSerial || !orig.serial ? "Sin serial" : escapeHTML(orig.serial)}</td>
              <td><strong>${prop.outQty ?? 1}</strong></td>
              <td>${
                (prop.remainingQty ?? 0) <= 0 || !orig.noSerial
                  ? "🗑️ Eliminar del listado activo"
                  : `Reducir stock (${orig.qty ?? 0} → ${prop.remainingQty})`
              }</td>
            </tr>
          </tbody>
        </table>
      </div>
    `;
  }

  if (req.requestKind === "despiece_equipo") {
      // Usar las piezas actuales del equipo en vivo para evitar duplicar despieces
      const parts = Array.isArray(currentEq.parts) ? currentEq.parts : [];
      if (parts.length === 0) {
        throw new Error("Este equipo ya fue despiezado previamente y no tiene piezas internas.");
      }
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
          location: currentEq.location || "Taller - Despiece",
          notes: `Extraída del equipo ${req.targetCode} (${req.targetName})`,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedBy: `${state.currentUser.email} (Despiece aprobado a ${req.requestedByEmail})`
        });
      }
      await updateDoc(targetRef, {
        parts: [],
        status: "Para Despiece",
        updatedAt: serverTimestamp(),
        updatedBy: `${state.currentUser.email} (Aprobado de ${req.requestedByEmail})`
      });
    } else {
      const prop = req.proposedData || {};
      await updateDoc(targetRef, {
        ...prop,
        updatedAt: serverTimestamp(),
        updatedBy: `${state.currentUser.email} (Aprobado de ${req.requestedByEmail})`
      });
    }
  }

  await updateDoc(doc(db, "solicitudes_edicion", req.id), {
    status: "aprobada",
    reviewedByEmail: state.currentUser.email,
    reviewedAt: serverTimestamp(),
    adminComment
  });

  await logAudit(
    "EDICIÓN APROBADA",
    req.targetCode,
    `Aprobó solicitud de ${req.requestedByEmail} en "${req.targetName}". ${adminComment ? `Nota: ${adminComment}` : ""}`,
    true
  );
}

export function openRequestReviewModal(reqId) {
  const req = state.editRequestsList.find((r) => r.id === reqId);
  if (!req) return;
  const el = getReviewModalElements();
  activeReviewRequestId = req.id;

  const isAdmin = state.currentRole === "admin";
  const isPending = req.status === "pendiente";

  el.title.textContent = `Solicitud en ${req.targetCode} — ${req.targetName}`;
  el.commentInput.value = req.adminComment || "";

  el.body.innerHTML = `
    <div class="review-meta-grid">
      <div><small>Solicitante</small><strong>${escapeHTML(req.requestedByEmail)}</strong></div>
      <div><small>Registro</small><strong>${escapeHTML(req.targetCode)}</strong></div>
      <div><small>Estado</small><strong>${escapeHTML(req.status.toUpperCase())}</strong></div>
    </div>
    <div class="review-reason-box">
      <strong>Motivo:</strong> ${escapeHTML(req.reason || "Sin motivo detallado")}
    </div>
    ${buildComparisonTableHTML(req)}
  `;

  if (isAdmin && isPending) {
    el.commentBox.classList.remove("hidden");
    el.btnApprove.classList.remove("hidden");
    el.btnReject.classList.remove("hidden");
  } else {
    el.commentBox.classList.add("hidden");
    el.btnApprove.classList.add("hidden");
    el.btnReject.classList.add("hidden");
  }

  el.modal.classList.remove("hidden");
}

export function initReviewFormEvents() {
  const el = getReviewModalElements();

  document.getElementById("btn-close-review-modal").addEventListener("click", closeReviewModal);
  document.getElementById("btn-close-review-footer").addEventListener("click", closeReviewModal);

  window.openRequestReview = openRequestReviewModal;

  window.printSalidaFromRequest = (reqId, forceApproved = false) => {
    const req = state.editRequestsList.find((r) => r.id === reqId);
    if (!req) return;
    const prop = req.proposedData || {};
    const orig = req.originalData || {};
    const snap = prop.itemSnapshot || {
      code: req.targetCode,
      name: req.targetName,
      category: "-",
      brand: "",
      serial: orig.serial || "",
      noSerial: Boolean(orig.noSerial),
      outQty: prop.outQty || 1,
      status: "Operativo (Usado)"
    };
    const isApproved = forceApproved || req.status === "aprobada";
    const dateStr = req.reviewedAt?.toDate
      ? req.reviewedAt.toDate().toLocaleString("es-VE")
      : req.createdAt?.toDate
      ? req.createdAt.toDate().toLocaleString("es-VE")
      : new Date().toLocaleString("es-VE");

    printSalidaDocument({
      voucherCode: prop.voucherCode || req.id.slice(0, 8).toUpperCase(),
      dateStr,
      issuedBy: req.requestedByEmail || "-",
      approvedBy: isApproved ? (req.reviewedByEmail || state.currentUser.email) : "Pendiente de Aprobación",
      statusLabel: isApproved
        ? "APROBADA Y EJECUTADA"
        : req.status === "rechazada"
        ? "SOLICITUD RECHAZADA"
        : "SOLICITUD PENDIENTE DE APROBACIÓN",
      reasonType: prop.reasonType || "Salida de Pieza",
      equipmentLabel: prop.equipmentLabel || "",
      recipient: prop.recipient || "-",
      notes: prop.notes || req.reason || "",
      items: [{ ...snap, outQty: prop.outQty || 1 }]
    });
  };


  el.btnApprove.addEventListener("click", async () => {
    if (isProcessingRequest || state.currentRole !== "admin" || !activeReviewRequestId) return;
    const req = state.editRequestsList.find((r) => r.id === activeReviewRequestId);
    if (!req || req.status !== "pendiente") return;

    const comment = el.commentInput.value.trim();
    isProcessingRequest = true;
    el.btnApprove.disabled = true;
    el.btnReject.disabled = true;

    try {
      await applyApprovedRequest(req, comment);
      showToast("Cambio Aprobado", `Se aplicaron los cambios en ${req.targetCode}.`, "success");
      const wasSalida = req.requestKind === "salida_piezas";
      closeReviewModal();
      if (wasSalida) {
        window.printSalidaFromRequest(req.id, true);
      }
    } catch (err) {
      alert("Error al aprobar y aplicar los cambios: " + (err?.message || "Verifique permisos."));
    } finally {
      isProcessingRequest = false;
      el.btnApprove.disabled = false;
      el.btnReject.disabled = false;
    }
  });

  el.btnReject.addEventListener("click", async () => {
    if (isProcessingRequest || state.currentRole !== "admin" || !activeReviewRequestId) return;
    const req = state.editRequestsList.find((r) => r.id === activeReviewRequestId);
    if (!req || req.status !== "pendiente") return;

    const comment = el.commentInput.value.trim();
    if (!confirm(`¿Rechazar la solicitud de edición de ${req.requestedByEmail} para ${req.targetCode}?`)) return;

    isProcessingRequest = true;
    el.btnApprove.disabled = true;
    el.btnReject.disabled = true;

    try {
      await updateDoc(doc(db, "solicitudes_edicion", req.id), {
        status: "rechazada",
        reviewedByEmail: state.currentUser.email,
        reviewedAt: serverTimestamp(),
        adminComment: comment || "Solicitud rechazada por el administrador."
      });
      await logAudit(
        "EDICIÓN RECHAZADA",
        req.targetCode,
        `Rechazó solicitud de ${req.requestedByEmail} en "${req.targetName}". ${comment ? `Motivo: ${comment}` : ""}`,
        true
      );
      showToast("Solicitud Rechazada", `Se rechazó la modificación solicitada en ${req.targetCode}.`, "warning");
      closeReviewModal();
    } catch (err) {
      alert("Error al rechazar la solicitud: " + (err?.message || "Verifique permisos."));
    } finally {
      isProcessingRequest = false;
      el.btnApprove.disabled = false;
      el.btnReject.disabled = false;
    }
  });
}
