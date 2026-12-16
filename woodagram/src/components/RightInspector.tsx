import { useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  Box,
  ChevronDown,
  ChevronRight,
  Columns3,
  CopyPlus,
  FlipHorizontal2,
  FlipVertical2,
  Layers,
  Lock,
  Minus,
  Plus,
  Rows3,
  Scissors,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  TEXTURE_PRESETS,
  type DisplayUnit,
  type PlaneId,
} from '../types/project';
import {
  computeAssemblyBounds,
  formatLength,
  parseLengthInput,
} from '../engine';
import type { ProjectStore } from '../state/useProjectStore';

export interface RightInspectorProps {
  store: ProjectStore;
}

interface PlaneAxisVisibility {
  badge: 'Visible ↔' | 'Visible ↕' | 'Into screen ↗';
  isVisibleOnCanvas: boolean;
}

function getAxisVisibility(
  axis: 'x' | 'y' | 'z',
  plane: PlaneId
): PlaneAxisVisibility {
  if (plane === 'front') {
    if (axis === 'x') return { badge: 'Visible ↔', isVisibleOnCanvas: true };
    if (axis === 'y') return { badge: 'Visible ↕', isVisibleOnCanvas: true };
    return { badge: 'Into screen ↗', isVisibleOnCanvas: false };
  }
  if (plane === 'side') {
    if (axis === 'z') return { badge: 'Visible ↔', isVisibleOnCanvas: true };
    if (axis === 'y') return { badge: 'Visible ↕', isVisibleOnCanvas: true };
    return { badge: 'Into screen ↗', isVisibleOnCanvas: false };
  }
  // top
  if (axis === 'x') return { badge: 'Visible ↔', isVisibleOnCanvas: true };
  if (axis === 'z') return { badge: 'Visible ↕', isVisibleOnCanvas: true };
  return { badge: 'Into screen ↗', isVisibleOnCanvas: false };
}

function getStepMm(unit: DisplayUnit, snapMm: number): number {
  if (snapMm > 0) return snapMm;
  if (unit === 'in') return 6.35; // 1/4 inch
  if (unit === 'cm') return 10; // 1 cm
  return 5;
}

interface DimensionInputRowProps {
  id: string;
  axisPill?: { letter: 'X' | 'Y' | 'Z'; colorClass: string };
  label: string;
  visibilityBadge?: PlaneAxisVisibility;
  valueMm: number;
  minMm?: number;
  unit: DisplayUnit;
  snapMm: number;
  disabled?: boolean;
  onCommitMm: (nextMm: number) => void;
  extraAction?: React.ReactNode;
}

