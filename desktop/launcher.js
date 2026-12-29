(() => {
  const form = document.getElementById("connect-form");
  const serverInput = document.getElementById("server-input");
  const subtitleSelect = document.getElementById("subtitle-select");
  const preview = document.getElementById("subtitle-preview");
  const error = document.getElementById("error");

  function showError(text) {
    error.hidden = !text;
    error.textContent = text || "";
  }

  function applySubtitle(name) {
    subtitleSelect.value = name;
    preview.textContent = name;
    document.title = "hirrim";
  }

  async function boot() {
    const config = await window.chamakDesktop.getConfig();
    serverInput.value = config.server || "http://127.0.0.1:3000";
    applySubtitle(config.subtitle || "Kartal");
  }

  subtitleSelect.addEventListener("change", async () => {
    applySubtitle(subtitleSelect.value);
    await window.chamakDesktop.saveConfig({ subtitle: subtitleSelect.value });
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showError("");
    try {
      await window.chamakDesktop.openServer({
        server: serverInput.value,
        subtitle: subtitleSelect.value,
      });
    } catch {
      showError("Sunucuya bağlanılamadı. Adresi kontrol edin.");
    }
  });

  boot();
})();
