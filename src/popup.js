(function () {
  "use strict";

  const {
    DEFAULT_SETTINGS,
    normalizeBrand,
    parseBrandInput,
    mergeBrands,
    removeBrand
  } = globalThis.VintedBrandFilter;

  const PRESET_BRANDS = [
    "Shein",
    "Primark",
    "Boohoo",
    "PrettyLittleThing",
    "Temu",
    "Romwe",
    "Fashion Nova",
    "H&M"
  ];

  const popupEl = document.querySelector(".popup");
  const enabledToggle = document.getElementById("enabledToggle");
  const variantsToggle = document.getElementById("variantsToggle");
  const addForm = document.getElementById("addForm");
  const brandInput = document.getElementById("brandInput");
  const brandList = document.getElementById("brandList");
  const brandCount = document.getElementById("brandCount");
  const emptyState = document.getElementById("emptyState");
  const clearBtn = document.getElementById("clearBtn");
  const statusText = document.getElementById("statusText");
  const presetsContainer = document.getElementById("presetsContainer");

  let state = { ...DEFAULT_SETTINGS };

  function saveState(patch) {
    state = { ...state, ...patch };
    chrome.storage.sync.set(patch, () => {
      render();
      refreshTabStats();
    });
  }

  function render() {
    enabledToggle.checked = state.enabled;
    variantsToggle.checked = state.matchVariants;
    popupEl.classList.toggle("disabled", !state.enabled);

    const brands = state.blockedBrands;
    brandCount.textContent = String(brands.length);
    clearBtn.hidden = brands.length === 0;
    emptyState.hidden = brands.length > 0;

    brandList.textContent = "";
    for (const brand of brands) {
      const li = document.createElement("li");
      li.className = "brand-chip";

      const label = document.createElement("span");
      label.textContent = brand;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("aria-label", `Remove ${brand}`);
      btn.title = `Unblock ${brand}`;
      btn.textContent = "×";
      btn.addEventListener("click", () => {
        saveState({ blockedBrands: removeBrand(state.blockedBrands, brand) });
      });

      li.appendChild(label);
      li.appendChild(btn);
      brandList.appendChild(li);
    }

    const blockedNorms = new Set(brands.map(normalizeBrand));
    presetsContainer.textContent = "";
    for (const preset of PRESET_BRANDS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "preset-btn";
      const alreadyAdded = blockedNorms.has(normalizeBrand(preset));
      btn.disabled = alreadyAdded;
      btn.textContent = alreadyAdded ? `✓ ${preset}` : `+ ${preset}`;
      btn.addEventListener("click", () => {
        saveState({ blockedBrands: mergeBrands(state.blockedBrands, [preset]) });
      });
      presetsContainer.appendChild(btn);
    }
  }

  function refreshTabStats() {
    if (!state.enabled) {
      statusText.textContent = "Filtering paused";
      return;
    }

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs && tabs[0];
      if (!tab || typeof tab.id !== "number") {
        statusText.textContent = "Ready on Vinted";
        return;
      }

      chrome.tabs.sendMessage(tab.id, { type: "GET_STATS" }, (response) => {
        if (chrome.runtime.lastError || !response) {
          statusText.textContent = "Open a Vinted tab to filter";
          return;
        }
        const n = response.hiddenCount || 0;
        if (n === 0) {
          statusText.textContent = "No items hidden on this page";
        } else {
          statusText.textContent = `${n} ${n === 1 ? "item" : "items"} hidden on this page`;
        }
      });
    });
  }

  addForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const additions = parseBrandInput(brandInput.value);
    if (additions.length === 0) {
      return;
    }
    brandInput.value = "";
    saveState({ blockedBrands: mergeBrands(state.blockedBrands, additions) });
  });

  enabledToggle.addEventListener("change", () => {
    saveState({ enabled: enabledToggle.checked });
  });

  variantsToggle.addEventListener("change", () => {
    saveState({ matchVariants: variantsToggle.checked });
  });

  clearBtn.addEventListener("click", () => {
    saveState({ blockedBrands: [] });
  });

  chrome.storage.sync.get(DEFAULT_SETTINGS, (stored) => {
    state = {
      enabled: typeof stored.enabled === "boolean" ? stored.enabled : true,
      matchVariants: typeof stored.matchVariants === "boolean" ? stored.matchVariants : true,
      blockedBrands: Array.isArray(stored.blockedBrands) ? stored.blockedBrands : []
    };
    render();
    refreshTabStats();
  });
})();
