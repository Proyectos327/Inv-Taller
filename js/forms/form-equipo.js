// =========================================================================
// MÓDULO INDEPENDIENTE: FORMULARIO DE EQUIPOS COMPLETOS Y SUS COMPONENTES
// =========================================================================
import {
  collection,
  addDoc,
  updateDoc,
  doc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import { db } from "../firebase-init.js";
import { PART_CATEGORIES, getEquipTypePrefix, getPendingRequestForTarget, state } from "../state.js";
import { escapeHTML, generateRandomCode } from "../utils.js";
import { logAudit } from "../audit.js";
import { createEditRequest } from "../requests.js";

let isSubmittingEquip = false;

export function getEquipFormElements() {
  return {
    modal: document.getElementById("equip-modal"),
    form: document.getElementById("equip-form"),
    docIdInput: document.getElementById("eq-doc-id"),
    modalTitle: document.getElementById("eq-modal-title"),
    codeInput: document.getElementById("eq-code"),
    nameInput: document.getElementById("eq-name"),
    typeSelect: document.getElementById("eq-type"),
    brandInput: document.getElementById("eq-brand"),
    codeHelpText: document.getElementById("eq-code-help-text"),
    serialInput: document.getElementById("eq-serial"),
    noSerialCheckbox: document.getElementById("eq-no-serial"),
    statusSelect: document.getElementById("eq-status"),
    locationInput: document.getElementById("eq-location"),
    notesInput: document.getElementById("eq-notes"),
    partsContainer: document.getElementById("eq-parts-container"),
    techEditNotice: document.getElementById("eq-tech-edit-notice"),
    editReasonGroup: document.getElementById("eq-edit-reason-group"),
    editReasonInput: document.getElementById("eq-edit-reason"),
    btnSave: document.getElementById("btn-save-equip")
  };
}

export function syncEquipSerialState() {
  const el = getEquipFormElements();
  if (el.noSerialCheckbox.checked) {
    el.serialInput.value = "";
    el.serialInput.disabled = true;
    el.serialInput.required = false;
    el.serialInput.placeholder = "Sin serial (marcado)";
  } else {
    el.serialInput.disabled = false;
    el.serialInput.required = true;
    el.serialInput.placeholder = "Ej. MXL02419KW";
  }
}

export function configureEqCodeInputForRole(isEditing = false) {
  const el = getEquipFormElements();
  const isAdmin = state.currentRole === "admin";
  if (isAdmin) {
    el.codeInput.readOnly = false;
    el.codeHelpText.textContent = "Administrador: prefijo automático según tipo de equipo (PC-, LAP-, AIO-, SRV-) o editable.";
    el.techEditNotice.classList.add("hidden");
    el.editReasonGroup.classList.add("hidden");
    el.editReasonInput.required = false;
    el.btnSave.textContent = "Guardar Equipo";
  } else {
    el.codeInput.readOnly = true;
    el.codeHelpText.textContent = "Prefijo automático según tipo de equipo (ej. PC-XXXXXX, LAP-XXXXXX, SRV-XXXXXX).";
    if (isEditing) {
      el.techEditNotice.classList.remove("hidden");
      el.editReasonGroup.classList.remove("hidden");
      el.editReasonInput.required = true;
      el.btnSave.textContent = "Solicitar Edición al Admin";
    } else {
      el.techEditNotice.classList.add("hidden");
      el.editReasonGroup.classList.add("hidden");
      el.editReasonInput.required = false;
      el.btnSave.textContent = "Guardar Equipo";
    }
  }
}

export function addEquipmentPartRow(partData = {}) {
  const el = getEquipFormElements();
  const row = document.createElement("div");
  row.className = "eq-part-row";

  const catOptions = PART_CATEGORIES.map(
    (c) => `<option value="${escapeHTML(c)}" ${partData.category === c ? "selected" : ""}>${escapeHTML(c)}</option>`
  ).join("");

  const statuses = ["Operativo (Usado)", "Nuevo", "En Revisión", "Dañado / Descarte"];
  const statusOptions = statuses
    .map((s) => `<option value="${s}" ${(partData.status || "Operativo (Usado)") === s ? "selected" : ""}>${s}</option>`)
    .join("");

  const isNoSerial = Boolean(partData.noSerial);

  row.innerHTML = `
    <div class="col-cat">
      <label>Categoría *</label>
      <select class="ep-cat" required>${catOptions}</select>
    </div>
    <div class="col-name">
      <label>Pieza / Especificación *</label>
      <input type="text" class="ep-name" placeholder="Ej. Core i5-7500 / DDR4 8GB" value="${escapeHTML(partData.name || "")}" required />
    </div>
    <div class="col-brand">
      <label>Marca / Modelo</label>
      <input type="text" class="ep-brand" placeholder="Ej. Intel / Kingston" value="${escapeHTML(partData.brand || "")}" />
    </div>
    <div class="col-serial">
      <label>Serial Pieza (S/N)</label>
      <div class="eq-part-serial-inline">
        <input type="text" class="ep-serial" placeholder="${isNoSerial ? "Sin serial" : "Ej. SN-44910"}" value="${isNoSerial ? "" : escapeHTML(partData.serial || "")}" ${isNoSerial ? "disabled" : "required"} />
        <label class="eq-part-noserial-lbl">
          <input type="checkbox" class="ep-noserial" ${isNoSerial ? "checked" : ""} />
          <span>Sin serial</span>
        </label>
      </div>
    </div>
    <div class="col-status">
      <label>Estado</label>
      <select class="ep-status">${statusOptions}</select>
    </div>
    <div class="col-del">
      <button type="button" class="btn btn-danger btn-xs btn-remove-part" title="Quitar pieza">✕</button>
    </div>
  `;

  const serialInp = row.querySelector(".ep-serial");
  const noSerialChk = row.querySelector(".ep-noserial");

  noSerialChk.addEventListener("change", () => {
    if (noSerialChk.checked) {
      serialInp.value = "";
      serialInp.disabled = true;
      serialInp.required = false;
      serialInp.placeholder = "Sin serial";
    } else {
      serialInp.disabled = false;
      serialInp.required = true;
      serialInp.placeholder = "Ej. SN-44910";
    }
  });

  row.querySelector(".btn-remove-part").addEventListener("click", () => {
    row.remove();
  });

  el.partsContainer.appendChild(row);
}

export function closeEquipModal() {
  const el = getEquipFormElements();
  el.modal.classList.add("hidden");
  el.form.reset();
  el.partsContainer.innerHTML = "";
  el.docIdInput.value = "";
}

export function openNewEquipModal() {
  const el = getEquipFormElements();
  el.form.reset();
  el.partsContainer.innerHTML = "";
  el.docIdInput.value = "";
  el.modalTitle.textContent = "Registrar Equipo Completo";
  const prefix = getEquipTypePrefix(el.typeSelect.value);
  const newCode = generateRandomCode(prefix);
  el.codeInput.value = newCode;
  state.autoGeneratedEquipCode = newCode;
  state.originalEqCodeWhenEditing = newCode;
  el.noSerialCheckbox.checked = false;
  syncEquipSerialState();
  configureEqCodeInputForRole(false);

  addEquipmentPartRow({ category: "Procesador (CPU)" });
  addEquipmentPartRow({ category: "Memoria RAM" });
  addEquipmentPartRow({ category: "Almacenamiento (SSD/HDD)" });
  addEquipmentPartRow({ category: "Tarjeta Madre (Motherboard)" });

  el.modal.classList.remove("hidden");
}

export function openEditEquipModal(id) {
  const eq = state.equipmentList.find((e) => e.id === id);
  if (!eq) return;
  if (getPendingRequestForTarget("equipos", id)) {
    alert(`El equipo "${eq.name}" (${eq.code}) tiene una solicitud pendiente de revisión y está bloqueado contra modificaciones hasta que el Administrador la resuelva.`);
    return;
  }
  const el = getEquipFormElements();

  el.docIdInput.value = eq.id;
  el.modalTitle.textContent =
    state.currentRole === "admin" ? "Editar Equipo Completo" : "Solicitar Edición de Equipo";
  el.codeInput.value = eq.code;
  state.autoGeneratedEquipCode = eq.code;
  state.originalEqCodeWhenEditing = eq.code;
  el.nameInput.value = eq.name;
  el.typeSelect.value = eq.type || "PC de Escritorio (Torre)";
  el.brandInput.value = eq.brand || "";

  const isNoSerial = Boolean(eq.noSerial || !eq.serial);
  el.noSerialCheckbox.checked = isNoSerial;
  syncEquipSerialState();
  if (!isNoSerial) {
    el.serialInput.value = eq.serial || "";
  }

  el.statusSelect.value = eq.status || "Operativo";
  el.locationInput.value = eq.location || "";
  el.notesInput.value = eq.notes || "";
  el.editReasonInput.value = "";

  el.partsContainer.innerHTML = "";
  const parts = Array.isArray(eq.parts) ? eq.parts : [];
  parts.forEach((p) => addEquipmentPartRow(p));

  configureEqCodeInputForRole(true);
  el.modal.classList.remove("hidden");
}

function validateEquipmentSerials(eqSerial, eqNoSerial, parts, excludeEqId = "") {
  const seenInForm = new Set();

  if (!eqNoSerial && eqSerial) {
    seenInForm.add(eqSerial);
    // Contra piezas individuales
    const dupInv = state.inventoryList.find(
      (i) => !i.noSerial && i.serial && i.serial.trim().toUpperCase() === eqSerial
    );
    if (dupInv) {
      return `El serial del equipo "${eqSerial}" ya está registrado en la pieza individual "${dupInv.name}" (${dupInv.code}).`;
    }
    // Contra otros equipos y sus piezas
    for (const otherEq of state.equipmentList) {
      if (otherEq.id === excludeEqId) continue;
      if (!otherEq.noSerial && otherEq.serial && otherEq.serial.trim().toUpperCase() === eqSerial) {
        return `El serial "${eqSerial}" ya pertenece al equipo "${otherEq.name}" (${otherEq.code}).`;
      }
      const otherParts = Array.isArray(otherEq.parts) ? otherEq.parts : [];
      const dupPart = otherParts.find(
        (p) => !p.noSerial && p.serial && p.serial.trim().toUpperCase() === eqSerial
      );
      if (dupPart) {
        return `El serial "${eqSerial}" ya está registrado en una pieza del equipo "${otherEq.name}" (${otherEq.code}).`;
      }
    }
  }

  // Validar seriales de las piezas internas del formulario
  for (const p of parts) {
    if (p.noSerial || !p.serial) continue;
    const pSerial = p.serial.trim().toUpperCase();

    if (seenInForm.has(pSerial)) {
      return `El serial "${pSerial}" está repetido dentro de este mismo equipo (${p.name}).`;
    }
    seenInForm.add(pSerial);

    const dupInv = state.inventoryList.find(
      (i) => !i.noSerial && i.serial && i.serial.trim().toUpperCase() === pSerial
    );
    if (dupInv) {
      return `El serial "${pSerial}" de la pieza "${p.name}" ya está registrado en inventario individual (${dupInv.code}).`;
    }

    for (const otherEq of state.equipmentList) {
      if (otherEq.id === excludeEqId) continue;
      if (!otherEq.noSerial && otherEq.serial && otherEq.serial.trim().toUpperCase() === pSerial) {
        return `El serial "${pSerial}" de "${p.name}" coincide con el chasis del equipo "${otherEq.name}" (${otherEq.code}).`;
      }
      const otherParts = Array.isArray(otherEq.parts) ? otherEq.parts : [];
      const dupPart = otherParts.find(
        (op) => !op.noSerial && op.serial && op.serial.trim().toUpperCase() === pSerial
      );
      if (dupPart) {
        return `El serial "${pSerial}" de "${p.name}" ya está asignado a "${dupPart.name}" en el equipo "${otherEq.name}" (${otherEq.code}).`;
      }
    }
  }

  return null;
}

export function initEquipFormEvents() {
  const el = getEquipFormElements();

  el.noSerialCheckbox.addEventListener("change", syncEquipSerialState);

  el.typeSelect.addEventListener("change", () => {
    const isEditing = Boolean(el.docIdInput.value);
    if (isEditing) return;
    const currentVal = el.codeInput.value.trim().toUpperCase();
    if (!currentVal || currentVal === state.autoGeneratedEquipCode) {
      const newCode = generateRandomCode(getEquipTypePrefix(el.typeSelect.value));
      el.codeInput.value = newCode;
      state.autoGeneratedEquipCode = newCode;
      state.originalEqCodeWhenEditing = newCode;
    }
  });

  document.getElementById("btn-add-eq-part").addEventListener("click", () => addEquipmentPartRow());
  document.getElementById("btn-open-eq-modal").addEventListener("click", openNewEquipModal);
  document.getElementById("btn-quick-new-equip").addEventListener("click", openNewEquipModal);
  document.getElementById("btn-close-eq-modal").addEventListener("click", closeEquipModal);
  document.getElementById("btn-cancel-eq-modal").addEventListener("click", closeEquipModal);

  el.form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (isSubmittingEquip) return;

    const docId = el.docIdInput.value;
    if (docId && getPendingRequestForTarget("equipos", docId)) {
      alert("Este equipo tiene una solicitud activa pendiente de aprobación y no puede modificarse.");
      return;
    }
    const isAdmin = state.currentRole === "admin";
    const code = isAdmin
      ? el.codeInput.value.trim().toUpperCase()
      : state.originalEqCodeWhenEditing;

    const name = el.nameInput.value.trim();
    const type = el.typeSelect.value;
    const brand = el.brandInput.value.trim();
    const noSerial = el.noSerialCheckbox.checked;
    const serial = noSerial ? "" : el.serialInput.value.trim().toUpperCase();
    const status = el.statusSelect.value;
    const location = el.locationInput.value.trim();
    const notes = el.notesInput.value.trim();
    const reason = el.editReasonInput.value.trim();

    if (!code) {
      alert("El código del equipo no puede quedar vacío.");
      return;
    }
    if (!name) {
      alert("El nombre o identificación del equipo es obligatorio.");
      return;
    }
    if (!noSerial && !serial) {
      alert("Debe ingresar el serial del equipo o marcar 'Sin serial'.");
      return;
    }
    if (docId && !isAdmin && !reason) {
      alert("Debe indicar el motivo de la solicitud de edición para el administrador.");
      return;
    }

    const duplicateCode =
      state.equipmentList.find((eq) => eq.code === code && eq.id !== docId) ||
      state.inventoryList.find((i) => i.code === code);
    if (duplicateCode) {
      alert(`El código "${code}" ya está en uso (${duplicateCode.name}). Utilice uno distinto.`);
      return;
    }

    const partRows = Array.from(el.partsContainer.querySelectorAll(".eq-part-row"));
    const parts = [];
    for (const row of partRows) {
      const pCat = row.querySelector(".ep-cat").value;
      const pName = row.querySelector(".ep-name").value.trim();
      const pBrand = row.querySelector(".ep-brand").value.trim();
      const pNoSerial = row.querySelector(".ep-noserial").checked;
      const pSerial = pNoSerial ? "" : row.querySelector(".ep-serial").value.trim().toUpperCase();
      const pStatus = row.querySelector(".ep-status").value;

      if (!pName) {
        alert("Todas las filas de piezas agregadas deben tener un nombre.");
        return;
      }
      if (!pNoSerial && !pSerial) {
        alert(`La pieza "${pName}" requiere un serial o marcar la casilla "Sin serial".`);
        return;
      }

      parts.push({
        category: pCat,
        name: pName,
        brand: pBrand,
        serial: pSerial,
        noSerial: pNoSerial,
        status: pStatus
      });
    }

    const serialConflict = validateEquipmentSerials(serial, noSerial, parts, docId);
    if (serialConflict) {
      alert(serialConflict);
      return;
    }

    const baseData = {
      code,
      name,
      type,
      brand,
      serial,
      noSerial,
      status,
      location,
      notes,
      parts
    };

    isSubmittingEquip = true;
    const prevBtnText = el.btnSave.textContent;
    el.btnSave.disabled = true;
    el.btnSave.textContent = "Procesando...";

    try {
      const serialTag = noSerial ? "Sin serial" : `S/N: ${serial}`;
      if (!docId) {
        await addDoc(collection(db, "equipos"), {
          ...baseData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedBy: state.currentUser.email
        });
        const customCode = code !== state.originalEqCodeWhenEditing;
        await logAudit(
          customCode ? "ALTA EQUIPO + CÓDIGO" : "ALTA DE EQUIPO",
          code,
          `Registró equipo "${name}" (${serialTag}, ${parts.length} piezas internas).`,
          customCode
        );
        closeEquipModal();
      } else if (isAdmin) {
        await updateDoc(doc(db, "equipos", docId), {
          ...baseData,
          updatedAt: serverTimestamp(),
          updatedBy: state.currentUser.email
        });
        const codeModified = code !== state.originalEqCodeWhenEditing;
        await logAudit(
          codeModified ? "CAMBIO CÓDIGO EQUIPO" : "EDICIÓN DE EQUIPO",
          code,
          `Actualizó equipo "${name}" (${serialTag}, ${parts.length} piezas internas).`,
          codeModified
        );
        closeEquipModal();
      } else {
        const currentEq = state.equipmentList.find((e) => e.id === docId);
        if (!currentEq) return;

        const originalData = {
          code: currentEq.code,
          name: currentEq.name,
          type: currentEq.type || "PC de Escritorio (Torre)",
          brand: currentEq.brand || "",
          serial: currentEq.noSerial ? "" : (currentEq.serial || ""),
          noSerial: Boolean(currentEq.noSerial || !currentEq.serial),
          status: currentEq.status || "Operativo",
          location: currentEq.location || "",
          notes: currentEq.notes || "",
          parts: Array.isArray(currentEq.parts) ? currentEq.parts : []
        };

        const sent = await createEditRequest({
          targetCollection: "equipos",
          targetId: docId,
          targetCode: currentEq.code,
          targetName: currentEq.name,
          requestKind: "edicion_equipo",
          reason,
          originalData,
          proposedData: baseData
        });
        if (sent) closeEquipModal();
      }
    } catch (err) {
      alert("Error al procesar el equipo: " + (err?.message || "Verifique permisos en firestore.rules"));
    } finally {
      isSubmittingEquip = false;
      el.btnSave.disabled = false;
      el.btnSave.textContent = prevBtnText;
    }
  });
}
