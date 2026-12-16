import React, { useEffect, useRef, useState } from 'react';
import { MousePointer2 } from 'lucide-react';
import type { EditorTool } from '../types/project';
import type { ProjectStore } from '../state/useProjectStore';

export interface ToolDockProps {
  store: ProjectStore;
}

type ExtraShapeTool =
  | 'draw-wedge'
  | 'draw-trapezoid'
  | 'draw-cylinder'
  | 'draw-polygon';

interface ShapeOption {
  tool: ExtraShapeTool;
  label: string;
  hint: string;
  renderIcon: () => React.ReactNode;
}

const SHAPE_OPTIONS: ShapeOption[] = [
  {
    tool: 'draw-wedge',
    label: 'Wedge',
    hint: 'Sloped triangle',
    renderIcon: () => (
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path
          d="M3 14.5V4L15 14.5H3Z"
          stroke="currentColor"
          strokeWidth="1.65"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    tool: 'draw-trapezoid',
    label: 'Taper',
    hint: 'Angled board',
    renderIcon: () => (
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path
          d="M5.4 4.5H12.6L15.4 13.5H2.6L5.4 4.5Z"
          stroke="currentColor"
          strokeWidth="1.65"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    tool: 'draw-cylinder',
    label: 'Round',
    hint: 'Dowel or disc',
    renderIcon: () => (
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <circle
          cx="9"
          cy="9"
          r="5.8"
          stroke="currentColor"
          strokeWidth="1.65"
        />
      </svg>
    ),
  },
  {
    tool: 'draw-polygon',
    label: 'Polygon',
    hint: 'Click corners',
    renderIcon: () => (
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path
          d="M3.5 14.2V7.8L9 3.5L14.5 7.8V14.2H3.5Z"
          stroke="currentColor"
          strokeWidth="1.65"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
];

function DefaultShapesIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path
        d="M2.4 14.4L6.8 5.2L11.2 14.4H2.4Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <circle
        cx="12.6"
        cy="7.2"
        r="3.4"
        stroke="currentColor"
        strokeWidth="1.6"
      />
    </svg>
  );
}

export function ToolDock({ store }: ToolDockProps) {
  const { activeTool, setActiveTool } = store;
  const [shapeMenuOpen, setShapeMenuOpen] = useState(false);
  const dockRef = useRef<HTMLElement | null>(null);

  const activeExtraShape = SHAPE_OPTIONS.find((opt) => opt.tool === activeTool);

  useEffect(() => {
    if (!shapeMenuOpen) return;
    const handlePointerDown = (evt: MouseEvent) => {
      if (dockRef.current && !dockRef.current.contains(evt.target as Node)) {
        setShapeMenuOpen(false);
      }
    };
    const handleKeyDown = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') setShapeMenuOpen(false);
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [shapeMenuOpen]);

  const pickTool = (tool: EditorTool) => {
    setActiveTool(tool);
    setShapeMenuOpen(false);
  };

  return (
    <aside
      ref={dockRef}
      id="tool-dock"
      className="tool-dock"
      role="toolbar"
      aria-orientation="vertical"
      aria-label="Drawing and cutting tools"
    >
      {/* Select */}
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

      {/* Board */}
      <button
        id="dock-tool-board"
        type="button"
        className={`dock-tool-btn ${activeTool === 'draw-box' ? 'is-active' : ''}`}
        onClick={() => pickTool('draw-box')}
        title="Draw rectangular board or block (R)"
      >
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
          <rect
            x="2.5"
            y="4.5"
            width="13"
            height="9"
            rx="1.6"
            stroke="currentColor"
            strokeWidth="1.65"
          />
        </svg>
        <span className="dock-tool-label">Board</span>
      </button>

      {/* Shape (Flyout trigger) */}
      <div className="dock-flyout-anchor">
        <button
          id="dock-tool-shape"
          type="button"
          className={`dock-tool-btn ${
            activeExtraShape ? 'is-active' : ''
          } ${shapeMenuOpen ? 'is-menu-open' : ''}`}
          onClick={() => setShapeMenuOpen((v) => !v)}
          aria-expanded={shapeMenuOpen}
          aria-haspopup="menu"
          title="Draw Wedge, Taper, Round or Polygon shape"
        >
          {activeExtraShape ? activeExtraShape.renderIcon() : <DefaultShapesIcon />}
          <span className="dock-tool-label">
            {activeExtraShape ? activeExtraShape.label : 'Shape'}
          </span>
          <span className="dock-flyout-caret" aria-hidden="true" />
        </button>

        {shapeMenuOpen && (
          <div className="dock-shape-flyout" role="menu" aria-label="Shape tools">
            {SHAPE_OPTIONS.map((opt) => {
              const isSelected = activeTool === opt.tool;
              return (
                <button
                  key={opt.tool}
                  id={`dock-shape-${opt.tool}`}
                  type="button"
                  role="menuitem"
                  className={`dock-flyout-item ${isSelected ? 'is-active' : ''}`}
                  onClick={() => pickTool(opt.tool)}
                >
                  <span className="dock-flyout-icon">{opt.renderIcon()}</span>
                  <span className="dock-flyout-text">
                    <span className="dock-flyout-name">{opt.label}</span>
                    <span className="dock-flyout-hint">{opt.hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Micro-divider: CUT */}
      <div className="dock-cut-divider" aria-hidden="true">
        <span className="dock-cut-line" />
        <span className="dock-cut-caption">CUT</span>
        <span className="dock-cut-line" />
      </div>

      {/* Saw */}
      <button
        id="dock-tool-saw"
        type="button"
        className={`dock-tool-btn is-cut-tool ${
          activeTool === 'split-saw' ? 'is-active' : ''
        }`}
        onClick={() => pickTool('split-saw')}
        title="Saw — drag a line across a piece to slice it (K)"
      >
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
          <path
            d="M2.6 5.2H11.2L5.6 13H2.6V5.2Z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path
            d="M12.6 5.2H15.4V13H7.4L12.6 5.2Z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <line
            x1="13.5"
            y1="2.2"
            x2="4.5"
            y2="15.8"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeDasharray="2.2 1.8"
            strokeLinecap="round"
          />
        </svg>
        <span className="dock-tool-label">Saw</span>
      </button>

      {/* Notch */}
      <button
        id="dock-tool-notch"
        type="button"
        className={`dock-tool-btn is-cut-tool ${
          activeTool === 'cut-rect' ? 'is-active' : ''
        }`}
        onClick={() => pickTool('cut-rect')}
        title="Notch — drag a box to carve a notch or window (C)"
      >
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
          <path
            d="M2.5 4.5H9.5V9.5H15.5V14.2H2.5V4.5Z"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <rect
            x="9.5"
            y="3.5"
            width="6"
            height="6"
            rx="0.8"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeDasharray="1.8 1.6"
          />
        </svg>
        <span className="dock-tool-label">Notch</span>
      </button>

      {/* Drill */}
      <button
        id="dock-tool-drill"
        type="button"
        className={`dock-tool-btn is-cut-tool ${
          activeTool === 'cut-hole' ? 'is-active' : ''
        }`}
        onClick={() => pickTool('cut-hole')}
        title="Drill — drag to punch a round hole (H)"
      >
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
          <circle
            cx="9"
            cy="9"
            r="5.4"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeDasharray="2.5 1.8"
          />
          <line x1="9" y1="5.8" x2="9" y2="12.2" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
          <line x1="5.8" y1="9" x2="12.2" y2="9" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
        </svg>
        <span className="dock-tool-label">Drill</span>
      </button>
    </aside>
  );
}

export default ToolDock;
