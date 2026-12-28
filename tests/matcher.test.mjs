import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const matcher = require("../src/matcher.js");

test("normalizeBrand handles case, whitespace, and diacritics", () => {
  assert.equal(matcher.normalizeBrand("  SHEIN  "), "shein");
  assert.equal(matcher.normalizeBrand("Céline"), "celine");
  assert.equal(matcher.normalizeBrand("H&M   Divided"), "h&m divided");
  assert.equal(matcher.normalizeBrand(""), "");
  assert.equal(matcher.normalizeBrand(null), "");
});

test("brands match however the ampersand or apostrophe is written", () => {
  const same = [
    ["Marks & Spencer", "Marks and Spencer", "marks&spencer", "MARKS  &  SPENCER", "M&S", "m & s"],
    ["Pull & Bear", "Pull&Bear", "pull and bear"],
    ["H&M", "H & M", "h and m"],
    ["& Other Stories", "And Other Stories", "&other stories"],
    ["Levi's", "Levi’s"]
  ];
  for (const [onVinted, ...typed] of same) {
    for (const spelling of typed) {
      assert.equal(matcher.isBrandBlocked(onVinted, [spelling]), true, `${spelling} hides ${onVinted}`);
      assert.deepEqual(matcher.mergeBrands([onVinted], [spelling]), [onVinted]);
      assert.deepEqual(matcher.removeBrand([spelling], onVinted), []);
    }
  }
  assert.equal(matcher.isBrandBlocked("H&M Divided", ["h and m"]), true);
  assert.equal(matcher.isBrandBlocked("M&S Collection", ["M&S"]), true);
  assert.equal(matcher.isBrandBlocked("M&S Collection", ["Marks and Spencer"]), true);

  // "and" inside a word is not an ampersand, and different brands stay different
  assert.equal(matcher.normalizeBrand("Anderson Brand"), "anderson brand");
  assert.equal(matcher.normalizeBrand("Zand Amsterdam"), "zand amsterdam");
  assert.equal(matcher.isBrandBlocked("Marks & Spencer", ["H&M", "Pull & Bear"]), false);
});

test("parseBrandInput splits commas/newlines and deduplicates", () => {
  assert.deepEqual(
    matcher.parseBrandInput("Shein, Primark\nshein,  Boohoo , , H&M "),
    ["Shein", "Primark", "Boohoo", "H&M"]
  );
});

test("mergeBrands and removeBrand preserve display casing and dedupe", () => {
  const merged = matcher.mergeBrands(["Shein", "Primark"], ["SHEIN", "Temu", "céline"]);
  assert.deepEqual(merged, ["Shein", "Primark", "Temu", "céline"]);

  const afterRemove = matcher.removeBrand(merged, "Celine");
  assert.deepEqual(afterRemove, ["Shein", "Primark", "Temu"]);
});

test("extractBrandFromOverlayText parses localized Vinted overlay titles", () => {
  assert.equal(
    matcher.extractBrandFromOverlayText("Blue sweater, brand: Shein, condition: Very good, size: M, €5.00"),
    "Shein"
  );
  assert.equal(
    matcher.extractBrandFromOverlayText("Robe noire, marque: SHEIN EZwear, état: Très bon état, taille: S"),
    "SHEIN EZwear"
  );
  assert.equal(
    matcher.extractBrandFromOverlayText("Jacke, Marke: Primark, Zustand: Neu, Größe: L"),
    "Primark"
  );
  assert.equal(
    matcher.extractBrandFromOverlayText("Camiseta, marca: Zara, estado: Nuevo"),
    "Zara"
  );
  assert.equal(
    matcher.extractBrandFromOverlayText("Trui, merk: H&M, staat: Goed"),
    "H&M"
  );
  assert.equal(
    matcher.extractBrandFromOverlayText("Sukienka, marka: Reserved, stan: Bardzo dobry"),
    "Reserved"
  );
  assert.equal(
    matcher.extractBrandFromOverlayText("Tričko, značka: Sinsay, stav: Nové"),
    "Sinsay"
  );
  assert.equal(matcher.extractBrandFromOverlayText("No brand field here"), "");
});

