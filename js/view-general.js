// =========================================================================
// VISTA GENERAL (CONSOLIDADO DE PIEZAS SUELTAS + INSTALADAS EN EQUIPOS)
// =========================================================================
import { PART_CATEGORIES, getCategoryPrefix, getPendingRequestForTarget, state } from "./state.js";
import { escapeHTML, formatSerialHTML, getStatusClass } from "./utils.js";

export function getUnifiedPieces() {
  const unified = [];

  for (const item of state.inventoryList) {
    unified.push({
      uid: `inv_${item.id}`,
      targetCollection: "inventario",
      targetId: item.id,
      sourceType: "suelta",
      sourceCode: item.code,
      sourceName: "Pieza Suelta en Taller",
      name: item.name,
      category: item.category,
      brand: item.brand || "",
      serial: item.noSerial ? "" : (item.serial || ""),
      noSerial: Boolean(item.noSerial || !item.serial),
      qty: Number(item.qty || 0),
      status: item.status || "Operativo (Usado)",
      location: item.location || "Sin asignar",
      notes: item.notes || ""
    });
  }

  for (const eq of state.equipmentList) {
    const parts = Array.isArray(eq.parts) ? eq.parts : [];
    parts.forEach((p, idx) => {
      const mappedStatus =
        p.status ||
        (eq.status === "Operativo"
          ? "Operativo (Usado)"
          : eq.status === "Dañado / Descarte"
          ? "Dañado / Descarte"
          : "En Revisión");

      unified.push({
        uid: `eq_${eq.id}_${idx}`,
        targetCollection: "equipos",
        targetId: eq.id,
        sourceType: "equipo",
        sourceCode: eq.code,
        sourceName: eq.name,
        equipmentId: eq.id,
        name: p.name,
        category: p.category || "Otro",
        brand: p.brand || "",
        serial: p.noSerial ? "" : (p.serial || ""),
        noSerial: Boolean(p.noSerial || !p.serial),
        qty: 1,
        status: mappedStatus,
        location: eq.location || "En Equipo",
        notes: ""
      });
    });
  }

  return unified;
}

export function updateKPIs() {
  const unified = getUnifiedPieces();

  const sueltasUnits = state.inventoryList.reduce((acc, i) => acc + Number(i.qty || 0), 0);
  const enEquiposUnits = state.equipmentList.reduce(
    (acc, eq) => acc + (Array.isArray(eq.parts) ? eq.parts.length : 0),
    0
  );
  const totalGeneralPiezas = sueltasUnits + enEquiposUnits;
  const totalOperativasGen = unified
    .filter((u) => u.status === "Nuevo" || u.status === "Operativo (Usado)")
    .reduce((acc, u) => acc + Number(u.qty || 0), 0);
  const totalRevisionGen = unified
    .filter((u) => u.status === "En Revisión" || u.status === "Dañado / Descarte")
    .reduce((acc, u) => acc + Number(u.qty || 0), 0);

  document.getElementById("kpi-gen-total-piezas").textContent = totalGeneralPiezas;
  document.getElementById("kpi-gen-desglose").textContent = `${sueltasUnits} sueltas + ${enEquiposUnits} en equipos`;
  document.getElementById("kpi-gen-equipos").textContent = state.equipmentList.length;
  document.getElementById("kpi-gen-operativas").textContent = totalOperativasGen;
  document.getElementById("kpi-gen-revision").textContent = totalRevisionGen;

  const totalItems = state.inventoryList.length;
  const operativasInd = state.inventoryList
    .filter((i) => i.status === "Nuevo" || i.status === "Operativo (Usado)")
    .reduce((acc, i) => acc + Number(i.qty || 0), 0);
  const sinSerialCount = state.inventoryList.filter((i) => i.noSerial || !i.serial).length;

  document.getElementById("kpi-total-items").textContent = totalItems;
  document.getElementById("kpi-total-stock").textContent = sueltasUnits;
  document.getElementById("kpi-operativas").textContent = operativasInd;
  document.getElementById("kpi-sin-serial").textContent = sinSerialCount;

  const eqOperativos = state.equipmentList.filter((e) => e.status === "Operativo").length;
  const eqRevision = state.equipmentList.filter(
    (e) => e.status === "En Revisión" || e.status === "Para Despiece" || e.status === "Dañado / Descarte"
  ).length;

  document.getElementById("kpi-eq-total").textContent = state.equipmentList.length;
  document.getElementById("kpi-eq-operativos").textContent = eqOperativos;
  document.getElementById("kpi-eq-piezas").textContent = enEquiposUnits;
  document.getElementById("kpi-eq-revision").textContent = eqRevision;

  renderCategorySummaryPills(unified);
}

