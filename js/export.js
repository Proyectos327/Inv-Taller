// =========================================================================
// EXPORTACIÓN DE REPORTES A CSV (GENERAL, PIEZAS, EQUIPOS Y BITÁCORA)
// =========================================================================
import { state } from "./state.js";
import { downloadCSV } from "./utils.js";
import { getUnifiedPieces } from "./view-general.js";

export function initExportEvents() {
  document.getElementById("btn-export-general-csv").addEventListener("click", () => {
    const unified = getUnifiedPieces();
    const headers = ["Código Origen", "Pieza", "Categoría", "Marca/Modelo", "Serial", "Origen", "Cantidad", "Estado", "Ubicación"];
    const rows = unified.map((u) => [
      u.sourceCode,
      u.name,
      u.category,
      u.brand,
      u.noSerial ? "Sin serial" : u.serial,
      u.sourceType === "suelta" ? "Pieza Suelta" : `Equipo: ${u.sourceName}`,
      u.qty,
      u.status,
      u.location
    ]);
    downloadCSV(`inventario_general_${new Date().toISOString().slice(0, 10)}.csv`, [headers, ...rows]);
  });

  document.getElementById("btn-export-csv").addEventListener("click", () => {
    const headers = ["Código", "Pieza", "Categoría", "Marca/Modelo", "Serial", "Cantidad", "Estado", "Ubicación", "Observaciones"];
    const rows = state.inventoryList.map((i) => [
      i.code,
      i.name,
      i.category,
      i.brand,
      i.noSerial || !i.serial ? "Sin serial" : i.serial,
      i.qty,
      i.status,
      i.location,
      i.notes
    ]);
    downloadCSV(`piezas_individuales_${new Date().toISOString().slice(0, 10)}.csv`, [headers, ...rows]);
  });

  document.getElementById("btn-export-eq-csv").addEventListener("click", () => {
    const headers = ["Código Equipo", "Nombre Equipo", "Tipo", "Marca/Modelo", "Serial Equipo", "Cant. Piezas", "Detalle Piezas", "Estado", "Ubicación"];
    const rows = state.equipmentList.map((eq) => {
      const parts = Array.isArray(eq.parts) ? eq.parts : [];
      const detail = parts
        .map((p) => `${p.category}: ${p.name} (${p.noSerial || !p.serial ? "Sin serial" : p.serial})`)
        .join(" | ");
      return [
        eq.code,
        eq.name,
        eq.type,
        eq.brand,
        eq.noSerial || !eq.serial ? "Sin serial" : eq.serial,
        parts.length,
        detail,
        eq.status,
        eq.location
      ];
    });
    downloadCSV(`equipos_completos_${new Date().toISOString().slice(0, 10)}.csv`, [headers, ...rows]);
  });

  document.getElementById("btn-export-audit").addEventListener("click", () => {
    if (state.currentRole !== "admin") return;
    const headers = ["Fecha/Hora", "Usuario", "Rol", "Acción", "Código", "Detalle"];
    const rows = state.auditList.map((a) => [
      a.timestamp?.toDate ? a.timestamp.toDate().toLocaleString("es-VE") : "",
      a.userEmail,
      a.userRole || "",
      a.actionType,
      a.itemCode,
      a.details
    ]);
    downloadCSV(`bitacora_auditoria_${new Date().toISOString().slice(0, 10)}.csv`, [headers, ...rows]);
  });
}
