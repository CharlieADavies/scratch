import { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Lock,
  Plus,
  Sparkles,
  Unlock,
} from 'lucide-react';
import {
  TEXTURE_PRESETS,
  type EditorTool,
} from '../types/project';
import { STARTER_TEMPLATES, formatLength } from '../engine';
import type { ProjectStore } from '../state/useProjectStore';

export interface LeftPaletteProps {
  store: ProjectStore;
}

type InsertableShapeKind =
  | 'box'
  | 'wedge'
  | 'trapezoid'
  | 'cylinder'
  | 'polygon';

interface StencilItem {
  tool: EditorTool;
  label: string;
  hint: string;
  insertKind?: InsertableShapeKind;
}

const STENCIL_ITEMS: StencilItem[] = [
  {
    tool: 'draw-box',
    label: 'Board / Block',
    hint: 'Plank, post, or solid lump',
    insertKind: 'box',
  },
  {
    tool: 'draw-wedge',
    label: 'Sloped Wedge',
    hint: 'Angled roof or ramp slope',
    insertKind: 'wedge',
  },
  {
    tool: 'draw-trapezoid',
    label: 'Mitred Taper',
    hint: 'Tapered leg or mitred board',
    insertKind: 'trapezoid',
  },
  {
    tool: 'draw-cylinder',
    label: 'Round Dowel / Disc',
    hint: 'Peg, perch, rod, or wheel',
    insertKind: 'cylinder',
  },
  {
    tool: 'draw-polygon',
    label: 'Custom Polygon',
    hint: 'Click corners freely',
    insertKind: 'polygon',
  },
  {
    tool: 'split-saw',
    label: 'Saw / Split Tool',
    hint: 'Slice any block into parts',
  },
];