function DimensionInputRow({
  id,
  axisPill,
  label,
  visibilityBadge,
  valueMm,
  minMm,
  unit,
  snapMm,
  disabled,
  onCommitMm,
  extraAction,
}: DimensionInputRowProps) {
  const [draft, setDraft] = useState(() => formatLength(valueMm, unit, false));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(formatLength(valueMm, unit, false));
    }
  }, [valueMm, unit, focused]);

  const commit = (raw: string) => {
    const parsed = parseLengthInput(raw, unit);
    if (parsed !== null) {
      const clamped =
        minMm !== undefined ? Math.max(minMm, parsed) : parsed;
      const rounded = Math.round(clamped * 100) / 100;
      onCommitMm(rounded);
      setDraft(formatLength(rounded, unit, false));
    } else {
      setDraft(formatLength(valueMm, unit, false));
    }
  };

  const stepBy = (dir: -1 | 1) => {
    if (disabled) return;
    const step = getStepMm(unit, snapMm);
    const candidate = valueMm + dir * step;
    const clamped =
      minMm !== undefined ? Math.max(minMm, candidate) : candidate;
    const rounded = Math.round(clamped * 100) / 100;
    onCommitMm(rounded);
    setDraft(formatLength(rounded, unit, false));
  };

  return (
    <div className="inspector-dim-row">
      <div className="inspector-dim-top">
        <label htmlFor={id} className="inspector-dim-label">
          {axisPill && (
            <span className={`axis-pill ${axisPill.colorClass}`}>
              {axisPill.letter}
            </span>
          )}
          <span>{label}</span>
        </label>

        {visibilityBadge && (
          <span
            className={`plane-vis-badge ${
              visibilityBadge.isVisibleOnCanvas ? 'is-on-canvas' : 'is-into-screen'
            }`}
          >
            {visibilityBadge.badge}
          </span>
        )}
        {extraAction}
      </div>

      <div className="inspector-stepper-control">
        <button
          type="button"
          className="stepper-btn"
          disabled={disabled}
          onClick={() => stepBy(-1)}
          aria-label={`Decrease ${label}`}
          title={`Decrease ${label}`}
        >
          <Minus size={12} />
        </button>

        <div className="mono-unit-input-wrap">
          <input
            id={id}
            type="text"
            inputMode="decimal"
            className="mono-unit-input"
            disabled={disabled}
            value={draft}
            onFocus={(e) => {
              setFocused(true);
              e.currentTarget.select();
            }}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => {
              setFocused(false);
              commit(draft);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                setDraft(formatLength(valueMm, unit, false));
                e.currentTarget.blur();
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                stepBy(1);
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                stepBy(-1);
              }
            }}
          />
          <span className="mono-unit-suffix">{unit}</span>
        </div>

        <button
          type="button"
          className="stepper-btn"
          disabled={disabled}
          onClick={() => stepBy(1)}
          aria-label={`Increase ${label}`}
          title={`Increase ${label}`}
        >
          <Plus size={12} />
        </button>
      </div>
    </div>
  );
}

