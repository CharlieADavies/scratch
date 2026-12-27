# Vinted Brand Filter

A lightweight Chrome extension (Manifest V3, zero build step) that hides unwanted brands from Vinted search results, catalog pages, and recommendation feeds.

## Features

- **Instant brand hiding**: Add single brands or comma-separated lists (e.g. `Shein, Primark, Boohoo`) in the popup; matching items disappear immediately without reloading.
- **Smart sub-line matching**: Optionally match brand sub-lines (e.g. blocking `Shein` also hides `SHEIN EZwear`, `SHEIN Mod`, etc.) without false positives (`COS` won't hide `Lacoste`).
- **One-click pause & quick presets**: Temporarily toggle filtering on/off or add common fast-fashion brands with one click.
- **Live hidden counter**: See how many items are currently hidden on the active Vinted tab.
- **Infinite scroll & SPA safe**: Hides cards via CSS rather than removing React DOM nodes, and watches dynamically loaded listings via `MutationObserver`.
- **Works across Vinted regions**: Supports `.com`, `.co.uk`, `.fr`, `.de`, `.es`, `.it`, `.nl`, `.pl`, `.be`, `.pt`, `.at`, `.cz`, `.dk`, `.fi`, `.gr`, `.hr`, `.hu`, `.ie`, `.lt`, `.lu`, `.ro`, `.se`, and `.sk`, with `chrome.storage.sync` across tabs/devices.

## Install in Chrome

1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this folder.
4. Visit any Vinted site and click the **Vinted Brand Filter** icon in the toolbar to manage your hidden brands.

## Development & Tests

No build step is required. Run the unit tests with Node.js (v18+):

```bash
node --test tests/matcher.test.mjs
```
