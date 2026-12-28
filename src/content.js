(function () {
  "use strict";

  const { DEFAULT_SETTINGS, resolveBrand, isBrandBlocked, countBrands } =
    globalThis.VintedBrandFilter;

  const HIDDEN_ATTR = "data-vbf-hidden";

  // Vinted's class names are hashed per build (e.g. "HmDNda_feed-grid__item"), so only
  // data-testid is stable. Every product card, on every page, has an overlay link whose
  // testid is "<card testid>--overlay-link":
  //   catalog/profile "product-item-id-123", home "feed-item",
  //   seller carousel "item-123", item page "other_user_items-123"
  const OVERLAY_SUFFIX = "--overlay-link";
  const TITLE_SUFFIX = "--description-title";
  const GRID_CELL = '[data-testid="grid-item"]';

  let settings = { ...DEFAULT_SETTINGS };
  let hiddenCount = 0;
  let scheduledFrame = null;

  /**
   * Find every product card on the page, with the overlay link that identifies it.
   */
  function findCards() {
    const cards = [];
    for (const link of document.querySelectorAll(`[data-testid$="${OVERLAY_SUFFIX}"]`)) {
      const cardTestId = link.getAttribute("data-testid").slice(0, -OVERLAY_SUFFIX.length);
      let el = link.parentElement;
      while (el && el.getAttribute("data-testid") !== cardTestId) {
        el = el.parentElement;
      }
      if (el) {
        cards.push({ el, link });
      }
    }
    return cards;
  }

  function getBrand({ el, link }) {
    const title = el.querySelector(`[data-testid$="${TITLE_SUFFIX}"]`);
    return resolveBrand(title ? title.textContent : "", link.textContent.trim() || link.title);
  }

  /**
   * Climb from a card through wrappers that hold nothing else, so hiding it leaves no
   * gap in the surrounding list or carousel.
   */
  function getHideTarget(card) {
    let target = card;
    for (let i = 0; i < 3; i += 1) {
      const parent = target.parentElement;
      if (!parent || parent === document.body || parent.children.length !== 1) {
        break;
      }
      target = parent;
    }
    return target;
  }

  /**
   * Scan the page and show/hide product cards according to current settings.
   */
  function applyFilter() {
    if (scheduledFrame !== null) {
      window.cancelAnimationFrame(scheduledFrame);
      scheduledFrame = null;
    }

    // The extension was reloaded or removed: this copy no longer receives settings, so
    // stop rather than fight the copy that replaces it.
    if (!chrome.runtime?.id) {
      observer.disconnect();
      return;
    }

    const targets = new Set();
    const cells = new Map();
    let count = 0;

    if (settings.enabled && settings.blockedBrands.length > 0) {
      for (const card of findCards()) {
        const blocked = isBrandBlocked(getBrand(card), settings.blockedBrands, {
          matchVariants: settings.matchVariants
        });
        if (blocked) {
          count += 1;
          targets.add(getHideTarget(card.el));
        }

        // A grid cell is usually one card, but a promoted seller's carousel is a single
        // cell holding many. Only hide the cell when nothing in it should stay visible.
        const cell = card.el.closest(GRID_CELL);
        if (cell) {
          cells.set(cell, (cells.get(cell) ?? true) && blocked);
        }
      }
      for (const [cell, allBlocked] of cells) {
        if (allBlocked) {
          targets.add(cell);
        }
      }
    }

    for (const el of document.querySelectorAll(`[${HIDDEN_ATTR}]`)) {
      if (!targets.has(el)) {
        el.removeAttribute(HIDDEN_ATTR);
      }
    }
    for (const el of targets) {
      if (!el.hasAttribute(HIDDEN_ATTR)) {
        el.setAttribute(HIDDEN_ATTR, "");
      }
    }

    hiddenCount = count;
  }

  function scheduleFilter() {
    if (scheduledFrame === null) {
      scheduledFrame = window.requestAnimationFrame(() => {
        scheduledFrame = null;
        applyFilter();
      });
    }
  }

  /**
   * Read settings from storage and apply them to the page.
   */
  function refresh(done) {
    chrome.storage.sync.get(DEFAULT_SETTINGS, (stored) => {
      if (!chrome.runtime.lastError) {
        settings = {
          enabled: typeof stored.enabled === "boolean" ? stored.enabled : true,
          matchVariants: typeof stored.matchVariants === "boolean" ? stored.matchVariants : true,
          blockedBrands: Array.isArray(stored.blockedBrands) ? stored.blockedBrands : []
        };
      }
      applyFilter();
      if (done) {
        done();
      }
    });
  }

  // Observe infinite scroll, pagination, and SPA route transitions. characterData covers
  // React reusing a card's DOM nodes for a different item.
  const observer = new MutationObserver(scheduleFilter);
  observer.observe(document, { childList: true, characterData: true, subtree: true });

  // React to changes made in the popup (or synced from another device)
  chrome.storage.onChanged.addListener((_changes, areaName) => {
    if (areaName === "sync") {
      refresh();
    }
  });

  // Answer popup requests for this tab's hidden count and the brands on it (hidden ones
  // included). Re-reads settings first, as the popup asks right after saving and the change
  // event may not have arrived yet.
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message && message.type === "GET_STATS") {
      refresh(() => {
        sendResponse({ hiddenCount, brands: countBrands(findCards().map(getBrand)) });
      });
      return true;
    }
  });

  refresh();
})();
