import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, Keyboard, Link2, Redo2, Undo2 } from 'lucide-react';
import type { DisplayUnit, PlaneId } from '../types/project';
import { STARTER_TEMPLATES, formatLength, parseLengthInput } from '../engine';
import type { ProjectStore } from '../state/useProjectStore';

export interface TopToolbarProps {
  store: ProjectStore;
  onOpenExport: () => void;
  onOpenShare: () => void;
  onOpenShortcuts: () => void;
}

const PLANE_TABS: Array<{
  id: PlaneId;
  label: string;
  axes: string;
  shortcut: string;
}> = [
  { id: 'front', label: 'Front', axes: 'W×H', shortcut: '1' },
  { id: 'side', label: 'Side', axes: 'D×H', shortcut: '2' },
  { id: 'top', label: 'Top', axes: 'W×D', shortcut: '3' },
];

const UNIT_OPTIONS: DisplayUnit[] = ['mm', 'cm', 'in'];
const SNAP_OPTIONS: Array<{ label: string; value: number }> = [
  { label: 'Off', value: 0 },
  { label: '1', value: 1 },
  { label: '5', value: 5 },
  { label: '10', value: 10 },
  { label: '25', value: 25 },
];
const THICKNESS_PRESETS_MM = [12, 15, 18, 25];
const KERF_PRESETS_MM = [0, 3];