test("resolveBrand tells a brand from a listing title on brandless items", () => {
  // Overlay text as rendered on live Vinted pages (it starts with two empty label spans)
  const branded = ",,Mini Kleid, brand: Reserved, condition: New without tags, size: M, 6.00 €, 7.00 €";
  assert.equal(matcher.resolveBrand("Reserved", branded), "Reserved");
  assert.equal(matcher.resolveBrand("Shein", ",,Shein, Brand: Shein, Condition: Very good"), "Shein");
  assert.equal(matcher.resolveBrand("Mayoral", ",,Šaty, neznámy štítok: Mayoral, stav: Nové"), "Mayoral");

  // No brand: Vinted puts the listing title on the brand line instead
  const brandless = ",,Cos I never wear it, condition: Very good, size: S, 3.00 €, 3.85 €";
  assert.equal(matcher.resolveBrand("Cos I never wear it", brandless), "");
  assert.equal(matcher.isBrandBlocked(matcher.resolveBrand("Cos I never wear it", brandless), ["COS"]), false);

  // Either source missing: use the other
  assert.equal(matcher.resolveBrand("", branded), "Reserved");
  assert.equal(matcher.resolveBrand("Reserved", ""), "Reserved");
  assert.equal(matcher.resolveBrand("", ""), "");
});

test("countBrands tallies spellings together, most common first, skipping brandless items", () => {
  assert.deepEqual(
    matcher.countBrands(["Zara", "Shein", "", "SHEIN", "Céline", "shein", "Asos", "Celine"]),
    [
      { name: "Shein", count: 3 },
      { name: "Céline", count: 2 },
      { name: "Asos", count: 1 },
      { name: "Zara", count: 1 }
    ]
  );
  assert.deepEqual(matcher.countBrands([]), []);
});

test("isBrandBlocked matches exact brands and sub-line variants safely", () => {
  const blocked = ["Shein", "COS", "H&M", "Céline"];

  // Exact matches (case & accent insensitive)
  assert.equal(matcher.isBrandBlocked("SHEIN", blocked), true);
  assert.equal(matcher.isBrandBlocked("celine", blocked), true);
  assert.equal(matcher.isBrandBlocked("h&m", blocked), true);

  // Sub-line / variant matches when matchVariants is true (default)
  assert.equal(matcher.isBrandBlocked("SHEIN EZwear", blocked), true);
  assert.equal(matcher.isBrandBlocked("SHEIN-Mod", blocked), true);
  assert.equal(matcher.isBrandBlocked("SHEIN (Petite)", blocked), true);
  assert.equal(matcher.isBrandBlocked("H&M Divided", blocked), true);
  assert.equal(matcher.isBrandBlocked("COS Studio", blocked), true);

  // Non-matches: must not trigger substring false positives
  assert.equal(matcher.isBrandBlocked("Lacoste", blocked), false);
  assert.equal(matcher.isBrandBlocked("Cosmopolitan", blocked), false);
  assert.equal(matcher.isBrandBlocked("Zara", blocked), false);
  assert.equal(matcher.isBrandBlocked("", blocked), false);

  // Exact-only mode when matchVariants is false
  assert.equal(matcher.isBrandBlocked("SHEIN EZwear", blocked, { matchVariants: false }), false);
  assert.equal(matcher.isBrandBlocked("SHEIN", blocked, { matchVariants: false }), true);
});

test("manifest.json is valid MV3 and all referenced files exist", () => {
  const rootDir = path.resolve(import.meta.dirname, "..");
  const manifestPath = path.join(rootDir, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.name);
  assert.ok(manifest.action?.default_popup);
  assert.ok(fs.existsSync(path.join(rootDir, manifest.action.default_popup)));

  for (const iconPath of Object.values(manifest.icons)) {
    assert.ok(fs.existsSync(path.join(rootDir, iconPath)), `Missing icon: ${iconPath}`);
  }

  for (const cs of manifest.content_scripts) {
    for (const file of [...(cs.js || []), ...(cs.css || [])]) {
      assert.ok(fs.existsSync(path.join(rootDir, file)), `Missing content script file: ${file}`);
    }
  }
});
