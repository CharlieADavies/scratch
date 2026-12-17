import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  Box,
  ChevronDown,
  CopyPlus,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  Grid2x2Plus,
  Lock,
  RotateCw,
  Scissors,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  PLANE_META,
  TEXTURE_PRESETS,
  type DisplayUnit,
  type PlaneId,
  type TextureId,
} from '../types/project';
import {
  computeAssemblyBounds,
  formatLength,
  getPartBounds2D,
  parseLengthInput,
} from '../engine';
import type { ProjectStore } from '../state/useProjectStore';
import { IsoDimensionCube } from './IsoDimensionCube';

export interface RightInspectorProps {
  store: ProjectStore;
}

function getStepMm(unit: DisplayUnit, snapMm: number): number {
  if (snapMm > 0) return snapMm;
  if (unit === 'in') return 6.35;
  if (unit === 'cm') return 10;
  return 5;
}

function getPlaneRole(
  axis: 'x' | 'y' | 'z',
  plane: PlaneId
): { inView: boolean; tag: string } {
  if (plane === 'front') {
    if (axis === 'x') return { inView: true, tag: '↔' };
    if (axis === 'y') return { inView: true, tag: '↕' };
    return { inView: false, tag: '↗' };
  }
  if (plane === 'side') {
    if (axis === 'z') return { inView: true, tag: '↔' };
    if (axis === 'y') return { inView: true, tag: '↕' };
    return { inView: false, tag: '↗' };
  }
  if (axis === 'x') return { inView: true, tag: '↔' };
  if (axis === 'z') return { inView: true, tag: '↕' };
  return { inView: false, tag: '↗' };
}

function LengthField({
  id,
  valueMm,
  minMm,
  unit,
  snapMm,
  disabled,
  ariaLabel,
  onFocusChange,
  onCommitMm,
}: {
  id: string;
  valueMm: number;
  minMm?: number;
  unit: DisplayUnit;
  snapMm: number;
  disabled?: boolean;
  ariaLabel: string;
  onFocusChange?: (focused: boolean) => void;
  onCommitMm: (mm: number) => void;
}) {
  const [draft, setDraft] = useState(() => formatLength(valueMm, unit, false));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(formatLength(valueMm, unit, false));
  }, [valueMm, unit, focused]);

  const commit = (raw: string) => {
    const parsed = parseLengthInput(raw, unit);
    if (parsed !== null) {
      const clamped = minMm !== undefined ? Math.max(minMm, parsed) : parsed;
      const rounded = Math.round(clamped * 100) / 100;
      onCommitMm(rounded);
      setDraft(formatLength(rounded, unit, false));
    } else {
      setDraft(formatLength(valueMm, unit, false));
    }
  };

  const step = (dir: -1 | 1) => {
    if (disabled) return;
    const candidate = valueMm + dir * getStepMm(unit, snapMm);
    const clamped = minMm !== undefined ? Math.max(minMm, candidate) : candidate;
    const rounded = Math.round(clamped * 100) / 100;
    onCommitMm(rounded);
    setDraft(formatLength(rounded, unit, false));
  };

  return (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      className="ri-num-input"
      disabled={disabled}
      aria-label={ariaLabel}
      title="Accepts numbers, math (e.g. 400-36, 600/3) & fractions (3/4 in)"
      value={draft}
      onFocus={(e) => {
        setFocused(true);
        onFocusChange?.(true);
        e.currentTarget.select();
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        setFocused(false);
        onFocusChange?.(false);
        commit(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        else if (e.key === 'Escape') {
          setDraft(formatLength(valueMm, unit, false));
          e.currentTarget.blur();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          step(1);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          step(-1);
        }
      }}
    />
  );
}

function FinishSwatches({
  activeId,
  disabled,
  onSelect,
}: {
  activeId: TextureId | null;
  disabled?: boolean;
  onSelect: (id: TextureId) => void;
}) {
  const activeMeta = TEXTURE_PRESETS.find((p) => p.id === activeId);
  return (
    <section className="ri-section">
      <div className="ri-sec-head">
        <span className="ri-sec-title">Finish</span>
        <span className="ri-sec-meta">
          {activeMeta ? activeMeta.shortLabel : 'Mixed'}
        </span>
      </div>
      <div className="ri-swatch-row" role="radiogroup" aria-label="Wood finish">
        {TEXTURE_PRESETS.map((preset) => (
          <button
            key={preset.id}
            id={`finish-swatch-${preset.id}`}
            type="button"
            disabled={disabled}
            aria-label={preset.shortLabel}
            aria-checked={activeId === preset.id}
            role="radio"
            className={`ri-swatch-btn swatch-${preset.id} ${
              activeId === preset.id ? 'is-selected' : ''
            }`}
            onClick={() => onSelect(preset.id)}
            title={`${preset.shortLabel} — ${preset.description}`}
          />
        ))}
      </div>
    </section>
  );
}

