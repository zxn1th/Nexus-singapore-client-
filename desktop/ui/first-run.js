(function () {
  "use strict";

  const form = document.getElementById("form");
  const errorEl = document.getElementById("error");
  const resultEl = document.getElementById("result");
  const submit = document.getElementById("submit");
  const note = document.getElementById("note");
  const confirm = document.getElementById("confirm");

  window.nexusDesktop
    .getInfo()
    .then((info) => {
      note.textContent = `Data folder: ${info.dataDir}`;
    })
    .catch(() => {});

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    errorEl.textContent = "";
    resultEl.textContent = "";
    const password = form.password.value;
    if (password !== form.confirm.value) {
      errorEl.textContent = "Passwords do not match.";
      confirm.focus();
      return;
    }
    submit.disabled = true;
    submit.textContent = "Creating account…";
    try {
      const result = await window.nexusDesktop.createAccount({
        displayName: form.displayName.value,
        username: form.username.value,
        email: form.email.value,
        password,
        usageConsent: form.usageConsent.checked,
      });
      if (!result.ok) {
        errorEl.textContent = result.error || "Could not create the account.";
        submit.disabled = false;
        submit.textContent = "Create account and open NEXUS";
        return;
      }
      submit.textContent = "Account created. Opening NEXUS…";
      resultEl.textContent = result.signedIn ? "You’re signed in." : `Sign in as ${result.username} on the next screen.`;
      if (result.usageConsentSaved === false) {
        errorEl.textContent = "Your usage preference could not be saved. You can update it in Settings.";
      }
    } catch (error) {
      errorEl.textContent = error && error.message ? error.message : String(error);
      submit.disabled = false;
      submit.textContent = "Create account and open NEXUS";
    }
  });
})();
