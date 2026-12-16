// =========================================================================
// PUNTO DE ENTRADA PRINCIPAL — SISTEMA DE CONTROL DE INVENTARIO (MODULAR)
// =========================================================================
import { state, switchTab } from "./state.js";
import { setRefreshCallback } from "./sync.js";
import { initAuth } from "./auth.js";
import { initAuditEvents } from "./audit.js";
import { initGeneralEvents, renderGeneralView, updateKPIs } from "./view-general.js";
import { initPiezasEvents, renderInventory } from "./view-piezas.js";
import { initEquiposEvents, renderEquipos } from "./view-equipos.js";
import { initRequestsEvents, renderEditRequests } from "./requests.js";
import { initExportEvents } from "./export.js";
import { closeItemModal } from "./forms/form-pieza.js";
import { closeEquipModal } from "./forms/form-equipo.js";
import { closeReviewModal } from "./forms/form-solicitud.js";
import { closeSalidaModal, initSalidaEvents, openSalidaModal } from "./salida-piezas.js";

// Conectar actualización unificada de todas las vistas
setRefreshCallback(() => {
  updateKPIs();
  renderInventory();
  renderEquipos();
  renderGeneralView();
  renderEditRequests();
});

// Navegación por pestañas
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (btn.classList.contains("admin-only") && state.currentRole !== "admin") return;
    switchTab(btn.dataset.tab);
  });
});

// Accesibilidad: Cerrar modales con tecla Escape
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeItemModal();
    closeEquipModal();
    closeReviewModal();
    closeSalidaModal();
    const detailModal = document.getElementById("equip-detail-modal");
    if (detailModal) detailModal.classList.add("hidden");
  }
});

// Inicializar módulos
initGeneralEvents();
initPiezasEvents();
initEquiposEvents();
initSalidaEvents();
initRequestsEvents();
initAuditEvents();
initExportEvents();
initAuth();

document.getElementById("btn-quick-salida-piece")?.addEventListener("click", () => openSalidaModal(null));
