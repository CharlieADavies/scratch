import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Download,
  FlipHorizontal2,
  FlipVertical2,
  FolderOpen,
  HelpCircle,
  MousePointer,
  Redo2,
  RotateCw,
  Scissors,
  SquarePlus,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { DisplayUnit } from '../types/project';
import { STARTER_TEMPLATES } from '../engine';
import type { ProjectStore } from '../state/useProjectStore';

export interface TopToolbarProps {
  store: ProjectStore;
  onOpenExport: () => void;
  onOpenGuide: () => void;
}

const SNAP_OPTIONS: Array<{ label: string; value: number }> = [
  { label: 'Off', value: 0 },
  { label: '1 mm', value: 1 },
  { label: '5 mm', value: 5 },
  { label: '10 mm', value: 10 },
  { label: '25 mm', value: 25 },
];

const UNIT_OPTIONS: Array<{ label: string; value: DisplayUnit }> = [
  { label: 'mm', value: 'mm' },
  { label: 'cm', value: 'cm' },
  { label: 'in', value: 'in' },
];

export function TopToolbar({
  store,
  onOpenExport,
  onOpenGuide,
}: TopToolbarProps) {
  const {
    project,
    activeTool,
    selectedParts,
    clipboard,
    canUndo,
    canRedo,
    setTitle,
    setActiveTool,
    setSnapMm,
    setUnit,
    undo,
    redo,
    copySelected,
    pasteClipboard,
    duplicateSelected,
    reflectSelected,
    mirrorCopySelected,
    rotateSelected90,
    deleteSelectedParts,
    loadTemplate,
  } = store;

  const [templatesOpen, setTemplatesOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const hasSelection = selectedParts.length > 0;
  const hasUnlockedSelection = selectedParts.some((p) => !p.locked);
  const canPaste = clipboard.length > 0;

  useEffect(() => {
    if (!templatesOpen) return;
    const handlePointerDown = (evt: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(evt.target as Node)
      ) {
        setTemplatesOpen(false);
      }
    };
    const handleKeyDown = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') setTemplatesOpen(false);
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [templatesOpen]);

  return (
    <header className="top-toolbar" role="banner">
      {/* Left: Emblem + Editable Project Title + Starter Templates */}
      <div className="toolbar-brand-cluster">
        <div className="brand-emblem" title="Woodagram — Friendly 2D-to-3D Woodworking & Craft Designer">
          <svg
            width="26"
            height="26"
            viewBox="0 0 28 28"
            fill="none"
            aria-hidden="true"
          >
            <rect
              x="2"
              y="3"
              width="24"
              height="22"
              rx="5"
              fill="#C85A28"
            />
            <path
              d="M7 20V8H13.5V12.5H10.5V20H7Z"
              fill="#FAF7F0"
            />
            <path
              d="M15 8L21 13.5V20H15V8Z"
              fill="#EAD3AC"
            />
          </svg>
          <span className="brand-wordmark">Woodagram</span>
        </div>

        <label className="project-title-field" htmlFor="toolbar-project-title">
          <span className="sr-only">Project Name</span>
          <input
            id="toolbar-project-title"
            className="project-title-input"
            type="text"
            value={project.title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Untitled Wood Project"
            title="Click to rename your project"
          />
        </label>

        <div className="templates-dropdown-wrap" ref={dropdownRef}>
          <button
            id="toolbar-templates-btn"
            type="button"
            className={`tb-btn tb-btn-subtle ${templatesOpen ? 'is-open' : ''}`}
            onClick={() => setTemplatesOpen((v) => !v)}
            aria-expanded={templatesOpen}
            title="Load a ready-made starter example or empty workbench"
          >
            <FolderOpen size={15} />
            <span>Examples</span>
            <ChevronDown size={13} />
          </button>

          {templatesOpen && (
            <div className="templates-popover" role="menu">
              <div className="templates-popover-header">
                <strong>Starter Projects</strong>
                <span>Pick an example to explore or start fresh</span>
              </div>
              {STARTER_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  id={`toolbar-template-${tpl.id}`}
                  type="button"
                  className="template-menu-item"
                  role="menuitem"
                  onClick={() => {
                    loadTemplate(tpl.id);
                    setTemplatesOpen(false);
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

      {/* Center: Undo/Redo + Primary Tools + Craft Transform Buttons */}
      <div className="toolbar-tools-cluster" role="toolbar" aria-label="Drawing and editing tools">
        <div className="tb-group">
          <button
            id="toolbar-undo"
            type="button"
            className="tb-btn"
            disabled={!canUndo}
            onClick={undo}
            title="Undo last action (Ctrl+Z)"
          >
            <Undo2 size={15} />
            <span>Undo</span>
          </button>
          <button
            id="toolbar-redo"
            type="button"
            className="tb-btn"
            disabled={!canRedo}
            onClick={redo}
            title="Redo action (Ctrl+Y / Ctrl+Shift+Z)"
          >
            <Redo2 size={15} />
            <span>Redo</span>
          </button>
        </div>

        <span className="tb-divider" aria-hidden="true" />

        <div className="tb-group tb-primary-tools">
          <button
            id="tool-select"
            type="button"
            className={`tb-btn ${activeTool === 'select' ? 'is-active' : ''}`}
            onClick={() => setActiveTool('select')}
            title="Select, drag, and resize pieces (Shortcut: V)"
          >
            <MousePointer size={15} />
            <span>Select</span>
          </button>
          <button
            id="tool-draw-box"
            type="button"
            className={`tb-btn ${activeTool === 'draw-box' ? 'is-active' : ''}`}
            onClick={() => setActiveTool('draw-box')}
            title="Click & drag on the canvas to draw a board or solid block (Shortcut: B)"
          >
            <SquarePlus size={15} />
            <span>Draw Board</span>
          </button>
          <button
            id="tool-split-saw"
            type="button"
            className={`tb-btn ${activeTool === 'split-saw' ? 'is-active' : ''}`}
            onClick={() => setActiveTool('split-saw')}
            title="Drag a saw line across any lump or board to slice it into separate parts (Shortcut: S)"
          >
            <Scissors size={15} />
            <span>Saw / Split</span>
          </button>
        </div>

        <span className="tb-divider" aria-hidden="true" />

        <div className="tb-group">
          <button
            id="toolbar-copy"
            type="button"
            className="tb-btn"
            disabled={!hasSelection}
            onClick={copySelected}
            title={hasSelection ? 'Copy selected piece(s) (Ctrl+C)' : 'Select a piece first to copy'}
          >
            <Copy size={14} />
            <span>Copy</span>
          </button>
          <button
            id="toolbar-paste"
            type="button"
            className="tb-btn"
            disabled={!canPaste}
            onClick={pasteClipboard}
            title={canPaste ? 'Paste copied piece(s) (Ctrl+V)' : 'Copy a piece first to paste'}
          >
            <ClipboardPaste size={14} />
            <span>Paste</span>
          </button>
          <button
            id="toolbar-duplicate"
            type="button"
            className="tb-btn"
            disabled={!hasSelection}
            onClick={duplicateSelected}
            title={hasSelection ? 'Duplicate selected piece(s) (Ctrl+D)' : 'Select a piece first to duplicate'}
          >
            <CopyPlus size={14} />
            <span>Duplicate</span>
          </button>
        </div>

        <span className="tb-divider" aria-hidden="true" />

        <div className="tb-group">
          <button
            id="toolbar-flip-h"
            type="button"
            className="tb-btn"
            disabled={!hasUnlockedSelection}
            onClick={() => reflectSelected('horizontal')}
            title="Flip selected piece(s) Left ↔ Right in this view"
          >
            <FlipHorizontal2 size={14} />
            <span>Flip ↔</span>
          </button>
          <button
            id="toolbar-flip-v"
            type="button"
            className="tb-btn"
            disabled={!hasUnlockedSelection}
            onClick={() => reflectSelected('vertical')}
            title="Flip selected piece(s) Up ↕ Down in this view"
          >
            <FlipVertical2 size={14} />
            <span>Flip ↕</span>
          </button>
          <button
            id="toolbar-mirror-copy"
            type="button"
            className="tb-btn"
            disabled={!hasSelection}
            onClick={() => mirrorCopySelected('right')}
            title="Create a mirrored twin right beside the selected piece(s)"
          >
            <FlipHorizontal2 size={14} />
            <span>Mirror Copy</span>
          </button>
          <button
            id="toolbar-rotate-90"
            type="button"
            className="tb-btn"
            disabled={!hasUnlockedSelection}
            onClick={() => rotateSelected90(true)}
            title="Rotate selected piece(s) 90° clockwise in this view (R)"
          >
            <RotateCw size={14} />
            <span>Rotate 90°</span>
          </button>
          <button
            id="toolbar-delete"
            type="button"
            className="tb-btn tb-btn-danger"
            disabled={!hasUnlockedSelection}
            onClick={deleteSelectedParts}
            title="Delete selected piece(s) (Delete / Backspace)"
          >
            <Trash2 size={14} />
            <span>Delete</span>
          </button>
        </div>
      </div>

      {/* Right: Snap, Units, How it Works, Save & Export */}
      <div className="toolbar-right-cluster">
        <label className="tb-select-pill" htmlFor="toolbar-snap-select" title="Grid snapping step when dragging or drawing">
          <span className="tb-select-label">Snap</span>
          <select
            id="toolbar-snap-select"
            value={project.snapMm}
            onChange={(e) => setSnapMm(Number(e.target.value))}
          >
            {SNAP_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <label className="tb-select-pill" htmlFor="toolbar-unit-select" title="Display measurement units">
          <span className="tb-select-label">Units</span>
          <select
            id="toolbar-unit-select"
            value={project.unit}
            onChange={(e) => setUnit(e.target.value as DisplayUnit)}
          >
            {UNIT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <button
          id="toolbar-guide-btn"
          type="button"
          className="tb-btn tb-btn-guide"
          onClick={onOpenGuide}
          title="Open quick visual guide on how Woodagram works (?)"
        >
          <HelpCircle size={15} />
          <span>How it Works</span>
        </button>

        <button
          id="toolbar-export-btn"
          type="button"
          className="tb-btn tb-btn-primary"
          onClick={onOpenExport}
          title="Save project file, download 2D printable plans & cut list, or export 3D models (Ctrl+S)"
        >
          <Download size={15} />
          <span>Save &amp; Export</span>
        </button>
      </div>
    </header>
  );
}

export default TopToolbar;
