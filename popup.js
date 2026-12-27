const SETTINGS_KEY = "gmaps_lp_settings_v1";
const LEADS_KEY = "gmaps_lp_leads_v1";

document.addEventListener("DOMContentLoaded", () => {
  const catIn = document.getElementById("cat-in");
  const locIn = document.getElementById("loc-in");
  const savedCountEl = document.getElementById("saved-count");
  const startNowBtn = document.getElementById("start-now-btn");
  const openDashBtn = document.getElementById("open-dash-btn");

  chrome.storage.local.get([SETTINGS_KEY, LEADS_KEY], (res) => {
    const s = res && res[SETTINGS_KEY];
    if (s) {
      if (s.category) catIn.value = s.category;
      if (s.location) locIn.value = s.location;
    }
    const count = res && Array.isArray(res[LEADS_KEY]) ? res[LEADS_KEY].length : 0;
    savedCountEl.textContent = `${count} saved`;
  });

  startNowBtn.addEventListener("click", () => {
    const category = catIn.value.trim();
    const location = locIn.value.trim();
    if (!category) {
      catIn.focus();
      return;
    }
    chrome.runtime.sendMessage(
      {
        type: "OPEN_RUNNER",
        quickLaunch: { category, location, autoStart: true }
      },
      () => window.close()
    );
  });

  openDashBtn.addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "OPEN_RUNNER" }, () => window.close());
  });
});
