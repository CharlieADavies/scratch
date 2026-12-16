# Woodagram

A zero-server, browser-only **2D-to-3D woodworking & craft designer** combining a friendly draw.io-style orthographic 2D editor with live **Babylon.js 3D cartoon rendering**.

## Highlights

- **Draw in Any 2D Plane (`Front`, `Right Side`, `Top Plan`)**: Sketch rectangular boards, sloped wedges, mitred tapers, round dowels/discs, or custom polygons with drafting rulers, smart draw.io alignment guides, and a clear `Workbench Floor (0)` reference line.
- **Exact Numeric 3D Dimensions**: Configure complete `Width × Height × Depth` and `X / Y / Z` coordinates in `mm`, `cm`, or `in` from the Right Inspector—or click any dimension badge directly on the 2D drawing to type an exact measurement.
- **Live Babylon.js 3D Cartoon Preview**: Docked in the bottom-right corner (and expandable to full workspace in one click) with dark ink cartoon edge outlines, interactive orbit/zoom/click-to-select, and 6 procedural finishes:
  - **Wood shades**: *Light Birch*, *Warm Oak*, *Rich Walnut*
  - **Streaky monochrome craft finishes**: *Streaky White*, *Streaky Grey*, *Streaky Black*
- **Solid Lump → Broken into Parts Workflow**:
  - **Duplicate View** tabs at the bottom (with optional **Ghost Prev** dashed reference overlay) let you sketch an overall solid massing lump first, duplicate the view, and break the copy into real boards.
  - **Saw / Split Tool** (straight or angled cuts with optional saw kerf), **Split in Half**, **Slice into N Equal Boards**, and **Hollow Lump into Box Panels**.
  - **Copy / Paste / Duplicate**, **Flip ↔ / Flip ↕**, **Mirror Copy**, **Rotate 90°**, and **60-step Undo / Redo**.
- **Save & Export (100% Client-Side)**:
  - Editable project files (`.woodagram.json`) + automatic `localStorage` autosave
  - **2D Outputs**: Full 3-View Craft Blueprint Sheet (`.svg` & `.png`), Current 2D View (`.svg` & `.png`), and Woodworking Cut List (`.csv`)
  - **3D Outputs**: Textured binary glTF 2.0 (`.glb`), 3D-printable millimeter mesh (`.stl`), Wavefront (`.obj`), and 3D Cartoon Snapshot (`.png`)

## Development

```bash
cd woodagram
npm install
npm run dev      # Start local dev server
npm test         # Run Vitest geometry, IO, canvas, and 3D test suites
npm run build    # Produce static browser-only bundle in dist/
```