export function RightInspector({ store }: RightInspectorProps) {
  const {
    project,
    activeStage,
    activePlane,
    selectedParts,
    hoveredPartId,
    selectPart,
    setSelectedIds,
    setHoveredPartId,
    setDefaultTexture,
    updateParts,
    togglePartLock,
    togglePartVisibility,
    dropSelectedToFloor,
    applyTextureToSelected,
    splitSelectedIntoSlices,
    hollowSelectedLump,
    arraySelected,
    snapSelectedInThirdAxis,
    reflectSelected,
    mirrorCopySelected,
    rotateSelected90,
    duplicateSelected,
    deleteSelectedParts,
  } = store;

  const [highlightAxis, setHighlightAxis] = useState<'x' | 'y' | 'z' | null>(null);
  const [coordsOpen, setCoordsOpen] = useState(false);
  const [activeBuilder, setActiveBuilder] = useState<'array' | 'hollow' | null>(null);

  // Repeat Array builder draft state
  const [arrayAxis, setArrayAxis] = useState<'u' | 'v' | 'w'>('u');
  const [arrayCount, setArrayCount] = useState<number>(3);
  const [arrayGapDraft, setArrayGapDraft] = useState<string>(() =>
    formatLength(20, project.unit, false)
  );

  // Hollow 6-face carcass builder state
  const [hollowFaces, setHollowFaces] = useState({
    top: true,
    bottom: true,
    left: true,
    right: true,
    back: true,
    front: false,
  });
  const [hollowThicknessDraft, setHollowThicknessDraft] = useState(() =>
    formatLength(project.defaultThicknessMm, project.unit, false)
  );

  const scrubRef = useRef<{
    key: 'width' | 'height' | 'depth';
    startX: number;
    origMm: number;
  } | null>(null);

  useEffect(() => {
    setHollowThicknessDraft(
      formatLength(project.defaultThicknessMm, project.unit, false)
    );
  }, [project.defaultThicknessMm, project.unit]);

  const planeMeta = PLANE_META[activePlane];
  const visibleStageParts = activeStage.parts.filter((p) => p.visible !== false);

  // 0 PIECES SELECTED
  if (selectedParts.length === 0) {
    const overall = computeAssemblyBounds(visibleStageParts);
    const activeDefault = TEXTURE_PRESETS.find(
      (p) => p.id === project.defaultTexture
    );

    return (
      <aside className="right-inspector" aria-label="Workbench overview">
        <section className="ri-section">
          <div className="ri-sec-head">
            <span className="ri-sec-title">Default Finish</span>
            <span className="ri-sec-meta">
              {activeDefault?.shortLabel ?? 'Oak'}
            </span>
          </div>
          <div className="ri-swatch-row" role="radiogroup" aria-label="Default finish">
            {TEXTURE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                id={`default-finish-${preset.id}`}
                type="button"
                role="radio"
                aria-checked={project.defaultTexture === preset.id}
                aria-label={preset.shortLabel}
                className={`ri-swatch-btn swatch-${preset.id} ${
                  project.defaultTexture === preset.id ? 'is-selected' : ''
                }`}
                onClick={() => setDefaultTexture(preset.id)}
                title={`${preset.shortLabel} — ${preset.description}`}
              />
            ))}
          </div>
        </section>

        <section className="ri-section ri-pieces-section">
          <div className="ri-sec-head">
            <span className="ri-sec-title">
              Pieces ({activeStage.parts.length})
            </span>
            {overall && (
              <span
                className="ri-bounds-badge"
                title="Overall Assembly Width × Height × Depth"
              >
                {formatLength(overall.width, project.unit, false)}×
                {formatLength(overall.height, project.unit, false)}×
                {formatLength(overall.depth, project.unit)}
              </span>
            )}
          </div>

          {activeStage.parts.length === 0 ? (
            <p className="ri-empty-state">
              Pick <strong>Board</strong> or <strong>Shape</strong> on the left
              and drag on the paper to sketch.
            </p>
          ) : (
            <ul className="ri-parts-list">
              {activeStage.parts.map((p) => {
                const hidden = p.visible === false;
                const isHovered = hoveredPartId === p.id;
                return (
                  <li
                    key={p.id}
                    className={`ri-part-item ${hidden ? 'is-hidden' : ''} ${
                      isHovered ? 'is-hovered' : ''
                    }`}
                    onMouseEnter={() => setHoveredPartId(p.id)}
                    onMouseLeave={() =>
                      setHoveredPartId(hoveredPartId === p.id ? null : hoveredPartId)
                    }
                  >
                    <button
                      type="button"
                      className="ri-part-select"
                      onClick={(e) =>
                        selectPart(p.id, e.shiftKey || e.metaKey || e.ctrlKey)
                      }
                    >
                      <span className={`ri-part-dot swatch-${p.texture}`} />
                      <span className="ri-part-name">{p.name}</span>
                      <span className="ri-part-dims">
                        {formatLength(p.width, project.unit, false)}×
                        {formatLength(p.height, project.unit, false)}×
                        {formatLength(p.depth, project.unit, false)}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="ri-part-eye"
                      onClick={() => togglePartVisibility(p.id)}
                      aria-label={hidden ? `Show ${p.name}` : `Hide ${p.name}`}
                      title={hidden ? 'Show piece' : 'Hide piece'}
                    >
                      {hidden ? <EyeOff size={13} /> : <Eye size={13} />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </aside>
    );
  }

  // MULTIPLE PIECES SELECTED
  if (selectedParts.length > 1) {
    const bounds = computeAssemblyBounds(selectedParts);
    const sharedTex = selectedParts.every(
      (p) => p.texture === selectedParts[0].texture
    )
      ? selectedParts[0].texture
      : null;

    return (
      <aside className="right-inspector" aria-label="Selected pieces">
        <div className="ri-top-bar">
          <strong className="ri-multi-title">
            {selectedParts.length} pieces
          </strong>
          <button
            type="button"
            className="ri-text-btn"
            onClick={() => setSelectedIds([])}
          >
            Clear
          </button>
        </div>

        {bounds && (
          <section className="ri-section">
            <div className="ri-sec-head">
              <span className="ri-sec-title">Group Envelope</span>
              <span className="ri-sec-meta">{project.unit}</span>
            </div>
            <div className="ri-xyz-grid">
              <div className="ri-readout-pill">
                <span className="axis-pill axis-x">W</span>
                <span>{formatLength(bounds.width, project.unit, false)}</span>
              </div>
              <div className="ri-readout-pill">
                <span className="axis-pill axis-y">H</span>
                <span>{formatLength(bounds.height, project.unit, false)}</span>
              </div>
              <div className="ri-readout-pill">
                <span className="axis-pill axis-z">D</span>
                <span>{formatLength(bounds.depth, project.unit, false)}</span>
              </div>
            </div>
          </section>
        )}

        {/* Into-Screen Placement for Group */}
        <section className="ri-section">
          <div className="ri-sec-head">
            <span className="ri-sec-title">
              Snap in {planeMeta.wShort}
            </span>
          </div>
          <div className="ri-snap3d-row">
            <button
              type="button"
              className="ri-snap3d-btn"
              onClick={() => snapSelectedInThirdAxis('near')}
            >
              {planeMeta.wNearLabel}
            </button>
            <button
              type="button"
              className="ri-snap3d-btn"
              onClick={() => snapSelectedInThirdAxis('center')}
            >
              {planeMeta.wMidLabel}
            </button>
            <button
              type="button"
              className="ri-snap3d-btn"
              onClick={() => snapSelectedInThirdAxis('far')}
            >
              {planeMeta.wFarLabel}
            </button>
          </div>
        </section>

        <FinishSwatches activeId={sharedTex} onSelect={applyTextureToSelected} />

        <section className="ri-section">
          <div className="ri-sec-head">
            <span className="ri-sec-title">Actions</span>
          </div>
          <div className="ri-action-grid">
            <button type="button" className="ri-btn" onClick={duplicateSelected}>
              <CopyPlus size={13} />
              <span>Duplicate</span>
            </button>
            <button
              type="button"
              className="ri-btn"
              onClick={() => mirrorCopySelected('right')}
            >
              <FlipHorizontal2 size={13} />
              <span>Mirror +</span>
            </button>
            <button
              type="button"
              className="ri-btn"
              onClick={() => reflectSelected('horizontal')}
            >
              <FlipHorizontal2 size={13} />
              <span>Flip ↔</span>
            </button>
            <button
              type="button"
              className="ri-btn"
              onClick={() => reflectSelected('vertical')}
            >
              <FlipVertical2 size={13} />
              <span>Flip ↕</span>
            </button>
            <button
              type="button"
              className="ri-btn"
              onClick={dropSelectedToFloor}
            >
              <ArrowDownToLine size={13} />
              <span>Sit on Floor</span>
            </button>
            <button
              type="button"
              className="ri-btn is-danger"
              onClick={deleteSelectedParts}
            >
              <Trash2 size={13} />
              <span>Delete</span>
            </button>
          </div>
        </section>
      </aside>
    );
  }

  // SINGLE PIECE SELECTED
  const part = selectedParts[0];
  const isLocked = Boolean(part.locked);
  const isOffFloor = Math.abs(part.y) >= 0.05;
  const isSolidBlock = part.shape === 'box';

  const dimRows: Array<{
    key: 'width' | 'height' | 'depth';
    axis: 'x' | 'y' | 'z';
    badge: 'W' | 'H' | 'D';
    color: string;
    label: string;
  }> = [
    { key: 'width', axis: 'x', badge: 'W', color: 'axis-x', label: 'Width' },
    { key: 'height', axis: 'y', badge: 'H', color: 'axis-y', label: 'Height' },
    { key: 'depth', axis: 'z', badge: 'D', color: 'axis-z', label: 'Depth' },
  ];

  // Compute where this piece sits along the hidden 3rd axis `w` inside the assembly envelope
  const partB = getPartBounds2D(part, activePlane);
  const allW = visibleStageParts.map((p) => getPartBounds2D(p, activePlane));
  const envMinW = allW.length ? Math.min(...allW.map((b) => b.w)) : partB.w;
  const envMaxW = allW.length
    ? Math.max(...allW.map((b) => b.w + b.wSpan))
    : partB.w + partB.wSpan;
  const envSpanW = Math.max(1, envMaxW - envMinW);
  const thumbLeftPct = Math.max(
    0,
    Math.min(92, ((partB.w - envMinW) / envSpanW) * 100)
  );
  const thumbWidthPct = Math.max(
    8,
    Math.min(100 - thumbLeftPct, (partB.wSpan / envSpanW) * 100)
  );

  const handleScrubStart = (
    e: React.PointerEvent<HTMLSpanElement>,
    key: 'width' | 'height' | 'depth',
    axis: 'x' | 'y' | 'z'
  ) => {
    if (isLocked) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setHighlightAxis(axis);
    scrubRef.current = {
      key,
      startX: e.clientX,
      origMm: part[key],
    };
  };

  const handleScrubMove = (e: React.PointerEvent<HTMLSpanElement>) => {
    const sc = scrubRef.current;
    if (!sc) return;
    const dx = e.clientX - sc.startX;
    const step = project.snapMm > 0 ? project.snapMm : 1;
    const nextMm = Math.max(1, Math.round((sc.origMm + dx * 1.2) / step) * step);
    updateParts([{ ...part, [sc.key]: nextMm }], false);
  };

  const handleScrubEnd = (e: React.PointerEvent<HTMLSpanElement>) => {
    const sc = scrubRef.current;
    if (!sc) return;
    scrubRef.current = null;
    setHighlightAxis(null);
    const dx = e.clientX - sc.startX;
    const step = project.snapMm > 0 ? project.snapMm : 1;
    const nextMm = Math.max(1, Math.round((sc.origMm + dx * 1.2) / step) * step);
    updateParts([{ ...part, [sc.key]: nextMm }], true);
  };

  const runHollowIntoBoards = () => {
    const parsed = parseLengthInput(hollowThicknessDraft, project.unit);
    const boardThicknessMm =
      parsed !== null && parsed >= 1 ? parsed : project.defaultThicknessMm;
    hollowSelectedLump({
      boardThicknessMm,
      includeTop: hollowFaces.top,
      includeBottom: hollowFaces.bottom,
      includeLeft: hollowFaces.left,
      includeRight: hollowFaces.right,
      includeBack: hollowFaces.back,
      includeFront: hollowFaces.front,
    });
    setActiveBuilder(null);
  };

  const runArrayBuilder = () => {
    const gap = parseLengthInput(arrayGapDraft, project.unit) ?? 0;
    arraySelected({
      axis: arrayAxis,
      count: arrayCount,
      spacingMode: 'gap',
      amountMm: gap,
    });
    setActiveBuilder(null);
  };

  const enabledFaceCount = Object.values(hollowFaces).filter(Boolean).length;

  return (
    <aside className="right-inspector" aria-label="Piece inspector">
      {/* Top Row: Name + Lock + Delete */}
      <div className="ri-top-bar">
        <input
          id="inspector-part-name"
          type="text"
          className="ri-name-input"
          value={part.name}
          disabled={isLocked}
          aria-label="Piece name"
          onChange={(e) =>
            updateParts([{ ...part, name: e.target.value }], true)
          }
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
          }}
        />
        <button
          id="inspector-part-lock-btn"
          type="button"
          className={`ri-icon-btn ${isLocked ? 'is-locked' : ''}`}
          onClick={() => togglePartLock(part.id)}
          aria-label={isLocked ? 'Unlock piece' : 'Lock piece'}
          title={isLocked ? 'Unlock piece' : 'Lock piece'}
        >
          {isLocked ? <Lock size={14} /> : <Unlock size={14} />}
        </button>
        <button
          id="inspector-part-delete-btn"
          type="button"
          className="ri-icon-btn is-danger"
          disabled={isLocked}
          onClick={deleteSelectedParts}
          aria-label="Delete piece"
          title="Delete piece (⌫)"
        >
          <Trash2 size={14} />
        </button>
      </div>

      {/* 3D Size (IsoDimensionCube + Scrubbable/Math W×H×D Inputs) */}
      <section className="ri-section">
        <div className="ri-sec-head">
          <span className="ri-sec-title">3D Size</span>
          <span className="ri-sec-meta" title="Supports math like 400-36 or 3/4 in">
            {project.unit}
          </span>
        </div>

        <div className="ri-iso-dim-layout">
          <IsoDimensionCube
            activePlane={activePlane}
            highlightAxis={highlightAxis}
            onSelectAxis={(ax) => {
              const key = ax === 'x' ? 'width' : ax === 'y' ? 'height' : 'depth';
              document.getElementById(`inspector-dim-${key}`)?.focus();
            }}
          />

          <div className="ri-dim-rows">
            {dimRows.map((row) => {
              const role = getPlaneRole(row.axis, activePlane);
              return (
                <div
                  key={row.key}
                  className={`ri-dim-line ${
                    highlightAxis === row.axis ? 'is-hot' : ''
                  }`}
                  onMouseEnter={() => setHighlightAxis(row.axis)}
                  onMouseLeave={() =>
                    setHighlightAxis((curr) =>
                      curr === row.axis && !scrubRef.current ? null : curr
                    )
                  }
                >
                  <span
                    className={`axis-pill is-scrubbable ${row.color}`}
                    title={`Drag ↔ to scrub ${row.label}`}
                    onPointerDown={(e) => handleScrubStart(e, row.key, row.axis)}
                    onPointerMove={handleScrubMove}
                    onPointerUp={handleScrubEnd}
                    onPointerCancel={handleScrubEnd}
                  >
                    {row.badge}
                  </span>
                  <span
                    className={`ri-plane-tag ${
                      role.inView ? 'in-view' : 'into-screen'
                    }`}
                    title={
                      role.inView
                        ? `On current ${planeMeta.shortLabel} sheet`
                        : `Into screen (${planeMeta.wShort})`
                    }
                  >
                    {role.tag}
                  </span>
                  <LengthField
                    id={`inspector-dim-${row.key}`}
                    valueMm={part[row.key]}
                    minMm={1}
                    unit={project.unit}
                    snapMm={project.snapMm}
                    disabled={isLocked}
                    ariaLabel={`${row.label} (${project.unit})`}
                    onFocusChange={(f) =>
                      setHighlightAxis(f ? row.axis : null)
                    }
                    onCommitMm={(val) =>
                      updateParts([{ ...part, [row.key]: val }], true)
                    }
                  />
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Into-Screen Depth Placement Track + 1-Click Flush Snaps + Collapsible XYZ */}
      <section className="ri-section">
        <div className="ri-sec-head">
          <span className="ri-sec-title">
            {planeMeta.wShort} Placement
          </span>
          <div className="ri-head-actions">
            {isOffFloor && !isLocked && (
              <button
                id="inspector-sit-on-floor"
                type="button"
                className="ri-floor-pill"
                onClick={dropSelectedToFloor}
                title="Drop piece onto Floor (Y = 0)"
              >
                <ArrowDownToLine size={10.5} />
                <span>Floor</span>
              </button>
            )}
            <button
              type="button"
              className={`ri-coords-toggle ${coordsOpen ? 'is-open' : ''}`}
              onClick={() => setCoordsOpen((v) => !v)}
              title="Toggle exact X · Y · Z coordinates"
            >
              <span>XYZ</span>
              <ChevronDown size={11} />
            </button>
          </div>
        </div>

        <div
          className="ri-depth-track"
          title={`${planeMeta.wShort}: ${formatLength(
            partB.w,
            project.unit,
            false
          )} → ${formatLength(partB.w + partB.wSpan, project.unit)}`}
        >
          <div
            className="ri-depth-thumb"
            style={{
              left: `${thumbLeftPct}%`,
              width: `${thumbWidthPct}%`,
            }}
          />
        </div>

        <div className="ri-snap3d-row">
          <button
            id="inspector-snap-near"
            type="button"
            disabled={isLocked}
            className="ri-snap3d-btn"
            onClick={() => snapSelectedInThirdAxis('near')}
            title={`Align flush with ${planeMeta.wNearLabel}`}
          >
            {planeMeta.wNearLabel}
          </button>
          <button
            id="inspector-snap-center"
            type="button"
            disabled={isLocked}
            className="ri-snap3d-btn"
            onClick={() => snapSelectedInThirdAxis('center')}
            title={`Center in ${planeMeta.wShort}`}
          >
            {planeMeta.wMidLabel}
          </button>
          <button
            id="inspector-snap-far"
            type="button"
            disabled={isLocked}
            className="ri-snap3d-btn"
            onClick={() => snapSelectedInThirdAxis('far')}
            title={`Align flush with ${planeMeta.wFarLabel}`}
          >
            {planeMeta.wFarLabel}
          </button>
        </div>

        {coordsOpen && (
          <div className="ri-xyz-grid">
            {(['x', 'y', 'z'] as const).map((axis) => (
              <div key={axis} className="ri-xyz-field">
                <label
                  htmlFor={`inspector-pos-${axis}`}
                  className={`ri-xyz-tag axis-${axis}-ink`}
                >
                  {axis.toUpperCase()}
                </label>
                <LengthField
                  id={`inspector-pos-${axis}`}
                  valueMm={part[axis]}
                  unit={project.unit}
                  snapMm={project.snapMm}
                  disabled={isLocked}
                  ariaLabel={`${axis.toUpperCase()} position`}
                  onCommitMm={(val) =>
                    updateParts([{ ...part, [axis]: val }], true)
                  }
                />
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Finish */}
      <FinishSwatches
        activeId={part.texture}
        disabled={isLocked}
        onSelect={applyTextureToSelected}
      />

      {/* Quick Transform & Craft Builders */}
      <section className="ri-section">
        <div className="ri-sec-head">
          <span className="ri-sec-title">Craft &amp; Transform</span>
        </div>

        <div className="ri-action-grid">
          <button
            id="inspector-duplicate"
            type="button"
            className="ri-btn"
            onClick={duplicateSelected}
            title="Duplicate piece (⌘D)"
          >
            <CopyPlus size={13} />
            <span>Duplicate</span>
          </button>
          <button
            id="inspector-mirror-plus"
            type="button"
            className="ri-btn"
            onClick={() => mirrorCopySelected('right')}
            title="Create mirrored twin beside this piece"
          >
            <FlipHorizontal2 size={13} />
            <span>Mirror +</span>
          </button>
          <button
            id="inspector-rotate-90"
            type="button"
            className="ri-btn"
            disabled={isLocked}
            onClick={() => rotateSelected90(true)}
            title="Rotate 90° clockwise in current view"
          >
            <RotateCw size={13} />
            <span>Rotate 90°</span>
          </button>
          <button
            id="inspector-split-in-2"
            type="button"
            className="ri-btn"
            disabled={isLocked}
            onClick={() => splitSelectedIntoSlices('vertical', 2)}
            title="Slice into 2 equal halves"
          >
            <Scissors size={13} />
            <span>Split in 2</span>
          </button>
        </div>

        <div className="ri-builders-row">
          <button
            id="inspector-toggle-array"
            type="button"
            className={`ri-btn ${activeBuilder === 'array' ? 'is-open' : ''}`}
            onClick={() =>
              setActiveBuilder((b) => (b === 'array' ? null : 'array'))
            }
            title="Repeat into evenly spaced slats, shelves, or dowels"
          >
            <Grid2x2Plus size={13} />
            <span>Repeat…</span>
          </button>

          {isSolidBlock && (
            <button
              id="inspector-toggle-hollow"
              type="button"
              disabled={isLocked}
              className={`ri-btn ${activeBuilder === 'hollow' ? 'is-open' : ''}`}
              onClick={() =>
                setActiveBuilder((b) => (b === 'hollow' ? null : 'hollow'))
              }
              title="Convert solid massing block into box/cabinet panels"
            >
              <Box size={13} />
              <span>Hollow Box…</span>
            </button>
          )}
        </div>

        {activeBuilder === 'array' && (
          <div className="ri-builder-drawer">
            <div className="ri-drawer-row">
              <div className="settings-seg">
                {(
                  [
                    { id: 'u', label: `↔ ${planeMeta.uShort}` },
                    { id: 'v', label: `↕ ${planeMeta.vShort}` },
                    { id: 'w', label: `↗ ${planeMeta.wShort}` },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`settings-seg-btn ${
                      arrayAxis === opt.id ? 'is-active' : ''
                    }`}
                    onClick={() => setArrayAxis(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="ri-drawer-row is-split">
              <label className="ri-mini-field">
                <span>Copies</span>
                <input
                  type="number"
                  min={2}
                  max={20}
                  value={arrayCount}
                  onChange={(e) =>
                    setArrayCount(Math.max(2, Math.min(20, Number(e.target.value) || 2)))
                  }
                />
              </label>
              <label className="ri-mini-field">
                <span>Gap ({project.unit})</span>
                <input
                  type="text"
                  value={arrayGapDraft}
                  onChange={(e) => setArrayGapDraft(e.target.value)}
                />
              </label>
            </div>
            <button
              id="inspector-run-array"
              type="button"
              className="ri-hollow-confirm"
              onClick={runArrayBuilder}
            >
              Make {arrayCount} Copies
            </button>
          </div>
        )}

        {activeBuilder === 'hollow' && isSolidBlock && !isLocked && (
          <div className="ri-builder-drawer">
            <div className="ri-face-chips" role="group" aria-label="Panels to include">
              {(
                [
                  ['top', 'Top'],
                  ['bottom', 'Bot'],
                  ['left', 'Left'],
                  ['right', 'Right'],
                  ['back', 'Back'],
                  ['front', 'Front'],
                ] as const
              ).map(([faceKey, label]) => (
                <button
                  key={faceKey}
                  type="button"
                  className={`ri-face-chip ${
                    hollowFaces[faceKey] ? 'is-on' : ''
                  }`}
                  onClick={() =>
                    setHollowFaces((prev) => ({
                      ...prev,
                      [faceKey]: !prev[faceKey],
                    }))
                  }
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="ri-hollow-inline">
              <div className="ri-hollow-thick-wrap">
                <input
                  id="inspector-panel-thickness"
                  type="text"
                  inputMode="decimal"
                  className="ri-hollow-input"
                  value={hollowThicknessDraft}
                  onChange={(e) => setHollowThicknessDraft(e.target.value)}
                  aria-label="Panel thickness"
                />
                <span className="ri-hollow-unit">{project.unit}</span>
              </div>
              <button
                id="inspector-run-hollow"
                type="button"
                disabled={enabledFaceCount === 0}
                className="ri-hollow-confirm"
                onClick={runHollowIntoBoards}
              >
                Split ({enabledFaceCount} Panels)
              </button>
            </div>
          </div>
        )}
      </section>
    </aside>
  );
}

export default RightInspector;
