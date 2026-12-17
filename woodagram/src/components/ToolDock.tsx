import React, { useEffect, useRef, useState } from 'react';
import { MousePointer2, Ruler } from 'lucide-react';
import type { EditorTool } from '../types/project';
import { formatLength, parseLengthInput } from '../engine';
import type { ProjectStore } from '../state/useProjectStore';

export interface ToolDockProps {
  store: ProjectStore;
}

interface FlyoutToolOption {
  tool: EditorTool;
  label: string;
  hint: string;
  shortcut?: string;
  renderIcon: () => React.ReactNode;
}

const SHAPE_OPTIONS: FlyoutToolOption[] = [
  {
    tool: 'draw-wedge',
    label: 'Wedge',
    hint: 'Sloped ramp or bracket',
    renderIcon: () => (
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path d="M3 14.5V4L15 14.5H3Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    tool: 'draw-gable',
    label: 'Gable',
    hint: 'Pitched roof or wall',
    renderIcon: () => (
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path d="M3 14.5V8L9 3.2L15 8V14.5H3Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    tool: 'draw-trapezoid',
    label: 'Taper',
    hint: 'Angled or mitred board',
    renderIcon: () => (
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path d="M5.4 4.5H12.6L15.4 13.5H2.6L5.4 4.5Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    tool: 'draw-arch',
    label: 'Arch',
    hint: 'Rounded dome top',
    renderIcon: () => (
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path d="M3.5 14.5V8.5C3.5 5.46 5.96 3 9 3C12.04 3 14.5 5.46 14.5 8.5V14.5H3.5Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    tool: 'draw-cylinder',
    label: 'Round',
    hint: 'Dowel, peg or disc',
    renderIcon: () => (
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <circle cx="9" cy="9" r="5.8" stroke="currentColor" strokeWidth="1.6" />
      </svg>
    ),
  },
  {
    tool: 'draw-polygon',
    label: 'Polygon',
    hint: 'Click custom corners',
    renderIcon: () => (
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path d="M3 14L5 4.5L13.5 3.5L15 11L9.5 14.5L3 14Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        <circle cx="5" cy="4.5" r="1.3" fill="currentColor" />
        <circle cx="13.5" cy="3.5" r="1.3" fill="currentColor" />
      </svg>
    ),
  },
];

const SAW_OPTIONS: FlyoutToolOption[] = [
  {
    tool: 'split-saw',
    label: 'Saw Line',
    hint: 'Drag straight or angled cut',
    shortcut: 'K',
    renderIcon: () => (
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path d="M2.6 5.2H11.2L5.6 13H2.6V5.2Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M12.6 5.2H15.4V13H7.4L12.6 5.2Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        <line x1="13.2" y1="2.4" x2="4.8" y2="15.6" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2 1.6" />
      </svg>
    ),
  },
  {
    tool: 'split-planks',
    label: 'Plank Slicer',
    hint: 'Click block to split into N planks',
    renderIcon: () => (
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <rect x="2.5" y="3.5" width="13" height="11" rx="1.3" stroke="currentColor" strokeWidth="1.5" />
        <line x1="2.5" y1="7.2" x2="15.5" y2="7.2" stroke="currentColor" strokeWidth="1.3" strokeDasharray="2 1.5" />
        <line x1="2.5" y1="10.8" x2="15.5" y2="10.8" stroke="currentColor" strokeWidth="1.3" strokeDasharray="2 1.5" />
      </svg>
    ),
  },
];

const CARVE_OPTIONS: FlyoutToolOption[] = [
  {
    tool: 'cut-rect',
    label: 'Notch',
    hint: 'Rabbet, dado or window cutout',
    shortcut: 'C',
    renderIcon: () => (
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path d="M3 4H10V9H15V14H3V4Z" stroke="currentColor" strokeWidth="1.55" strokeLinejoin="round" />
        <rect x="10" y="4" width="5" height="5" stroke="currentColor" strokeWidth="1.25" strokeDasharray="1.8 1.5" />
      </svg>
    ),
  },
  {
    tool: 'cut-hole',
    label: 'Drill',
    hint: 'Circular through-hole',
    shortcut: 'H',
    renderIcon: () => (
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <circle cx="9" cy="9" r="5.3" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2.3 1.7" />
        <line x1="9" y1="6.4" x2="9" y2="11.6" stroke="currentColor" strokeWidth="1.3" />
        <line x1="6.4" y1="9" x2="11.6" y2="9" stroke="currentColor" strokeWidth="1.3" />
      </svg>
    ),
  },
  {
    tool: 'cut-slot',
    label: 'Slot',
    hint: 'Rounded carry-handle or router slot',
    renderIcon: () => (
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <rect x="2.5" y="6" width="13" height="6" rx="3" stroke="currentColor" strokeWidth="1.55" strokeDasharray="2.3 1.6" />
      </svg>
    ),
  },
  {
    tool: 'fillet-corner',
    label: 'Fillet',
    hint: 'Click sharp corner to round it',
    shortcut: 'F',
    renderIcon: () => (
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path d="M3.5 14.5V10.5C3.5 6.63 6.63 3.5 10.5 3.5H14.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        <path d="M3.5 7V3.5H7" stroke="currentColor" strokeWidth="1.15" strokeDasharray="1.6 1.6" />
      </svg>
    ),
  },
  {
    tool: 'bevel-corner',
    label: 'Bevel',
    hint: 'Click corner for 45° chamfer',
    renderIcon: () => (
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path d="M3.5 14.5V9.5L9.5 3.5H14.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
];

function DefaultShapesIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path d="M2.4 14.4L6.8 5.2L11.2 14.4H2.4Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <circle cx="12.6" cy="7.2" r="3.4" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

const DRILL_PRESETS_MM = [10, 20, 32, 50];
const RADIUS_PRESETS_MM = [6, 12, 20, 35];
const PLANK_PRESETS = [2, 3, 4, 5, 6];

export function ToolDock({ store }: ToolDockProps) {
  const {
    project,
    activeTool,
    drillDiameterMm,
    cornerRadiusMm,
    plankCount,
    setActiveTool,
    setDrillDiameterMm,
    setCornerRadiusMm,
    setPlankCount,
  } = store;

  const [openFlyout, setOpenFlyout] = useState<'shape' | 'saw' | 'carve' | null>(null);
  const [lastSawTool, setLastSawTool] = useState<EditorTool>('split-saw');
  const [lastCarveTool, setLastCarveTool] = useState<EditorTool>('cut-rect');
  const dockRef = useRef<HTMLElement | null>(null);

  const activeShape = SHAPE_OPTIONS.find((o) => o.tool === activeTool);
  const activeSaw = SAW_OPTIONS.find((o) => o.tool === activeTool);
  const activeCarve = CARVE_OPTIONS.find((o) => o.tool === activeTool);

  useEffect(() => {
    if (activeSaw) setLastSawTool(activeSaw.tool);
    if (activeCarve) setLastCarveTool(activeCarve.tool);
  }, [activeSaw, activeCarve]);

  useEffect(() => {
    if (!openFlyout) return;
    const handlePointerDown = (evt: MouseEvent) => {
      if (dockRef.current && !dockRef.current.contains(evt.target as Node)) {
        setOpenFlyout(null);
      }
    };
    const handleKeyDown = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') setOpenFlyout(null);
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openFlyout]);

  const pickTool = (tool: EditorTool) => {
    setActiveTool(tool);
    setOpenFlyout(null);
  };

  const shownSaw =
    activeSaw ?? SAW_OPTIONS.find((o) => o.tool === lastSawTool) ?? SAW_OPTIONS[0];
  const shownCarve =
    activeCarve ??
    CARVE_OPTIONS.find((o) => o.tool === lastCarveTool) ??
    CARVE_OPTIONS[0];

  return (
    <>
      <aside
        ref={dockRef}
        id="tool-dock"
        className="tool-dock"
        role="toolbar"
        aria-orientation="vertical"
        aria-label="Drawing, cutting, and measuring tools"
      >
        {/* 1. Select */}
        <button
          id="dock-tool-select"
          type="button"
          className={`dock-tool-btn ${activeTool === 'select' ? 'is-active' : ''}`}
          onClick={() => pickTool('select')}
          title="Select, move & resize (V)"
        >
          <MousePointer2 size={18} strokeWidth={1.85} />
          <span className="dock-tool-label">Select</span>
        </button>

        {/* 2. Board */}
        <button
          id="dock-tool-board"
          type="button"
          className={`dock-tool-btn ${activeTool === 'draw-box' ? 'is-active' : ''}`}
          onClick={() => pickTool('draw-box')}
          title="Draw rectangular board or block (R)"
        >
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
            <rect x="2.5" y="4.5" width="13" height="9" rx="1.6" stroke="currentColor" strokeWidth="1.65" />
          </svg>
          <span className="dock-tool-label">Board</span>
        </button>

        {/* 3. Shape Flyout */}
        <div className="dock-flyout-anchor">
          <button
            id="dock-tool-shape"
            type="button"
            className={`dock-tool-btn ${activeShape ? 'is-active' : ''} ${
              openFlyout === 'shape' ? 'is-menu-open' : ''
            }`}
            onClick={() =>
              setOpenFlyout((curr) => (curr === 'shape' ? null : 'shape'))
            }
            aria-expanded={openFlyout === 'shape'}
            aria-haspopup="menu"
            title="Draw Wedge, Gable, Taper, Arch, Round, or Polygon"
          >
            {activeShape ? activeShape.renderIcon() : <DefaultShapesIcon />}
            <span className="dock-tool-label">
              {activeShape ? activeShape.label : 'Shape'}
            </span>
            <span className="dock-flyout-caret" aria-hidden="true" />
          </button>

          {openFlyout === 'shape' && (
            <div className="dock-shape-flyout is-wide" role="menu" aria-label="Shape profiles">
              {SHAPE_OPTIONS.map((opt) => (
                <button
                  key={opt.tool}
                  id={`dock-shape-${opt.tool}`}
                  type="button"
                  role="menuitem"
                  className={`dock-flyout-item ${
                    activeTool === opt.tool ? 'is-active' : ''
                  }`}
                  onClick={() => pickTool(opt.tool)}
                >
                  <span className="dock-flyout-icon">{opt.renderIcon()}</span>
                  <span className="dock-flyout-text">
                    <span className="dock-flyout-name">{opt.label}</span>
                    <span className="dock-flyout-hint">{opt.hint}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* CUT Divider */}
        <div className="dock-cut-divider" aria-hidden="true">
          <span className="dock-cut-line" />
          <span className="dock-cut-caption">CUT</span>
          <span className="dock-cut-line" />
        </div>

        {/* 4. Saw / Plank Slicer Flyout */}
        <div className="dock-flyout-anchor">
          <button
            id="dock-tool-saw"
            type="button"
            className={`dock-tool-btn is-cut-tool ${activeSaw ? 'is-active' : ''} ${
              openFlyout === 'saw' ? 'is-menu-open' : ''
            }`}
            onClick={() => {
              if (!activeSaw) {
                setActiveTool(shownSaw.tool);
                setOpenFlyout('saw');
              } else {
                setOpenFlyout((curr) => (curr === 'saw' ? null : 'saw'));
              }
            }}
            aria-expanded={openFlyout === 'saw'}
            aria-haspopup="menu"
            title="Saw Line (K) or Plank Slicer — click to pick"
          >
            {shownSaw.renderIcon()}
            <span className="dock-tool-label">
              {shownSaw.tool === 'split-planks' ? 'Planks' : 'Saw'}
            </span>
            <span className="dock-flyout-caret" aria-hidden="true" />
          </button>

          {openFlyout === 'saw' && (
            <div className="dock-shape-flyout is-wide" role="menu" aria-label="Saw tools">
              {SAW_OPTIONS.map((opt) => (
                <button
                  key={opt.tool}
                  id={`dock-saw-${opt.tool}`}
                  type="button"
                  role="menuitem"
                  className={`dock-flyout-item ${
                    activeTool === opt.tool ? 'is-active' : ''
                  }`}
                  onClick={() => pickTool(opt.tool)}
                >
                  <span className="dock-flyout-icon">{opt.renderIcon()}</span>
                  <span className="dock-flyout-text">
                    <span className="dock-flyout-name">{opt.label}</span>
                    <span className="dock-flyout-hint">{opt.hint}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* 5. Carve / Subtract / Corner Flyout */}
        <div className="dock-flyout-anchor">
          <button
            id="dock-tool-carve"
            type="button"
            className={`dock-tool-btn is-cut-tool ${activeCarve ? 'is-active' : ''} ${
              openFlyout === 'carve' ? 'is-menu-open' : ''
            }`}
            onClick={() => {
              if (!activeCarve) {
                setActiveTool(shownCarve.tool);
                setOpenFlyout('carve');
              } else {
                setOpenFlyout((curr) => (curr === 'carve' ? null : 'carve'));
              }
            }}
            aria-expanded={openFlyout === 'carve'}
            aria-haspopup="menu"
            title="Notch (C), Drill Hole (H), Handle Slot, Corner Fillet (F), or Bevel"
          >
            {shownCarve.renderIcon()}
            <span className="dock-tool-label">{shownCarve.label}</span>
            <span className="dock-flyout-caret" aria-hidden="true" />
          </button>

          {openFlyout === 'carve' && (
            <div className="dock-shape-flyout is-wide" role="menu" aria-label="Carving and corner tools">
              {CARVE_OPTIONS.map((opt) => (
                <button
                  key={opt.tool}
                  id={`dock-carve-${opt.tool}`}
                  type="button"
                  role="menuitem"
                  className={`dock-flyout-item ${
                    activeTool === opt.tool ? 'is-active' : ''
                  }`}
                  onClick={() => pickTool(opt.tool)}
                >
                  <span className="dock-flyout-icon">{opt.renderIcon()}</span>
                  <span className="dock-flyout-text">
                    <span className="dock-flyout-name">
                      {opt.label}
                      {opt.shortcut ? ` (${opt.shortcut})` : ''}
                    </span>
                    <span className="dock-flyout-hint">{opt.hint}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Hairline Divider */}
        <div className="dock-cut-divider" aria-hidden="true">
          <span className="dock-cut-line" />
        </div>

        {/* 6. Tape Measure */}
        <button
          id="dock-tool-measure"
          type="button"
          className={`dock-tool-btn ${activeTool === 'measure' ? 'is-active' : ''}`}
          onClick={() => pickTool('measure')}
          title="Tape Measure — measure point-to-point distance, ΔW/ΔH & angle (M)"
        >
          <Ruler size={17} strokeWidth={1.85} />
          <span className="dock-tool-label">Tape</span>
        </button>
      </aside>

      {/* Quiet Contextual Parameter Micro-Pill (only when a parametric cut/corner tool is active) */}
      {(activeTool === 'cut-hole' || activeTool === 'cut-slot') && (
        <div className="dock-param-pill" aria-label="Drill or slot diameter presets">
          <span className="dpp-label">
            {activeTool === 'cut-slot' ? 'Slot Ø' : 'Drill Ø'}
          </span>
          {DRILL_PRESETS_MM.map((mm) => (
            <button
              key={mm}
              type="button"
              className={`dpp-chip ${
                Math.abs(drillDiameterMm - mm) < 0.2 ? 'is-active' : ''
              }`}
              onClick={() => setDrillDiameterMm(mm)}
            >
              {formatLength(mm, project.unit, false)}
            </button>
          ))}
          <input
            type="text"
            className="dpp-input"
            aria-label="Custom diameter"
            defaultValue={formatLength(drillDiameterMm, project.unit, false)}
            key={`${drillDiameterMm}-${project.unit}`}
            onBlur={(e) => {
              const v = parseLengthInput(e.currentTarget.value, project.unit);
              if (v !== null && v >= 2) setDrillDiameterMm(v);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />
          <span className="dpp-unit">{project.unit}</span>
        </div>
      )}

      {(activeTool === 'fillet-corner' || activeTool === 'bevel-corner') && (
        <div className="dock-param-pill" aria-label="Corner radius presets">
          <span className="dpp-label">
            {activeTool === 'bevel-corner' ? 'Bevel' : 'Radius'}
          </span>
          {RADIUS_PRESETS_MM.map((mm) => (
            <button
              key={mm}
              type="button"
              className={`dpp-chip ${
                Math.abs(cornerRadiusMm - mm) < 0.2 ? 'is-active' : ''
              }`}
              onClick={() => setCornerRadiusMm(mm)}
            >
              {formatLength(mm, project.unit, false)}
            </button>
          ))}
          <span className="dpp-hint">Shift+click = all corners</span>
        </div>
      )}

      {activeTool === 'split-planks' && (
        <div className="dock-param-pill" aria-label="Plank count presets">
          <span className="dpp-label">Split into</span>
          {PLANK_PRESETS.map((n) => (
            <button
              key={n}
              type="button"
              className={`dpp-chip ${plankCount === n ? 'is-active' : ''}`}
              onClick={() => setPlankCount(n)}
            >
              {n} planks
            </button>
          ))}
        </div>
      )}
    </>
  );
}

export default ToolDock;
