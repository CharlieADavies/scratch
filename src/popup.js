(function () {
  "use strict";

  const {
    DEFAULT_SETTINGS,
    normalizeBrand,
    parseBrandInput,
    mergeBrands,
    removeBrand,
    isBrandBlocked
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
  const pageSection = document.getElementById("pageSection");
  const pageBrandList = document.getElementById("pageBrandList");
  const pageBrandCount = document.getElementById("pageBrandCount");
  const pageEmptyState = document.getElementById("pageEmptyState");
  const brandList = document.getElementById("brandList");
  const brandCount = document.getElementById("brandCount");
  const emptyState = document.getElementById("emptyState");
  const clearBtn = document.getElementById("clearBtn");
  const statusText = document.getElementById("statusText");
  const presetsContainer = document.getElementById("presetsContainer");

  let state = { ...DEFAULT_SETTINGS };
  let pageBrands = null; // [{ name, count }], or null when the tab isn't a Vinted page
  let saveFailed = false;

  function saveState(patch) {
    const previous = state;
    state = { ...state, ...patch };
    render();
    chrome.storage.sync.set(patch, () => {
      if (chrome.runtime.lastError) {
        // e.g. the list outgrew chrome.storage.sync's 8 KB per-item limit
        state = previous;
        render();
      }
      saveFailed = Boolean(chrome.runtime.lastError);
      refreshTab();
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

    updatePageBrandButtons();
  }

  /**
   * List the brands found on the tab. Rows are only rebuilt when the brands change, so
   * hiding one keeps the list's scroll position and keyboard focus.
   */
  function renderPageBrands(brands) {
    if (JSON.stringify(brands) === JSON.stringify(pageBrands)) {
      return;
    }
    if (brands && pageBrands && pageBrandList.matches(":hover")) {
      return; // don't move a row out from under the mouse; the next refresh catches up
    }
    pageBrands = brands;
    const found = brands || [];
    pageSection.hidden = brands === null;
    pageBrandCount.textContent = String(found.length);
    pageBrandList.hidden = found.length === 0;
    pageEmptyState.hidden = found.length > 0;

    pageBrandList.replaceChildren(...found.map(({ name, count }) => {
      const li = document.createElement("li");
      li.className = "page-brand";

      const label = document.createElement("span");
      label.className = "page-brand-name";
      label.textContent = name;
      label.title = name;

      const items = document.createElement("span");
      items.className = "page-brand-items";
      items.textContent = String(count);
      items.title = `${count} ${count === 1 ? "item" : "items"} on this page`;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.addEventListener("click", () => {
        saveState({
          blockedBrands: isListed(name)
            ? removeBrand(state.blockedBrands, name)
            : mergeBrands(state.blockedBrands, [name])
        });
      });

      li.append(label, items, btn);
      return li;
    }));
    updatePageBrandButtons();
  }

  function isListed(brand) {
    return state.blockedBrands.some((b) => normalizeBrand(b) === normalizeBrand(brand));
  }

  function updatePageBrandButtons() {
    (pageBrands || []).forEach(({ name }, i) => {
      const li = pageBrandList.children[i];
      const btn = li.querySelector("button");
      const listed = isListed(name);
      const hidden = isBrandBlocked(name, state.blockedBrands, {
        matchVariants: state.matchVariants
      });
      // Hidden but not listed: caught as a sub-line, so there is no entry of its own to undo
      const action = listed ? "Unhide" : hidden ? "Hidden" : "Hide";
      li.classList.toggle("is-hidden", hidden);
      btn.disabled = action === "Hidden";
      btn.textContent = action;
      btn.title = btn.disabled ? "Hidden as a sub-line of a brand in your list" : "";
      btn.setAttribute("aria-label", `${action} ${name}`);
    });
  }

  /**
   * Ask the tab's content script what it is hiding and which brands it can see. Browsers only
   * inject content scripts on page load, so a Vinted tab that was already open when the
   * extension was installed or reloaded has none (nor does one Safari has not yet been
   * allowed on): inject it (allowed by activeTab) and ask again. Resolves to null when the
   * tab isn't a Vinted page.
   */
  async function getTabStats(tab) {
    const ask = async () => {
      const stats = await chrome.tabs.sendMessage(tab.id, { type: "GET_STATS" });
      if (!stats) {
        // Chrome rejects when no content script is listening; Safari resolves with nothing.
        throw new Error("No content script answered");
      }
      return stats;
    };
    try {
      return await ask();
    } catch {
      const [{ matches, css, js }] = chrome.runtime.getManifest().content_scripts;
      const host = new URL(tab.url).hostname;
      const isVinted = matches.some((pattern) => {
        const domain = pattern.slice("*://*.".length, -"/*".length);
        return host === domain || host.endsWith(`.${domain}`);
      });
      if (!isVinted) {
        return null;
      }
      const target = { tabId: tab.id };
      await chrome.scripting.insertCSS({ target, files: css });
      await chrome.scripting.executeScript({ target, files: js });
      return ask();
    }
  }

  async function refreshTab() {
    let stats = null;
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      stats = await getTabStats(tab);
    } catch {
      // No tab, or a page extensions can't touch: treated as "not a Vinted tab" below
    }

    renderPageBrands(stats && stats.brands);

    if (saveFailed) {
      statusText.textContent = "Couldn't save: list may be too long";
    } else if (!state.enabled) {
      statusText.textContent = "Filtering paused";
    } else if (stats === null) {
      statusText.textContent = "Open a Vinted tab to filter";
    } else if (stats.hiddenCount === 0) {
      statusText.textContent = "No items hidden on this page";
    } else {
      const count = stats.hiddenCount;
      statusText.textContent = `${count} ${count === 1 ? "item" : "items"} hidden on this page`;
    }
  }

  /**
   * Refresh for as long as the popup is open: Vinted keeps adding items after the page has
   * loaded, so a single read can miss some.
   */
  async function keepTabFresh() {
    await refreshTab();
    setTimeout(keepTabFresh, 1000);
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
    keepTabFresh();
  });
})();
