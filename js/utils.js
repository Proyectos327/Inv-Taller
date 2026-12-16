// =========================================================================
// UTILIDADES GENERALES (Códigos aleatorios, Seriales, Estados, CSV, HTML y Toast)
// =========================================================================
import { state } from "./state.js";

export function escapeHTML(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function generateRandomCode(prefix = "PZA") {
  const cleanPrefix = String(prefix || "PZA").toUpperCase().replace(/[^A-Z0-9]/g, "") || "PZA";
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  do {
    let randomPart = "";
    for (let i = 0; i < 6; i++) {
      randomPart += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    code = `${cleanPrefix}-${randomPart}`;
  } while (
    state.inventoryList.some((item) => item.code === code) ||
    state.equipmentList.some((eq) => eq.code === code)
  );
  return code;
}

export function formatSerialHTML(item) {
  if (item.noSerial || !item.serial) {
    return `<span class="serial-missing">Sin serial</span>`;
  }
  return `<span class="serial-code">${escapeHTML(item.serial)}</span>`;
}

export function getStatusClass(status) {
  if (status === "Nuevo") return "status-nuevo";
  if (status === "Operativo (Usado)" || status === "Operativo") return "status-operativo";
  if (status === "En Revisión" || status === "Para Despiece") return "status-revision";
  return "status-danado";
}

export function downloadCSV(filename, rows) {
  const csvContent = rows
    .map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","))
    .join("\n");
  const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
}

export function playNotificationSound() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1100, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch (_) {}
}

export function showToast(title, message, type = "info", onClick = null) {
  const container = document.getElementById("toast-container");
  if (!container) return;

  const toast = document.createElement("div");
  toast.className = `toast-card toast-${type}`;
  toast.innerHTML = `
    <div class="toast-body">
      <strong>${escapeHTML(title)}</strong>
      <p>${escapeHTML(message)}</p>
    </div>
    <button type="button" class="toast-close" aria-label="Cerrar">&times;</button>
  `;

  if (typeof onClick === "function") {
    toast.style.cursor = "pointer";
    toast.addEventListener("click", (e) => {
      if (e.target.classList.contains("toast-close")) return;
      onClick();
      toast.remove();
    });
  }

  toast.querySelector(".toast-close").addEventListener("click", () => toast.remove());
  container.appendChild(toast);

  setTimeout(() => {
    if (toast.parentNode) toast.remove();
  }, 8500);
}
