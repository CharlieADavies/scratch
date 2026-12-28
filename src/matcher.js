/* Pure brand normalization, extraction, and matching helpers.
 * Loaded as a content script before content.js and imported in Node tests.
 */
(function (root) {
  "use strict";

  const DEFAULT_SETTINGS = Object.freeze({
    enabled: true,
    matchVariants: true,
    blockedBrands: []
  });

  // Localized labels Vinted uses inside overlay-link title/aria-label metadata
  const BRAND_LABEL_PATTERN =
    /(?:^|,\s*)(?:brand|marque|marke|marca|merk|marka|značka|znacka|märke|mærke|merkki|márka|marcă|prekės ženklas|μάρκα|brend)\s*:\s*([^,]+)/i;

  const VARIANT_SEPARATORS = new Set([" ", "-", "/", ".", "'", "’", "&", "+", "(", ":"]);

  /**
   * Normalize a brand string for reliable comparison, ignoring case, accents, and the
   * different ways to write "&" and apostrophes: "Marks and Spencer" = "Marks & Spencer",
   * "Pull&Bear" = "Pull & Bear". Vinted lists Marks & Spencer under its initials too.
   */
  function normalizeBrand(value) {
    if (typeof value !== "string") {
      return "";
    }
    return value
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[‘’]/g, "'")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/ ?& ?|(?:^| )and /g, "&")
      .replace(/^m&s(?= |$)/, "marks&spencer");
  }

  /**
   * Parse user input (single brand or comma/newline separated list) into clean brand names.
   */
  function parseBrandInput(input) {
    if (typeof input !== "string") {
      return [];
    }
    const seen = new Set();
    const result = [];
    for (const raw of input.split(/[\n,]+/)) {
      const cleaned = raw.replace(/\s+/g, " ").trim();
      const norm = normalizeBrand(cleaned);
      if (norm && !seen.has(norm)) {
        seen.add(norm);
        result.push(cleaned);
      }
    }
    return result;
  }

  /**
   * Merge new brands into an existing list without case/diacritic duplicates.
   */
  function mergeBrands(existingBrands, additions) {
    const seen = new Set();
    const merged = [];
    for (const item of [...(existingBrands || []), ...(additions || [])]) {
      const cleaned = typeof item === "string" ? item.replace(/\s+/g, " ").trim() : "";
      const norm = normalizeBrand(cleaned);
      if (norm && !seen.has(norm)) {
        seen.add(norm);
        merged.push(cleaned);
      }
    }
    return merged;
  }

  /**
   * Remove a brand from the list (case- and accent-insensitive).
   */
  function removeBrand(existingBrands, target) {
    const targetNorm = normalizeBrand(target);
    if (!targetNorm) {
      return [...(existingBrands || [])];
    }
    return (existingBrands || []).filter((b) => normalizeBrand(b) !== targetNorm);
  }

  /**
   * Extract a brand name from Vinted's overlay-link title / aria-label string.
   * Example: "Blue jacket, brand: Shein, condition: Very good, size: M, €8.00"
   */
  function extractBrandFromOverlayText(text) {
    if (typeof text !== "string" || !text) {
      return "";
    }
    const match = text.match(BRAND_LABEL_PATTERN);
    return match ? match[1].trim() : "";
  }

  /**
   * Work out a card's brand from its first description line and its overlay-link text.
   * Vinted shows the brand on that line, but falls back to the listing title when the
   * item has no brand, so the line alone can't be trusted. The overlay text tells them
   * apart in any language: "<listing title>, <brand label>: <brand>, <condition>, ...".
   */
  function resolveBrand(descriptionTitle, overlayText) {
    const clean = (text) => (text || "").replace(/\s+/g, " ").replace(/^[\s,]+/, "").trim();
    const title = clean(descriptionTitle);
    const overlay = clean(overlayText);
    if (!title) {
      return extractBrandFromOverlayText(overlay);
    }
    const isListingTitle = overlay.startsWith(title) && !overlay.includes(`: ${title}`);
    return isListingTitle ? "" : title;
  }

  /**
   * Check whether an extracted brand matches any entry in blockedBrands.
   * When matchVariants is true, "Shein" also matches "SHEIN EZwear", "SHEIN-Mod", etc.,
   * while avoiding false positives like "COS" matching "Lacoste".
   */
  function isBrandBlocked(extractedBrand, blockedBrands, options) {
    const normBrand = normalizeBrand(extractedBrand);
    if (!normBrand || !Array.isArray(blockedBrands) || blockedBrands.length === 0) {
      return false;
    }

    const matchVariants = options && typeof options.matchVariants === "boolean"
      ? options.matchVariants
      : true;

    for (const blocked of blockedBrands) {
      const normBlocked = normalizeBrand(blocked);
      if (!normBlocked) {
        continue;
      }
      if (normBrand === normBlocked) {
        return true;
      }
      if (matchVariants && normBrand.startsWith(normBlocked)) {
        const nextChar = normBrand.charAt(normBlocked.length);
        if (VARIANT_SEPARATORS.has(nextChar)) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Tally brand names (one per item, "" for no brand) into [{ name, count }], most common
   * first. Spellings that normalize the same are one brand, shown as first seen.
   */
  function countBrands(names) {
    const byNorm = new Map();
    for (const name of names) {
      const norm = normalizeBrand(name);
      if (!norm) {
        continue;
      }
      const entry = byNorm.get(norm);
      if (entry) {
        entry.count += 1;
      } else {
        byNorm.set(norm, { name, count: 1 });
      }
    }
    return [...byNorm.values()].sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name)
    );
  }

  const api = {
    DEFAULT_SETTINGS,
    normalizeBrand,
    parseBrandInput,
    mergeBrands,
    removeBrand,
    extractBrandFromOverlayText,
    resolveBrand,
    isBrandBlocked,
    countBrands
  };

  root.VintedBrandFilter = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
