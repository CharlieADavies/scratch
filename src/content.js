(function () {
  "use strict";

  const {
    DEFAULT_SETTINGS,
    extractBrandFromOverlayText,
    isBrandBlocked
  } = globalThis.VintedBrandFilter;

  const HIDDEN_CLASS = "vbf-hidden";
  const HIDDEN_ATTR = "data-vbf-hidden";

  let settings = { ...DEFAULT_SETTINGS };
  let hiddenCount = 0;
  let scheduledFrame = null;

  /**
   * Extract the brand name from a Vinted product card element.
   */
  function extractBrandFromCard(card) {
    // 1. Primary Vinted catalog/feed testid for the brand line
    const descTitle = card.querySelector('[data-testid$="--description-title"]');
    if (descTitle && descTitle.textContent) {
      const text = descTitle.textContent.trim();
      if (text) {
        return text;
      }
    }

    // 2. Overlay link title / aria-label contains structured "brand: <Brand>" metadata
    const overlayLink =
      card.querySelector('[data-testid$="--overlay-link"]') ||
      card.querySelector('a[href*="/items/"][title], a[href*="/items/"][aria-label]');
    if (overlayLink) {
      const metaText =
        overlayLink.getAttribute("title") || overlayLink.getAttribute("aria-label") || "";
      const parsed = extractBrandFromOverlayText(metaText);
      if (parsed) {
        return parsed;
      }
    }

    // 3. Explicit brand testid fallback
    const brandTestId = card.querySelector('[data-testid*="brand"]');
    if (brandTestId && brandTestId.textContent) {
      const text = brandTestId.textContent.trim();
      if (text) {
        return text;
      }
    }

    // 4. Legacy/fallback item-box description paragraph
    const descParagraph = card.querySelector(".new-item-box__description p");
    if (descParagraph && descParagraph.textContent) {
      const text = descParagraph.textContent.trim();
      if (text) {
        return text;
      }
    }

    return "";
  }

  /**
   * Resolve the hideable grid-cell wrapper for a product card element so hiding it
   * does not leave empty gaps in Vinted's grid layout.
   */
  function getHideTarget(card) {
    const gridCell = card.closest(
      '.feed-grid__item, [data-testid="grid-item"], [data-testid$="--grid-item"]'
    );
    if (gridCell && !gridCell.classList.contains("feed-grid__item--full-row")) {
      return gridCell;
    }
    return card;
  }

  /**
   * Find all distinct product card containers currently in the DOM.
   */
  function findProductCards() {
    const targets = new Set();

    // Standard feed grid items containing an item link or product-item testid
    const gridItems = document.querySelectorAll(
      '.feed-grid__item:not(.feed-grid__item--full-row), [data-testid="grid-item"], [data-testid$="--grid-item"]'
    );
    for (const item of gridItems) {
      if (
        item.querySelector(
          '[data-testid$="--description-title"], [data-testid$="--overlay-link"], a[href*="/items/"]'
        )
      ) {
        targets.add(item);
      }
    }

    // Fallback for carousels / recommendations / profile grids outside .feed-grid__item
    const productBoxes = document.querySelectorAll(
      '[data-testid^="product-item-id-"], .new-item-box__container'
    );
    for (const box of productBoxes) {
      const testId = box.getAttribute("data-testid") || "";
      // Skip inner sub-elements like --overlay-link, --image, --description-title
      if (testId.includes("--")) {
        continue;
      }
      targets.add(getHideTarget(box));
    }

    return targets;
  }

  /**
   * Scan the page and show/hide product cards according to current settings.
   */
  function applyFilter() {
    scheduledFrame = null;
    const cards = findProductCards();
    let count = 0;

    const active = settings.enabled && settings.blockedBrands.length > 0;

    for (const card of cards) {
      if (!active) {
        if (card.classList.contains(HIDDEN_CLASS)) {
          card.classList.remove(HIDDEN_CLASS);
          card.removeAttribute(HIDDEN_ATTR);
        }
        continue;
      }

      const brand = extractBrandFromCard(card);
      const shouldHide = isBrandBlocked(brand, settings.blockedBrands, {
        matchVariants: settings.matchVariants
      });

      if (shouldHide) {
        card.classList.add(HIDDEN_CLASS);
        card.setAttribute(HIDDEN_ATTR, "true");
        count += 1;
      } else if (card.classList.contains(HIDDEN_CLASS)) {
        card.classList.remove(HIDDEN_CLASS);
        card.removeAttribute(HIDDEN_ATTR);
      }
    }

    hiddenCount = count;
  }

  function scheduleFilter() {
    if (scheduledFrame !== null) {
      return;
    }
    scheduledFrame = window.requestAnimationFrame(applyFilter);
  }

  function loadSettings() {
    chrome.storage.sync.get(DEFAULT_SETTINGS, (stored) => {
      if (chrome.runtime.lastError) {
        return;
      }
      settings = {
        enabled: typeof stored.enabled === "boolean" ? stored.enabled : true,
        matchVariants: typeof stored.matchVariants === "boolean" ? stored.matchVariants : true,
        blockedBrands: Array.isArray(stored.blockedBrands) ? stored.blockedBrands : []
      };
      scheduleFilter();
    });
  }

  // React to changes made in the popup (or synced from another device)
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "sync") {
      return;
    }
    if (changes.enabled) {
      settings.enabled = Boolean(changes.enabled.newValue);
    }
    if (changes.matchVariants) {
      settings.matchVariants = Boolean(changes.matchVariants.newValue);
    }
    if (changes.blockedBrands) {
      settings.blockedBrands = Array.isArray(changes.blockedBrands.newValue)
        ? changes.blockedBrands.newValue
        : [];
    }
    scheduleFilter();
  });

  // Answer popup requests for live hidden count on this tab
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message && message.type === "GET_STATS") {
      applyFilter();
      sendResponse({ hiddenCount });
    }
  });

  // Observe infinite scroll, pagination, and SPA route transitions
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.addedNodes.length > 0) {
        scheduleFilter();
        return;
      }
    }
  });

  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
  }

  loadSettings();
})();