export function renderCategorySummaryPills(unified) {
  const container = document.getElementById("category-pills-grid");
  const activeCat = document.getElementById("gen-filter-category").value;

  container.innerHTML = PART_CATEGORIES.map((cat) => {
    const prefix = getCategoryPrefix(cat);
    const itemsInCat = unified.filter((u) => u.category === cat);
    const total = itemsInCat.reduce((acc, u) => acc + Number(u.qty || 0), 0);
    const sueltas = itemsInCat
      .filter((u) => u.sourceType === "suelta")
      .reduce((acc, u) => acc + Number(u.qty || 0), 0);
    const enEq = total - sueltas;
    const isActive = activeCat === cat ? "active" : "";

    return `
      <button type="button" class="cat-stat-pill ${isActive}" data-cat="${escapeHTML(cat)}">
        <span class="cat-stat-name" title="${escapeHTML(cat)}">${escapeHTML(cat)} · <small style="color:#64748b">${prefix}-</small></span>
        <span class="cat-stat-count">${total}</span>
        <span class="cat-stat-breakdown">${sueltas} sueltas · ${enEq} en equipos</span>
      </button>
    `;
  }).join("");

  container.querySelectorAll(".cat-stat-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      const select = document.getElementById("gen-filter-category");
      select.value = select.value === btn.dataset.cat ? "" : btn.dataset.cat;
      renderGeneralView();
      updateKPIs();
    });
  });
}

export function renderGeneralView() {
  const tbody = document.getElementById("general-tbody");
  const term = document.getElementById("gen-search-input").value.toLowerCase().trim();
  const catFilter = document.getElementById("gen-filter-category").value;
  const originFilter = document.getElementById("gen-filter-origin").value;
  const statusFilter = document.getElementById("gen-filter-status").value;

  const unified = getUnifiedPieces();

  const filtered = unified.filter((item) => {
    const matchText =
      !term ||
      (item.sourceCode && item.sourceCode.toLowerCase().includes(term)) ||
      (item.sourceName && item.sourceName.toLowerCase().includes(term)) ||
      (item.name && item.name.toLowerCase().includes(term)) ||
      (item.brand && item.brand.toLowerCase().includes(term)) ||
      (item.serial && item.serial.toLowerCase().includes(term)) ||
      (item.location && item.location.toLowerCase().includes(term));
    const matchCat = !catFilter || item.category === catFilter;
    const matchOrigin = !originFilter || item.sourceType === originFilter;
    const matchStatus = !statusFilter || item.status === statusFilter;
    return matchText && matchCat && matchOrigin && matchStatus;
  });

  const totalFilteredUnits = filtered.reduce((acc, u) => acc + Number(u.qty || 0), 0);
  document.getElementById("gen-filtered-count").textContent = totalFilteredUnits;
  document.getElementById("gen-filtered-rows").textContent = filtered.length;

  const hasFilters = Boolean(term || catFilter || originFilter || statusFilter);
  document.getElementById("btn-clear-gen-filters").classList.toggle("hidden", !hasFilters);

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" class="text-center">No hay piezas registradas que coincidan con el filtro seleccionado.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map((item) => {
      const pendingReq = getPendingRequestForTarget(item.targetCollection, item.targetId);
      return `
    <tr class="${pendingReq ? "row-has-pending" : ""}">
      <td>
        <span class="code-badge">${escapeHTML(item.sourceCode)}</span>
        ${pendingReq ? `<br><span class="pending-approval-chip" title="Registro bloqueado por solicitud pendiente de aprobación">🔒 Solicitud activa</span>` : ""}
      </td>
      <td><strong>${escapeHTML(item.name)}</strong></td>
      <td>${escapeHTML(item.category)}</td>
      <td>${escapeHTML(item.brand || "-")}</td>
      <td>${formatSerialHTML(item)}</td>
      <td>
        ${
          item.sourceType === "suelta"
            ? `<span class="origin-badge origin-suelta">Pieza Suelta</span>`
            : `<span class="origin-badge origin-equipo" title="${escapeHTML(item.sourceName)}">En equipo: ${escapeHTML(item.sourceName)}</span>`
        }
      </td>
      <td><strong>${item.qty}</strong></td>
      <td><span class="status-pill ${getStatusClass(item.status)}">${escapeHTML(item.status)}</span></td>
      <td>${escapeHTML(item.location || "Sin asignar")}</td>
    </tr>
  `;
    })
    .join("");
}

export function initGeneralEvents() {
  document.getElementById("gen-search-input").addEventListener("input", renderGeneralView);
  document.getElementById("gen-filter-category").addEventListener("change", () => {
    renderGeneralView();
    updateKPIs();
  });
  document.getElementById("gen-filter-origin").addEventListener("change", renderGeneralView);
  document.getElementById("gen-filter-status").addEventListener("change", renderGeneralView);

  document.getElementById("btn-clear-gen-filters").addEventListener("click", () => {
    document.getElementById("gen-search-input").value = "";
    document.getElementById("gen-filter-category").value = "";
    document.getElementById("gen-filter-origin").value = "";
    document.getElementById("gen-filter-status").value = "";
    renderGeneralView();
    updateKPIs();
  });
}