function StencilSvg({ tool }: { tool: EditorTool }) {
  switch (tool) {
    case 'draw-box':
      return (
        <svg width="34" height="24" viewBox="0 0 34 24" aria-hidden="true">
          <rect
            x="3"
            y="4"
            width="28"
            height="16"
            rx="1.5"
            fill="#EAD3AC"
            stroke="#6B4420"
            strokeWidth="1.6"
          />
          <line x1="7" y1="9" x2="27" y2="9" stroke="#C9935B" strokeWidth="1" />
          <line x1="6" y1="14" x2="24" y2="14" stroke="#C9935B" strokeWidth="1" />
        </svg>
      );
    case 'draw-wedge':
      return (
        <svg width="34" height="24" viewBox="0 0 34 24" aria-hidden="true">
          <polygon
            points="4,20 30,20 4,5"
            fill="#EAD3AC"
            stroke="#6B4420"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'draw-trapezoid':
      return (
        <svg width="34" height="24" viewBox="0 0 34 24" aria-hidden="true">
          <polygon
            points="3,20 31,20 25,5 9,5"
            fill="#EAD3AC"
            stroke="#6B4420"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'draw-cylinder':
      return (
        <svg width="34" height="24" viewBox="0 0 34 24" aria-hidden="true">
          <circle
            cx="17"
            cy="12"
            r="8.5"
            fill="#EAD3AC"
            stroke="#6B4420"
            strokeWidth="1.6"
          />
          <circle
            cx="17"
            cy="12"
            r="4"
            fill="none"
            stroke="#C9935B"
            strokeWidth="1"
          />
        </svg>
      );
    case 'draw-polygon':
      return (
        <svg width="34" height="24" viewBox="0 0 34 24" aria-hidden="true">
          <polygon
            points="5,20 29,20 29,11 17,4 5,11"
            fill="#EAD3AC"
            stroke="#6B4420"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <circle cx="17" cy="4" r="2" fill="#C85A28" />
          <circle cx="29" cy="11" r="2" fill="#C85A28" />
          <circle cx="5" cy="11" r="2" fill="#C85A28" />
        </svg>
      );
    case 'split-saw':
    default:
      return (
        <svg width="34" height="24" viewBox="0 0 34 24" aria-hidden="true">
          <rect
            x="4"
            y="5"
            width="11"
            height="14"
            fill="#EAD3AC"
            stroke="#6B4420"
            strokeWidth="1.4"
          />
          <rect
            x="19"
            y="5"
            width="11"
            height="14"
            fill="#F3F1EC"
            stroke="#7A766E"
            strokeWidth="1.4"
          />
          <line
            x1="17"
            y1="2"
            x2="17"
            y2="22"
            stroke="#C85A28"
            strokeWidth="2"
            strokeDasharray="3 2"
          />
        </svg>
      );
  }
}

export function LeftPalette({ store }: LeftPaletteProps) {
  const {
    project,
    activeStage,
    activeTool,
    selectedIds,
    setActiveTool,
    setDefaultTexture,
    selectPart,
    togglePartVisibility,
    togglePartLock,
    quickInsertShape,
    loadTemplate,
  } = store;

  const [examplesExpanded, setExamplesExpanded] = useState(true);

  const activeDefaultTextureMeta =
    TEXTURE_PRESETS.find((t) => t.id === project.defaultTexture) ??
    TEXTURE_PRESETS[0];

  return (
    <aside className="left-palette" aria-label="Shapes, finishes, and pieces list">
      {/* Section 1: Draw or Place a Piece */}
      <section className="palette-section">
        <div className="palette-section-header">
          <h2 className="palette-section-title">Draw or Place a Piece</h2>
        </div>
        <p className="palette-micro-hint">
          Pick a tool to drag on the canvas, or click <strong>+ Add</strong> to drop one right in.
        </p>

        <div className="stencil-list">
          {STENCIL_ITEMS.map((item) => {
            const isActive = activeTool === item.tool;
            return (
              <div
                key={item.tool}
                className={`stencil-tile ${isActive ? 'is-active' : ''} ${
                  item.tool === 'split-saw' ? 'is-saw-tile' : ''
                }`}
              >
                <button
                  id={`palette-tool-${item.tool}`}
                  type="button"
                  className="stencil-main-btn"
                  onClick={() =>
                    setActiveTool(isActive ? 'select' : item.tool)
                  }
                  title={`${item.label}: ${item.hint}`}
                >
                  <span className="stencil-preview">
                    <StencilSvg tool={item.tool} />
                  </span>
                  <span className="stencil-text">
                    <span className="stencil-label">{item.label}</span>
                    <span className="stencil-hint">{item.hint}</span>
                  </span>
                </button>

                {item.insertKind && (
                  <button
                    id={`palette-quick-add-${item.insertKind}`}
                    type="button"
                    className="stencil-quick-add-btn"
                    onClick={() => quickInsertShape(item.insertKind!)}
                    title={`Drop a new ${item.label} directly onto the canvas`}
                  >
                    <Plus size={12} />
                    <span>Add</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 2: Default Finish */}
      <section className="palette-section">
        <div className="palette-section-header">
          <h2 className="palette-section-title">New Piece Finish</h2>
          <span className="palette-section-badge">
            {activeDefaultTextureMeta.label}
          </span>
        </div>
        <div
          className="default-finish-bar"
          role="radiogroup"
          aria-label="Default finish for new pieces"
        >
          {TEXTURE_PRESETS.map((preset) => {
            const selected = project.defaultTexture === preset.id;
            return (
              <button
                key={preset.id}
                id={`default-finish-${preset.id}`}
                type="button"
                role="radio"
                aria-checked={selected}
                className={`finish-chip swatch-${preset.id} ${
                  selected ? 'is-selected' : ''
                }`}
                onClick={() => setDefaultTexture(preset.id)}
                title={`${preset.label} — ${preset.description}`}
              >
                <span className="sr-only">{preset.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Section 3: Pieces in this View */}
      <section className="palette-section palette-parts-section">
        <div className="palette-section-header">
          <h2 className="palette-section-title">
            Pieces in View ({activeStage.parts.length})
          </h2>
        </div>

        {activeStage.parts.length === 0 ? (
          <div className="parts-empty-note">
            No pieces in this view yet. Click <strong>+ Add</strong> above or drag on the paper!
          </div>
        ) : (
          <ul className="parts-list" role="listbox" aria-label="Pieces in current view">
            {activeStage.parts.map((part) => {
              const isSelected = selectedIds.includes(part.id);
              const isVisible = part.visible !== false;
              const isLocked = Boolean(part.locked);
              return (
                <li
                  key={part.id}
                  className={`part-list-row ${isSelected ? 'is-selected' : ''} ${
                    !isVisible ? 'is-hidden-part' : ''
                  }`}
                >
                  <button
                    id={`part-row-select-${part.id}`}
                    type="button"
                    className="part-row-main"
                    onClick={(e) => selectPart(part.id, e.shiftKey)}
                    title={`${part.name} (Shift+Click to select multiple)`}
                  >
                    <span
                      className={`part-row-swatch swatch-${part.texture}`}
                      aria-hidden="true"
                    />
                    <span className="part-row-info">
                      <span className="part-row-name">{part.name}</span>
                      <span className="part-row-dims">
                        {formatLength(part.width, project.unit, false)}×
                        {formatLength(part.height, project.unit, false)}×
                        {formatLength(part.depth, project.unit, true)}
                      </span>
                    </span>
                  </button>

                  <div className="part-row-actions">
                    <button
                      id={`part-row-vis-${part.id}`}
                      type="button"
                      className={`part-icon-btn ${!isVisible ? 'is-toggled' : ''}`}
                      onClick={() => togglePartVisibility(part.id)}
                      title={isVisible ? `Hide ${part.name}` : `Show ${part.name}`}
                      aria-label={isVisible ? `Hide ${part.name}` : `Show ${part.name}`}
                    >
                      {isVisible ? <Eye size={13} /> : <EyeOff size={13} />}
                    </button>
                    <button
                      id={`part-row-lock-${part.id}`}
                      type="button"
                      className={`part-icon-btn ${isLocked ? 'is-toggled' : ''}`}
                      onClick={() => togglePartLock(part.id)}
                      title={isLocked ? `Unlock ${part.name}` : `Lock ${part.name} in place`}
                      aria-label={isLocked ? `Unlock ${part.name}` : `Lock ${part.name}`}
                    >
                      {isLocked ? <Lock size={13} /> : <Unlock size={13} />}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Section 4: Starter Examples */}
      <section className="palette-section palette-examples-section">
        <button
          id="palette-toggle-examples"
          type="button"
          className="palette-collapse-btn"
          onClick={() => setExamplesExpanded((v) => !v)}
          aria-expanded={examplesExpanded}
        >
          <span className="palette-collapse-title">
            <Sparkles size={13} />
            <span>Starter Examples</span>
          </span>
          {examplesExpanded ? (
            <ChevronDown size={14} />
          ) : (
            <ChevronRight size={14} />
          )}
        </button>

        {examplesExpanded && (
          <div className="palette-examples-list">
            {STARTER_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                id={`palette-example-${tpl.id}`}
                type="button"
                className="palette-example-btn"
                onClick={() => loadTemplate(tpl.id)}
                title={tpl.subtitle}
              >
                <span className="palette-example-name">{tpl.name}</span>
                <span className="palette-example-badge">{tpl.badge}</span>
              </button>
            ))}
          </div>
        )}
      </section>
    </aside>
  );
}

export default LeftPalette;
