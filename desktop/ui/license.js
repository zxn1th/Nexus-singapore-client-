"use strict";
(function () {
  const $ = (id) => document.getElementById(id);
  const api = window.nexusLicense;

  function fmtDate(iso) {
    try { return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }); } catch { return iso; }
  }

  function render(s) {
    $("error").textContent = "";
    $("buy-section").hidden = s.mode === "licensed";
    $("manage-section").hidden = !s.licenseKey;
    if (s.mode === "licensed") {
      $("title").textContent = "NEXUS AI OS is activated";
      $("subtitle").textContent = s.currentPeriodEnd ? `Monthly plan, renews ${fmtDate(s.currentPeriodEnd)}.` : "Monthly plan active.";
      $("license-line").textContent = `Key ${s.licenseKey} on ${s.deviceName}.`;
    } else if (s.mode === "trial") {
      const days = Math.max(0, Math.ceil((s.msLeft || 0) / 86400000));
      $("title").textContent = `Free trial: ${days} day${days === 1 ? "" : "s"} left`;
      $("subtitle").textContent = `Your trial ends ${fmtDate(s.trialEndsAt)}. Buy a license to keep using NEXUS after that.`;
    } else {
      $("title").textContent = s.reason === "license_inactive" ? "Your license is not active" : "Your 7-day free trial has ended";
      $("subtitle").textContent = s.message || "Buy a monthly license or enter your key to keep using NEXUS. Your data stays on this computer.";
      if (s.licenseKey) $("license-line").textContent = `Key ${s.licenseKey} on ${s.deviceName}.`;
    }
  }

  async function refresh() {
    try { render(await api.status()); } catch (e) { $("subtitle").textContent = "Could not read license status."; }
  }

  $("buy").addEventListener("click", () => api.buy());
  $("portal").addEventListener("click", async () => {
    const r = await api.manageBilling();
    if (!r.ok) $("error").textContent = r.message || "Could not open billing.";
  });
  $("deactivate").addEventListener("click", async () => {
    if (!confirm("Release this computer's seat? NEXUS will need a key again on this computer.")) return;
    const r = await api.deactivate();
    if (!r.ok) $("error").textContent = r.message || "Could not deactivate.";
    refresh();
  });
  $("activate-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("error").textContent = "";
    $("success").textContent = "";
    const btn = $("activate");
    btn.disabled = true;
    btn.textContent = "Activating…";
    try {
      const r = await api.activate($("key").value);
      if (r.ok) {
        $("success").textContent = "Activated. Opening NEXUS…";
        render(r.status);
      } else {
        $("error").textContent = r.message || "Activation failed.";
      }
    } finally {
      btn.disabled = false;
      btn.textContent = "Activate";
    }
  });

  refresh();
})();
