"use strict";
(function () {
  const $ = (id) => document.getElementById(id);
  const api = window.nexusLicense;

  function fmtDate(iso) {
    try { return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }); } catch { return iso; }
  }

  function render(s) {
    $("buy-section").hidden = s.mode === "licensed";
    $("manage-section").hidden = !s.licenseKey;
    $("activate-section").hidden = s.mode === "licensed";
    if (s.mode === "licensed") {
      $("title").textContent = "NEXUS AI OS is activated";
      $("subtitle").textContent = s.currentPeriodEnd ? `Monthly plan, renews ${fmtDate(s.currentPeriodEnd)}.` : "Monthly plan active.";
      $("license-line").textContent = `Device: ${s.deviceName}`;
    } else if (s.mode === "trial") {
      const days = Math.max(0, Math.ceil((s.msLeft || 0) / 86400000));
      $("title").textContent = `Free trial: ${days} day${days === 1 ? "" : "s"} left`;
      $("subtitle").textContent = `Your trial ends ${fmtDate(s.trialEndsAt)}. Buy a license to keep using NEXUS after that.`;
    } else {
      $("title").textContent = s.reason === "license_inactive" ? "Your license is not active" : "Your 7-day free trial has ended";
      $("subtitle").textContent = s.message || "Buy a monthly license or enter your key to keep using NEXUS. Your data stays on this computer.";
      if (s.licenseKey) $("license-line").textContent = `Device: ${s.deviceName}`;
    }
  }

  async function refresh() {
    try { render(await api.status()); } catch { $("subtitle").textContent = "Could not read license status."; }
  }

  const controls = ["buy", "portal", "deactivate", "activate"].map($);
  let busy = false;
  async function perform(button, pending, fallback, action) {
    if (busy) return;
    busy = true;
    const label = button.textContent;
    $("error").textContent = "";
    $("success").textContent = "";
    for (const control of controls) control.disabled = true;
    button.textContent = pending;
    try {
      await action();
    } catch (error) {
      $("error").textContent = error instanceof Error ? error.message : fallback;
    } finally {
      button.textContent = label;
      for (const control of controls) control.disabled = false;
      busy = false;
    }
  }

  $("buy").addEventListener("click", () => perform($("buy"), "Opening checkout…", "Could not open checkout.", () => api.buy()));
  $("portal").addEventListener("click", () => perform($("portal"), "Opening billing…", "Could not open billing.", async () => {
    const result = await api.manageBilling();
    if (!result.ok) throw new Error(result.message || "Could not open billing.");
  }));
  $("deactivate").addEventListener("click", () => {
    if (!busy && confirm("Release this computer's seat?")) {
      void perform($("deactivate"), "Deactivating…", "Could not deactivate this device.", async () => {
        const result = await api.deactivate();
        if (!result.ok) throw new Error(result.message || "Could not deactivate this device.");
        await refresh();
      });
    }
  });
  $("activate-form").addEventListener("submit", (event) => {
    event.preventDefault();
    void perform($("activate"), "Activating…", "Activation failed.", async () => {
      const result = await api.activate($("key").value);
      if (!result.ok) throw new Error(result.message || "Activation failed.");
      $("key").value = "";
      $("success").textContent = "Activated. Opening NEXUS…";
      render(result.status);
    });
  });

  refresh();
})();
