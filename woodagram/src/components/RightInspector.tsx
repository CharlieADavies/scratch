import { useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  Box,
  CopyPlus,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  Lock,
  RotateCw,
  Scissors,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  TEXTURE_PRESETS,
  type DisplayUnit,
  type PlaneId,
  type TextureId,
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
    return { inView: false, tag: 'depth' };
  }
  if (plane === 'side') {
    if (axis === 'z') return { inView: true, tag: '↔' };
    if (axis === 'y') return { inView: true, tag: '↕' };
    return { inView: false, tag: 'depth' };
  }
  if (axis === 'x') return { inView: true, tag: '↔' };
  if (axis === 'z') return { inView: true, tag: '↕' };
  return { inView: false, tag: 'depth' };
}

function LengthField({
  id,
  valueMm,
  minMm,
  unit,
  snapMm,
  disabled,
  ariaLabel,
  onCommitMm,
}: {
  id: string;
  valueMm: number;
  minMm?: number;
  unit: DisplayUnit;
  snapMm: number;
  disabled?: boolean;
  ariaLabel: string;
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
        <span className="ri-sec-meta">{activeMeta ? activeMeta.shortLabel : 'Mixed'}</span>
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
    selectPart,
    setSelectedIds,
    setDefaultTexture,
    updateParts,
    togglePartLock,
    togglePartVisibility,
    dropSelectedToFloor,
    applyTextureToSelected,
    splitSelectedIntoSlices,
    hollowSelectedLump,
    reflectSelected,
    mirrorCopySelected,
    rotateSelected90,
    duplicateSelected,
    deleteSelectedParts,
  } = store;

  const [hollowOpen, setHollowOpen] = useState(false);
  const [hollowThicknessDraft, setHollowThicknessDraft] = useState(() =>
    formatLength(project.defaultThicknessMm, project.unit, false)
  );

  useEffect(() => {
    setHollowThicknessDraft(
      formatLength(project.defaultThicknessMm, project.unit, false)
    );
  }, [project.defaultThicknessMm, project.unit]);

  // 0 PIECES SELECTED
  if (selectedParts.length === 0) {
    const visibleParts = activeStage.parts.filter((p) => p.visible !== false);
    const overall = computeAssemblyBounds(visibleParts);
    const activeDefault = TEXTURE_PRESETS.find((p) => p.id === project.defaultTexture);

    return (
      <aside className="right-inspector" aria-label="Workbench overview">
        <section className="ri-section">
          <div className="ri-sec-head">
            <span className="ri-sec-title">Default Finish</span>
            <span className="ri-sec-meta">{activeDefault?.shortLabel ?? 'Oak'}</span>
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
            <span className="ri-sec-title">Pieces ({activeStage.parts.length})</span>
            {overall && (
              <span className="ri-bounds-badge" title="Overall Width × Height × Depth">
                {formatLength(overall.width, project.unit, false)}×
                {formatLength(overall.height, project.unit, false)}×
                {formatLength(overall.depth, project.unit)}
              </span>
            )}
          </div>

          {activeStage.parts.length === 0 ? (
            <p className="ri-empty-state">
              Pick <strong>Board</strong> or <strong>Shape</strong> on the left and drag on the paper to sketch.
            </p>
          ) : (
            <ul className="ri-parts-list">
              {activeStage.parts.map((p) => {
                const hidden = p.visible === false;
                return (
                  <li key={p.id} className={`ri-part-item ${hidden ? 'is-hidden' : ''}`}>
                    <button
                      type="button"
                      className="ri-part-select"
                      onClick={(e) => selectPart(p.id, e.shiftKey || e.metaKey || e.ctrlKey)}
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
    const sharedTex = selectedParts.every((p) => p.texture === selectedParts[0].texture)
      ? selectedParts[0].texture
      : null;

    return (
      <aside className="right-inspector" aria-label="Selected pieces">
        <div className="ri-top-bar">
          <strong className="ri-multi-title">{selectedParts.length} pieces</strong>
          <button type="button" className="ri-text-btn" onClick={() => setSelectedIds([])}>
            Clear
          </button>
        </div>

        {bounds && (
          <section className="ri-section">
            <div className="ri-sec-head">
              <span className="ri-sec-title">Overall Size</span>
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
            <button type="button" className="ri-btn" onClick={() => mirrorCopySelected('right')}>
              <FlipHorizontal2 size={13} />
              <span>Mirror +</span>
            </button>
            <button type="button" className="ri-btn" onClick={() => reflectSelected('horizontal')}>
              <FlipHorizontal2 size={13} />
              <span>Flip ↔</span>
            </button>
            <button type="button" className="ri-btn" onClick={() => reflectSelected('vertical')}>
              <FlipVertical2 size={13} />
              <span>Flip ↕</span>
            </button>
            <button type="button" className="ri-btn" onClick={dropSelectedToFloor}>
              <ArrowDownToLine size={13} />
              <span>Sit on Floor</span>
            </button>
            <button type="button" className="ri-btn is-danger" onClick={deleteSelectedParts}>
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

  const runHollowIntoBoards = () => {
    const parsed = parseLengthInput(hollowThicknessDraft, project.unit);
    const boardThicknessMm =
      parsed !== null && parsed >= 1 ? parsed : project.defaultThicknessMm;
    hollowSelectedLump({
      boardThicknessMm,
      includeTop: true,
      includeBottom: true,
      includeLeft: true,
      includeRight: true,
      includeBack: true,
    });
    setHollowOpen(false);
  };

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
          onChange={(e) => updateParts([{ ...part, name: e.target.value }], true)}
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

      {/* Dimensions (W × H × D) */}
      <section className="ri-section">
        <div className="ri-sec-head">
          <span className="ri-sec-title">Dimensions</span>
          <span className="ri-sec-meta">{project.unit}</span>
        </div>
        <div className="ri-dim-rows">
          {dimRows.map((row) => {
            const role = getPlaneRole(row.axis, activePlane);
            return (
              <div key={row.key} className="ri-dim-line">
                <span className={`axis-pill ${row.color}`}>{row.badge}</span>
                <label htmlFor={`inspector-dim-${row.key}`} className="ri-dim-name">
                  {row.label}
                </label>
                <span
                  className={`ri-plane-tag ${role.inView ? 'in-view' : 'into-screen'}`}
                  title={
                    role.inView
                      ? 'Visible in current 2D view'
                      : 'Thickness into screen in current 2D view'
                  }
                >
                  {role.inView && <span className="ri-view-dot" />}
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
                  onCommitMm={(val) => updateParts([{ ...part, [row.key]: val }], true)}
                />
              </div>
            );
          })}
        </div>
      </section>

      {/* Position (X · Y · Z) */}
      <section className="ri-section">
        <div className="ri-sec-head">
          <span className="ri-sec-title">Position</span>
          {isOffFloor && !isLocked && (
            <button
              id="inspector-sit-on-floor"
              type="button"
              className="ri-floor-pill"
              onClick={dropSelectedToFloor}
              title="Drop piece to Floor (Y = 0)"
            >
              <ArrowDownToLine size={11} />
              <span>Floor</span>
            </button>
          )}
        </div>
        <div className="ri-xyz-grid">
          {(['x', 'y', 'z'] as const).map((axis) => (
            <div key={axis} className="ri-xyz-field">
              <label htmlFor={`inspector-pos-${axis}`} className={`ri-xyz-tag axis-${axis}-ink`}>
                {axis.toUpperCase()}
              </label>
              <LengthField
                id={`inspector-pos-${axis}`}
                valueMm={part[axis]}
                unit={project.unit}
                snapMm={project.snapMm}
                disabled={isLocked}
                ariaLabel={`${axis.toUpperCase()} position`}
                onCommitMm={(val) => updateParts([{ ...part, [axis]: val }], true)}
              />
            </div>
          ))}
        </div>
      </section>

      {/* Finish */}
      <FinishSwatches
        activeId={part.texture}
        disabled={isLocked}
        onSelect={applyTextureToSelected}
      />

      {/* Actions */}
      <section className="ri-section">
        <div className="ri-sec-head">
          <span className="ri-sec-title">Actions</span>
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
            id="inspector-flip-h"
            type="button"
            className="ri-btn"
            disabled={isLocked}
            onClick={() => reflectSelected('horizontal')}
            title="Flip horizontally in current view"
          >
            <FlipHorizontal2 size={13} />
            <span>Flip ↔</span>
          </button>
          <button
            id="inspector-flip-v"
            type="button"
            className="ri-btn"
            disabled={isLocked}
            onClick={() => reflectSelected('vertical')}
            title="Flip vertically in current view"
          >
            <FlipVertical2 size={13} />
            <span>Flip ↕</span>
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

        {isSolidBlock && (
          <div className="ri-hollow-block">
            <button
              id="inspector-toggle-hollow"
              type="button"
              disabled={isLocked}
              className={`ri-btn ri-hollow-trigger ${hollowOpen ? 'is-open' : ''}`}
              onClick={() => setHollowOpen((v) => !v)}
            >
              <Box size={13} />
              <span>Hollow Block into Panels…</span>
            </button>

            {hollowOpen && !isLocked && (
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
                  className="ri-hollow-confirm"
                  onClick={runHollowIntoBoards}
                >
                  Break into 5 Boards
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </aside>
  );
}

export default RightInspector;