function PlaneIsoIcon({
  face,
  isActive,
}: {
  face: PlaneId;
  isActive: boolean;
}) {
  const fillAccent = isActive ? '#C85A28' : 'rgba(200, 90, 40, 0.36)';
  const outlineFaint = isActive ? 'rgba(34, 31, 27, 0.42)' : 'rgba(94, 88, 79, 0.48)';
  const outlineActive = isActive ? '#9E3E14' : 'rgba(166, 68, 26, 0.78)';

  return (
    <svg
      className="plane-iso-icon"
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
    >
      {/* Top diamond face */}
      <path
        d="M7 1.3L12.4 4.2L7 7.1L1.6 4.2Z"
        fill={face === 'top' ? fillAccent : 'none'}
        stroke={face === 'top' ? outlineActive : outlineFaint}
        strokeWidth="1.05"
        strokeLinejoin="round"
      />
      {/* Front-left face */}
      <path
        d="M1.6 4.2L7 7.1V12.7L1.6 9.8Z"
        fill={face === 'front' ? fillAccent : 'none'}
        stroke={face === 'front' ? outlineActive : outlineFaint}
        strokeWidth="1.05"
        strokeLinejoin="round"
      />
      {/* Front-right (Side) face */}
      <path
        d="M7 7.1L12.4 4.2V9.8L7 12.7Z"
        fill={face === 'side' ? fillAccent : 'none'}
        stroke={face === 'side' ? outlineActive : outlineFaint}
        strokeWidth="1.05"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function QuadGridIcon({ isActive }: { isActive: boolean }) {
  return (
    <svg
      className="plane-iso-icon"
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
    >
      <rect
        x="1.6"
        y="1.6"
        width="4.6"
        height="4.6"
        rx="1"
        fill={isActive ? 'rgba(200, 90, 40, 0.22)' : 'none'}
        stroke="currentColor"
        strokeWidth="1.15"
      />
      <rect
        x="7.8"
        y="1.6"
        width="4.6"
        height="4.6"
        rx="1"
        stroke="currentColor"
        strokeWidth="1.15"
      />
      <rect
        x="1.6"
        y="7.8"
        width="4.6"
        height="4.6"
        rx="1"
        stroke="currentColor"
        strokeWidth="1.15"
      />
      <rect
        x="7.8"
        y="7.8"
        width="4.6"
        height="4.6"
        rx="1"
        fill={isActive ? '#C85A28' : 'rgba(200, 90, 40, 0.28)'}
        stroke={isActive ? '#9E3E14' : 'currentColor'}
        strokeWidth="1.15"
      />
    </svg>
  );
}

export function TopToolbar({
  store,
  onOpenExport,
  onOpenShare,
  onOpenShortcuts,
}: TopToolbarProps) {
  const {
    project,
    activePlane,
    viewLayout,
    sawKerfMm,
    canUndo,
    canRedo,
    setTitle,
    setActivePlane,
    setViewLayout,
    setUnit,
    setSnapMm,
    setDefaultThicknessMm,
    setSawKerfMm,
    undo,
    redo,
    loadTemplate,
  } = store;

  const [openMenu, setOpenMenu] = useState<'examples' | 'settings' | null>(null);
  const [thicknessDraft, setThicknessDraft] = useState(() =>
    formatLength(project.defaultThicknessMm, project.unit, false)
  );

  const examplesRef = useRef<HTMLDivElement | null>(null);
  const settingsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setThicknessDraft(
      formatLength(project.defaultThicknessMm, project.unit, false)
    );
  }, [project.defaultThicknessMm, project.unit]);

  useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (evt: MouseEvent) => {
      const target = evt.target as Node;
      if (
        openMenu === 'examples' &&
        examplesRef.current &&
        !examplesRef.current.contains(target)
      ) {
        setOpenMenu(null);
      } else if (
        openMenu === 'settings' &&
        settingsRef.current &&
        !settingsRef.current.contains(target)
      ) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') setOpenMenu(null);
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenu]);

  const commitThicknessDraft = (raw: string) => {
    const parsed = parseLengthInput(raw, project.unit);
    if (parsed !== null && parsed >= 1) {
      setDefaultThicknessMm(parsed);
      setThicknessDraft(formatLength(parsed, project.unit, false));
    } else {
      setThicknessDraft(
        formatLength(project.defaultThicknessMm, project.unit, false)
      );
    }
  };

  const snapSummary =
    project.snapMm === 0 ? 'Off' : `${project.snapMm}mm`;

  const isQuad = viewLayout === 'quad';

  return (
    <header className="top-toolbar" role="banner">
      {/* Left: Logo + Project Title + Examples */}
      <div className="tb-left">
        <div
          className="brand-emblem"
          title="Woodagram — 2D-to-3D Woodworking Sketchpad"
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 28 28"
            fill="none"
            aria-hidden="true"
          >
            <rect
              x="2"
              y="3"
              width="24"
              height="22"
              rx="6"
              fill="#C85A28"
            />
            <path d="M7 20V8H13.5V12.5H10.5V20H7Z" fill="#FAF7F0" />
            <path d="M15 8L21 13.5V20H15V8Z" fill="#EAD3AC" />
          </svg>
          <span className="brand-wordmark">Woodagram</span>
        </div>

        <span className="tb-slash" aria-hidden="true">
          /
        </span>

        <label className="project-title-field" htmlFor="toolbar-project-title">
          <span className="sr-only">Project Name</span>
          <input
            id="toolbar-project-title"
            className="project-title-input"
            type="text"
            value={project.title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'Escape') {
                e.currentTarget.blur();
              }
            }}
            placeholder="Untitled Project"
            title="Click to rename project"
          />
        </label>

        <div className="tb-popover-wrap" ref={examplesRef}>
          <button
            id="toolbar-templates-btn"
            type="button"
            className={`tb-ghost-btn ${openMenu === 'examples' ? 'is-open' : ''}`}
            onClick={() =>
              setOpenMenu((curr) => (curr === 'examples' ? null : 'examples'))
            }
            aria-expanded={openMenu === 'examples'}
            title="Load a starter project or blank workbench"
          >
            <span>Examples</span>
            <ChevronDown size={13} />
          </button>

          {openMenu === 'examples' && (
            <div className="tb-popover examples-popover" role="menu">
              {STARTER_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  id={`toolbar-template-${tpl.id}`}
                  type="button"
                  className="template-menu-item"
                  role="menuitem"
                  onClick={() => {
                    loadTemplate(tpl.id);
                    setOpenMenu(null);
                  }}
                >
                  <div className="template-menu-top">
                    <span className="template-menu-name">{tpl.name}</span>
                    <span className="template-menu-badge">{tpl.badge}</span>
                  </div>
                  <span className="template-menu-sub">{tpl.subtitle}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Center: Front | Side | Top | Split Segmented Pill */}
      <nav className="tb-center" aria-label="2D View Plane and Workbench Layout">
        <div className="plane-segmented-pill" role="tablist">
          {PLANE_TABS.map((tab) => {
            const isSingleActive = !isQuad && activePlane === tab.id;
            const isQuadFocused = isQuad && activePlane === tab.id;
            return (
              <button
                key={tab.id}
                id={`plane-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isSingleActive}
                className={`plane-pill-tab ${
                  isSingleActive ? 'is-active' : ''
                } ${isQuadFocused ? 'is-quad-focus' : ''}`}
                onClick={() => {
                  setActivePlane(tab.id);
                  if (isQuad) {
                    setViewLayout('single');
                  }
                }}
                title={`Switch to ${tab.label} view (${tab.axes}) — Shortcut: ${tab.shortcut}`}
              >
                <PlaneIsoIcon
                  face={tab.id}
                  isActive={isSingleActive || isQuadFocused}
                />
                <span className="plane-pill-name">{tab.label}</span>
                <span className="plane-pill-axes">{tab.axes}</span>
              </button>
            );
          })}

          <span className="plane-pill-sep" aria-hidden="true" />

          <button
            id="plane-tab-split"
            type="button"
            role="tab"
            aria-selected={isQuad}
            className={`plane-pill-tab ${isQuad ? 'is-active' : ''}`}
            onClick={() => setViewLayout(isQuad ? 'single' : 'quad')}
            title="4-View Orthographic + 3D Split Workbench (4)"
          >
            <QuadGridIcon isActive={isQuad} />
            <span className="plane-pill-name">Split</span>
          </button>
        </div>
      </nav>

      {/* Right: Undo/Redo + Settings Pill + Save / Export */}
      <div className="tb-right">
        <div className="tb-history-group">
          <button
            id="toolbar-undo"
            type="button"
            className="tb-icon-btn"
            disabled={!canUndo}
            onClick={undo}
            aria-label="Undo"
            title="Undo (⌘Z)"
          >
            <Undo2 size={15} />
          </button>
          <button
            id="toolbar-redo"
            type="button"
            className="tb-icon-btn"
            disabled={!canRedo}
            onClick={redo}
            aria-label="Redo"
            title="Redo (⇧⌘Z)"
          >
            <Redo2 size={15} />
          </button>
        </div>

        <div className="tb-popover-wrap" ref={settingsRef}>
          <button
            id="toolbar-settings-btn"
            type="button"
            className={`tb-settings-pill ${openMenu === 'settings' ? 'is-open' : ''}`}
            onClick={() =>
              setOpenMenu((curr) => (curr === 'settings' ? null : 'settings'))
            }
            aria-expanded={openMenu === 'settings'}
            title="Units, grid snap, board thickness & saw kerf"
          >
            <span className="tb-settings-mono">
              {project.unit} · {snapSummary}
            </span>
            <ChevronDown size={13} />
          </button>

          {openMenu === 'settings' && (
            <div className="tb-popover settings-popover" role="dialog" aria-label="Workbench settings">
              <div className="settings-row">
                <span className="settings-label">Units</span>
                <div className="settings-seg">
                  {UNIT_OPTIONS.map((u) => (
                    <button
                      key={u}
                      id={`setting-unit-${u}`}
                      type="button"
                      className={`settings-seg-btn ${project.unit === u ? 'is-active' : ''}`}
                      onClick={() => setUnit(u)}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>

              <div className="settings-row">
                <span className="settings-label">Grid Snap (mm)</span>
                <div className="settings-seg">
                  {SNAP_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      id={`setting-snap-${opt.value}`}
                      type="button"
                      className={`settings-seg-btn ${project.snapMm === opt.value ? 'is-active' : ''}`}
                      onClick={() => setSnapMm(opt.value)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="settings-row">
                <span className="settings-label">New Board Thickness</span>
                <div className="settings-inline-controls">
                  <div className="settings-seg">
                    {THICKNESS_PRESETS_MM.map((mm) => (
                      <button
                        key={mm}
                        id={`setting-thickness-${mm}`}
                        type="button"
                        className={`settings-seg-btn ${
                          Math.abs(project.defaultThicknessMm - mm) < 0.05
                            ? 'is-active'
                            : ''
                        }`}
                        onClick={() => setDefaultThicknessMm(mm)}
                      >
                        {mm}
                      </button>
                    ))}
                  </div>
                  <div className="settings-mini-input-wrap">
                    <input
                      id="setting-thickness-custom"
                      type="text"
                      inputMode="decimal"
                      className="settings-mini-input"
                      value={thicknessDraft}
                      onChange={(e) => setThicknessDraft(e.target.value)}
                      onBlur={() => commitThicknessDraft(thicknessDraft)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                      }}
                      aria-label="Custom board thickness"
                    />
                    <span className="settings-mini-unit">{project.unit}</span>
                  </div>
                </div>
              </div>

              <div className="settings-row">
                <span className="settings-label">Saw Kerf</span>
                <div className="settings-seg">
                  {KERF_PRESETS_MM.map((mm) => (
                    <button
                      key={mm}
                      id={`setting-kerf-${mm}`}
                      type="button"
                      className={`settings-seg-btn ${
                        Math.abs(sawKerfMm - mm) < 0.05 ? 'is-active' : ''
                      }`}
                      onClick={() => setSawKerfMm(mm)}
                    >
                      {mm} mm
                    </button>
                  ))}
                </div>
              </div>

              <p className="settings-math-tip">
                Inputs accept math &amp; fractions (e.g. 400-36, 3/4 in)
              </p>
            </div>
          )}
        </div>

        <button
          id="toolbar-shortcuts-btn"
          type="button"
          className="tb-icon-btn"
          onClick={onOpenShortcuts}
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts & drag modifiers (?)"
        >
          <Keyboard size={15} />
        </button>

        <button
          id="toolbar-share-btn"
          type="button"
          className="tb-share-btn"
          onClick={onOpenShare}
          title="Share this project as a compact link (no server needed)"
        >
          <Link2 size={14} />
          <span>Share</span>
        </button>

        <button
          id="toolbar-export-btn"
          type="button"
          className="tb-export-btn"
          onClick={onOpenExport}
          title="Save project or export 2D plans, cut list & 3D models (⌘S)"
        >
          <Download size={14} />
          <span>Save / Export</span>
        </button>
      </div>
    </header>
  );
}

export default TopToolbar;