export function RightInspector({ store }: RightInspectorProps) {
  const {
    project,
    activeStage,
    activePlane,
    selectedParts,
    sawKerfMm,
    updateParts,
    togglePartLock,
    dropSelectedToFloor,
    applyTextureToSelected,
    splitSelectedIntoSlices,
    hollowSelectedLump,
    reflectSelected,
    mirrorCopySelected,
    duplicateSelected,
    deleteSelectedParts,
    duplicateStage,
    setSelectedIds,
  } = store;

  // Slice controls state
  const [sliceCount, setSliceCount] = useState<number>(3);
  const [sliceGapDraft, setSliceGapDraft] = useState<string>(() =>
    formatLength(sawKerfMm, project.unit, false)
  );

  // Hollow into panels expandable mini-panel state
  const [hollowOpen, setHollowOpen] = useState<boolean>(false);
  const [panelThicknessDraft, setPanelThicknessDraft] = useState<string>(() =>
    formatLength(project.defaultThicknessMm, project.unit, false)
  );
  const [includeTop, setIncludeTop] = useState(true);
  const [includeBottom, setIncludeBottom] = useState(true);
  const [includeLeft, setIncludeLeft] = useState(true);
  const [includeRight, setIncludeRight] = useState(true);
  const [includeBack, setIncludeBack] = useState(true);

  useEffect(() => {
    setPanelThicknessDraft(
      formatLength(project.defaultThicknessMm, project.unit, false)
    );
  }, [project.defaultThicknessMm, project.unit]);

  useEffect(() => {
    setSliceGapDraft(formatLength(sawKerfMm, project.unit, false));
  }, [sawKerfMm, project.unit]);

  // CASE 1: ZERO PARTS SELECTED
  if (selectedParts.length === 0) {
    const visibleParts = activeStage.parts.filter((p) => p.visible !== false);
    const overall = computeAssemblyBounds(visibleParts);

    return (
      <aside className="right-inspector" aria-label="Project overview and quick start">
        <section className="inspector-card">
          <h2 className="inspector-card-title">Quick Start Guide</h2>
          <ol className="quickstart-bullets">
            <li>
              <strong>1. Pick a View above</strong> (<em>Front</em>, <em>Side</em>, or{' '}
              <em>Top</em>) to look straight at one side of your build.
            </li>
            <li>
              <strong>2. Draw or drop a block</strong> from the left panel, then
              type exact sizes or drag its handles.
            </li>
            <li>
              <strong>3. Duplicate View &amp; Break Apart</strong> — keep your
              solid lump in View 1, then slice View 2 into real boards!
            </li>
          </ol>
        </section>

        <section className="inspector-card">
          <div className="inspector-card-header">
            <h2 className="inspector-card-title">Overall Project Size</h2>
            <span className="inspector-meta-pill">
              {visibleParts.length}{' '}
              {visibleParts.length === 1 ? 'piece' : 'pieces'}
            </span>
          </div>

          {overall ? (
            <div className="overall-bounds-grid">
              <div className="overall-bound-box">
                <span className="axis-pill axis-x">X</span>
                <span className="overall-bound-label">Total Width</span>
                <strong className="overall-bound-val">
                  {formatLength(overall.width, project.unit)}
                </strong>
              </div>
              <div className="overall-bound-box">
                <span className="axis-pill axis-y">Y</span>
                <span className="overall-bound-label">Total Height</span>
                <strong className="overall-bound-val">
                  {formatLength(overall.height, project.unit)}
                </strong>
              </div>
              <div className="overall-bound-box">
                <span className="axis-pill axis-z">Z</span>
                <span className="overall-bound-label">Total Depth</span>
                <strong className="overall-bound-val">
                  {formatLength(overall.depth, project.unit)}
                </strong>
              </div>
            </div>
          ) : (
            <p className="inspector-muted-text">
              Workbench is currently empty. Add your first piece from the left
              panel!
            </p>
          )}
        </section>

        <section className="inspector-card inspector-highlight-card">
          <h2 className="inspector-card-title">Solid Lump → Cut Parts</h2>
          <p className="inspector-muted-text">
            Want to preserve this view before slicing blocks into individual
            boards?
          </p>
          <button
            id="inspector-duplicate-stage-btn"
            type="button"
            className="inspector-action-btn is-primary-outline full-width"
            onClick={() => duplicateStage()}
          >
            <Layers size={15} />
            <span>Duplicate This View to Break into Parts</span>
          </button>
        </section>
      </aside>
    );
  }

  // CASE 2: MULTIPLE PARTS SELECTED
  if (selectedParts.length > 1) {
    const groupBounds = computeAssemblyBounds(selectedParts);
    const sharedTexture = selectedParts.every(
      (p) => p.texture === selectedParts[0].texture
    )
      ? selectedParts[0].texture
      : null;

    return (
      <aside className="right-inspector" aria-label="Selected group properties">
        <section className="inspector-card">
          <div className="inspector-card-header">
            <h2 className="inspector-card-title">
              {selectedParts.length} Pieces Selected
            </h2>
            <button
              id="inspector-clear-selection"
              type="button"
              className="inspector-link-btn"
              onClick={() => setSelectedIds([])}
            >
              Deselect
            </button>
          </div>

          {groupBounds && (
            <div className="overall-bounds-grid">
              <div className="overall-bound-box">
                <span className="axis-pill axis-x">X</span>
                <span className="overall-bound-label">Overall W</span>
                <strong className="overall-bound-val">
                  {formatLength(groupBounds.width, project.unit)}
                </strong>
              </div>
              <div className="overall-bound-box">
                <span className="axis-pill axis-y">Y</span>
                <span className="overall-bound-label">Overall H</span>
                <strong className="overall-bound-val">
                  {formatLength(groupBounds.height, project.unit)}
                </strong>
              </div>
              <div className="overall-bound-box">
                <span className="axis-pill axis-z">Z</span>
                <span className="overall-bound-label">Overall D</span>
                <strong className="overall-bound-val">
                  {formatLength(groupBounds.depth, project.unit)}
                </strong>
              </div>
            </div>
          )}
        </section>

        <section className="inspector-card">
          <h2 className="inspector-card-title">Group Cartoon Texture</h2>
          <div className="texture-swatch-grid">
            {TEXTURE_PRESETS.map((preset) => {
              const isActive = sharedTexture === preset.id;
              return (
                <button
                  key={preset.id}
                  id={`group-texture-${preset.id}`}
                  type="button"
                  className={`texture-card-btn ${isActive ? 'is-selected' : ''}`}
                  onClick={() => applyTextureToSelected(preset.id)}
                  title={preset.description}
                >
                  <span className={`texture-card-preview swatch-${preset.id}`} />
                  <span className="texture-card-label">{preset.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="inspector-card">
          <h2 className="inspector-card-title">Group Actions</h2>
          <div className="inspector-btn-grid-2">
            <button
              id="group-flip-h"
              type="button"
              className="inspector-action-btn"
              onClick={() => reflectSelected('horizontal')}
            >
              <FlipHorizontal2 size={14} />
              <span>Flip ↔</span>
            </button>
            <button
              id="group-flip-v"
              type="button"
              className="inspector-action-btn"
              onClick={() => reflectSelected('vertical')}
            >
              <FlipVertical2 size={14} />
              <span>Flip ↕</span>
            </button>
            <button
              id="group-mirror-right"
              type="button"
              className="inspector-action-btn"
              onClick={() => mirrorCopySelected('right')}
            >
              <FlipHorizontal2 size={14} />
              <span>Mirror Copy →</span>
            </button>
            <button
              id="group-mirror-up"
              type="button"
              className="inspector-action-btn"
              onClick={() => mirrorCopySelected('up')}
            >
              <FlipVertical2 size={14} />
              <span>Mirror Copy ↑</span>
            </button>
          </div>

          <div className="inspector-stack-btns">
            <button
              id="group-sit-floor"
              type="button"
              className="inspector-action-btn full-width"
              onClick={dropSelectedToFloor}
            >
              <ArrowDownToLine size={14} />
              <span>Sit Group on Floor (Y = 0)</span>
            </button>
            <button
              id="group-duplicate"
              type="button"
              className="inspector-action-btn full-width"
              onClick={duplicateSelected}
            >
              <CopyPlus size={14} />
              <span>Duplicate Group</span>
            </button>
            <button
              id="group-delete"
              type="button"
              className="inspector-action-btn is-danger full-width"
              onClick={deleteSelectedParts}
            >
              <Trash2 size={14} />
              <span>Delete Selected Pieces</span>
            </button>
          </div>
        </section>
      </aside>
    );
  }

  // CASE 3: SINGLE PART SELECTED
  const part = selectedParts[0];
  const isLocked = Boolean(part.locked);
  const isOnFloor = Math.abs(part.y) < 0.05;

  const handleRunSlice = (axis: 'horizontal' | 'vertical') => {
    const parsedGap = parseLengthInput(sliceGapDraft, project.unit);
    const gapMm = parsedGap !== null && parsedGap >= 0 ? parsedGap : 0;
    splitSelectedIntoSlices(axis, sliceCount, gapMm);
  };

  const handleRunHollow = () => {
    const parsedT = parseLengthInput(panelThicknessDraft, project.unit);
    const boardThicknessMm =
      parsedT !== null && parsedT >= 1 ? parsedT : project.defaultThicknessMm;
    hollowSelectedLump({
      boardThicknessMm,
      includeTop,
      includeBottom,
      includeLeft,
      includeRight,
      includeBack,
    });
  };

  return (
    <aside className="right-inspector" aria-label="Selected piece inspector">
      {/* Piece Name & Lock Bar */}
      <section className="inspector-card">
        <div className="inspector-card-header">
          <label htmlFor="inspector-part-name" className="inspector-card-title">
            Selected Piece
          </label>
          <button
            id="inspector-part-lock-btn"
            type="button"
            className={`inspector-lock-pill ${isLocked ? 'is-locked' : ''}`}
            onClick={() => togglePartLock(part.id)}
            title={
              isLocked
                ? 'Click to unlock this piece for editing'
                : 'Lock this piece so it cannot be moved accidentally'
            }
          >
            {isLocked ? <Lock size={12} /> : <Unlock size={12} />}
            <span>{isLocked ? 'Locked' : 'Unlocked'}</span>
          </button>
        </div>

        <input
          id="inspector-part-name"
          type="text"
          className="inspector-name-input"
          value={part.name}
          disabled={isLocked}
          onChange={(e) =>
            updateParts([{ ...part, name: e.target.value }], true)
          }
          placeholder="Piece name (e.g. Left Wall)"
        />
      </section>

      {/* Complete 3D Dimensions Card */}
      <section className="inspector-card">
        <div className="inspector-card-header">
          <h2 className="inspector-card-title">Complete 3D Dimensions</h2>
        </div>

        <div className="inspector-dims-list">
          <DimensionInputRow
            id="inspector-dim-width"
            axisPill={{ letter: 'X', colorClass: 'axis-x' }}
            label="Width (Left↔Right)"
            visibilityBadge={getAxisVisibility('x', activePlane)}
            valueMm={part.width}
            minMm={1}
            unit={project.unit}
            snapMm={project.snapMm}
            disabled={isLocked}
            onCommitMm={(width) => updateParts([{ ...part, width }], true)}
          />

          <DimensionInputRow
            id="inspector-dim-height"
            axisPill={{ letter: 'Y', colorClass: 'axis-y' }}
            label="Height (Floor↕Up)"
            visibilityBadge={getAxisVisibility('y', activePlane)}
            valueMm={part.height}
            minMm={1}
            unit={project.unit}
            snapMm={project.snapMm}
            disabled={isLocked}
            onCommitMm={(height) => updateParts([{ ...part, height }], true)}
          />

          <DimensionInputRow
            id="inspector-dim-depth"
            axisPill={{ letter: 'Z', colorClass: 'axis-z' }}
            label="Depth (Front↗Back)"
            visibilityBadge={getAxisVisibility('z', activePlane)}
            valueMm={part.depth}
            minMm={1}
            unit={project.unit}
            snapMm={project.snapMm}
            disabled={isLocked}
            onCommitMm={(depth) => updateParts([{ ...part, depth }], true)}
          />
        </div>
      </section>

      {/* 3D Position Card */}
      <section className="inspector-card">
        <div className="inspector-card-header">
          <h2 className="inspector-card-title">3D Position on Workbench</h2>
          <button
            id="inspector-sit-on-floor"
            type="button"
            className={`inspector-floor-btn ${isOnFloor ? 'is-on-floor' : ''}`}
            disabled={isLocked || isOnFloor}
            onClick={dropSelectedToFloor}
            title="Drop this piece straight down onto the Workbench Floor (Y = 0)"
          >
            <ArrowDownToLine size={12} />
            <span>{isOnFloor ? 'On Floor (0)' : 'Sit on Floor (0)'}</span>
          </button>
        </div>

        <div className="inspector-dims-list">
          <DimensionInputRow
            id="inspector-pos-x"
            axisPill={{ letter: 'X', colorClass: 'axis-x' }}
            label="Left Edge X"
            valueMm={part.x}
            unit={project.unit}
            snapMm={project.snapMm}
            disabled={isLocked}
            onCommitMm={(x) => updateParts([{ ...part, x }], true)}
          />
          <DimensionInputRow
            id="inspector-pos-y"
            axisPill={{ letter: 'Y', colorClass: 'axis-y' }}
            label="Off Floor Y"
            valueMm={part.y}
            unit={project.unit}
            snapMm={project.snapMm}
            disabled={isLocked}
            onCommitMm={(y) => updateParts([{ ...part, y }], true)}
          />
          <DimensionInputRow
            id="inspector-pos-z"
            axisPill={{ letter: 'Z', colorClass: 'axis-z' }}
            label="From Front Z"
            valueMm={part.z}
            unit={project.unit}
            snapMm={project.snapMm}
            disabled={isLocked}
            onCommitMm={(z) => updateParts([{ ...part, z }], true)}
          />
        </div>
      </section>

      {/* 3D Cartoon Texture Card */}
      <section className="inspector-card">
        <h2 className="inspector-card-title">3D Cartoon Texture</h2>
        <div className="texture-swatch-grid">
          {TEXTURE_PRESETS.map((preset) => {
            const isSelected = part.texture === preset.id;
            return (
              <button
                key={preset.id}
                id={`inspector-texture-${preset.id}`}
                type="button"
                disabled={isLocked}
                className={`texture-card-btn ${isSelected ? 'is-selected' : ''}`}
                onClick={() => applyTextureToSelected(preset.id)}
                title={preset.description}
              >
                <span className={`texture-card-preview swatch-${preset.id}`} />
                <span className="texture-card-label">{preset.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Break Lump into Parts & Transform Card */}
      <section className="inspector-card">
        <h2 className="inspector-card-title">Break Lump into Parts</h2>
        <p className="inspector-micro-note">
          Slice this solid piece in the current 2D view, or hollow it into a box carcass.
        </p>

        {/* 1-click Split in Half */}
        <div className="inspector-btn-grid-2">
          <button
            id="inspector-split-half-lr"
            type="button"
            disabled={isLocked}
            className="inspector-action-btn"
            onClick={() => splitSelectedIntoSlices('vertical', 2)}
            title="Slice vertically into Left & Right halves in this view"
          >
            <Scissors size={14} />
            <span>Split in Half ↔</span>
          </button>
          <button
            id="inspector-split-half-tb"
            type="button"
            disabled={isLocked}
            className="inspector-action-btn"
            onClick={() => splitSelectedIntoSlices('horizontal', 2)}
            title="Slice horizontally into Top & Bottom halves in this view"
          >
            <Scissors size={14} />
            <span>Split in Half ↕</span>
          </button>
        </div>

        {/* Equal Slices Sub-panel */}
        <div className="inspector-subbox">
          <div className="inspector-subbox-row">
            <span className="inspector-subbox-label">Slice into N Equal Boards:</span>
            <div className="slice-count-pills" role="group" aria-label="Number of equal boards">
              {[3, 4, 5, 6].map((n) => (
                <button
                  key={n}
                  id={`inspector-slice-count-${n}`}
                  type="button"
                  className={`mini-count-pill ${sliceCount === n ? 'is-selected' : ''}`}
                  onClick={() => setSliceCount(n)}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>

          <div className="inspector-subbox-row">
            <label htmlFor="inspector-slice-gap" className="inspector-subbox-label">
              Gap between slices:
            </label>
            <div className="mono-unit-input-wrap compact">
              <input
                id="inspector-slice-gap"
                type="text"
                inputMode="decimal"
                className="mono-unit-input"
                value={sliceGapDraft}
                onChange={(e) => setSliceGapDraft(e.target.value)}
              />
              <span className="mono-unit-suffix">{project.unit}</span>
            </div>
          </div>

          <div className="inspector-btn-grid-2">
            <button
              id="inspector-slice-columns"
              type="button"
              disabled={isLocked}
              className="inspector-action-btn"
              onClick={() => handleRunSlice('vertical')}
              title={`Slice into ${sliceCount} side-by-side boards`}
            >
              <Columns3 size={14} />
              <span>{sliceCount} Columns ↔</span>
            </button>
            <button
              id="inspector-slice-rows"
              type="button"
              disabled={isLocked}
              className="inspector-action-btn"
              onClick={() => handleRunSlice('horizontal')}
              title={`Slice into ${sliceCount} stacked boards`}
            >
              <Rows3 size={14} />
              <span>{sliceCount} Stacked ↕</span>
            </button>
          </div>
        </div>

        {/* Hollow Lump into Box Panels Expandable Mini-Panel */}
        <div className="inspector-hollow-wrap">
          <button
            id="inspector-toggle-hollow"
            type="button"
            disabled={isLocked}
            className={`inspector-hollow-toggle ${hollowOpen ? 'is-open' : ''}`}
            onClick={() => setHollowOpen((v) => !v)}
            aria-expanded={hollowOpen}
          >
            <span className="inspector-hollow-title">
              <Box size={14} />
              <span>Hollow Lump into Box Panels...</span>
            </span>
            {hollowOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>

          {hollowOpen && (
            <div className="inspector-hollow-body">
              <div className="inspector-subbox-row">
                <label
                  htmlFor="inspector-panel-thickness"
                  className="inspector-subbox-label"
                >
                  Panel Thickness:
                </label>
                <div className="mono-unit-input-wrap compact">
                  <input
                    id="inspector-panel-thickness"
                    type="text"
                    inputMode="decimal"
                    className="mono-unit-input"
                    value={panelThicknessDraft}
                    onChange={(e) => setPanelThicknessDraft(e.target.value)}
                  />
                  <span className="mono-unit-suffix">{project.unit}</span>
                </div>
              </div>

              <div className="hollow-checkboxes">
                <label className="hollow-check-pill">
                  <input
                    type="checkbox"
                    checked={includeTop}
                    onChange={(e) => setIncludeTop(e.target.checked)}
                  />
                  <span>Top</span>
                </label>
                <label className="hollow-check-pill">
                  <input
                    type="checkbox"
                    checked={includeBottom}
                    onChange={(e) => setIncludeBottom(e.target.checked)}
                  />
                  <span>Bottom</span>
                </label>
                <label className="hollow-check-pill">
                  <input
                    type="checkbox"
                    checked={includeLeft}
                    onChange={(e) => setIncludeLeft(e.target.checked)}
                  />
                  <span>Left</span>
                </label>
                <label className="hollow-check-pill">
                  <input
                    type="checkbox"
                    checked={includeRight}
                    onChange={(e) => setIncludeRight(e.target.checked)}
                  />
                  <span>Right</span>
                </label>
                <label className="hollow-check-pill">
                  <input
                    type="checkbox"
                    checked={includeBack}
                    onChange={(e) => setIncludeBack(e.target.checked)}
                  />
                  <span>Back</span>
                </label>
              </div>

              <button
                id="inspector-run-hollow"
                type="button"
                disabled={
                  isLocked ||
                  (!includeTop &&
                    !includeBottom &&
                    !includeLeft &&
                    !includeRight &&
                    !includeBack)
                }
                className="inspector-action-btn is-terracotta full-width"
                onClick={handleRunHollow}
              >
                <Box size={14} />
                <span>Break into Panels</span>
              </button>
            </div>
          )}
        </div>

        {/* Symmetrical Mirror Copy Pairs */}
        <div className="inspector-symmetry-block">
          <span className="inspector-subbox-label">Symmetrical Twin:</span>
          <div className="inspector-btn-grid-2">
            <button
              id="inspector-mirror-right"
              type="button"
              className="inspector-action-btn"
              onClick={() => mirrorCopySelected('right')}
              title="Create a mirrored twin immediately to the right"
            >
              <FlipHorizontal2 size={14} />
              <span>Mirror Copy →</span>
            </button>
            <button
              id="inspector-mirror-up"
              type="button"
              className="inspector-action-btn"
              onClick={() => mirrorCopySelected('up')}
              title="Create a mirrored twin immediately above"
            >
              <FlipVertical2 size={14} />
              <span>Mirror Copy ↑</span>
            </button>
          </div>
        </div>
      </section>
    </aside>
  );
}

export default RightInspector;
