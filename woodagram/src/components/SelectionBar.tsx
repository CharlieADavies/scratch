import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  ArrowDownToLine,
  CopyPlus,
  CornerUpRight,
  FlipHorizontal2,
  FlipVertical2,
  RotateCw,
  Trash2,
} from 'lucide-react';
import type { ProjectStore } from '../state/useProjectStore';

export interface SelectionBarProps {
  store: ProjectStore;
}

/**
 * Quiet floating contextual bar that appears at top-center of the canvas ONLY
 * when pieces are selected in `select` mode — keeping the workspace completely
 * free of disabled toolbar buttons when nothing is selected.
 */
export function SelectionBar({ store }: SelectionBarProps) {
  const {
    activeTool,
    selectedParts,
    cornerRadiusMm,
    duplicateSelected,
    mirrorCopySelected,
    reflectSelected,
    rotateSelected90,
    roundAllSelectedCorners,
    alignSelected,
    distributeSelected,
    dropSelectedToFloor,
    deleteSelectedParts,
  } = store;

  if (activeTool !== 'select' || selectedParts.length === 0) {
    return null;
  }

  const count = selectedParts.length;
  const allLocked = selectedParts.every((p) => p.locked);

  if (count >= 2) {
    return (
      <div
        className="selection-floating-bar"
        role="toolbar"
        aria-label="Multi-piece alignment and actions"
      >
        <span className="sfb-count">{count} selected</span>
        <span className="sfb-sep" />

        <button
          type="button"
          className="sfb-btn"
          disabled={allLocked}
          onClick={() => alignSelected('left')}
          title="Align left edges"
        >
          <AlignStartVertical size={13.5} />
        </button>
        <button
          type="button"
          className="sfb-btn"
          disabled={allLocked}
          onClick={() => alignSelected('center')}
          title="Align horizontal centers"
        >
          <AlignCenterVertical size={13.5} />
        </button>
        <button
          type="button"
          className="sfb-btn"
          disabled={allLocked}
          onClick={() => alignSelected('right')}
          title="Align right edges"
        >
          <AlignEndVertical size={13.5} />
        </button>

        <span className="sfb-sep" />

        <button
          type="button"
          className="sfb-btn"
          disabled={allLocked}
          onClick={() => alignSelected('top')}
          title="Align top edges"
        >
          <AlignStartHorizontal size={13.5} />
        </button>
        <button
          type="button"
          className="sfb-btn"
          disabled={allLocked}
          onClick={() => alignSelected('middle')}
          title="Align vertical middles"
        >
          <AlignCenterHorizontal size={13.5} />
        </button>
        <button
          type="button"
          className="sfb-btn"
          disabled={allLocked}
          onClick={() => alignSelected('bottom')}
          title="Align bottom edges"
        >
          <AlignEndHorizontal size={13.5} />
        </button>

        {count >= 3 && (
          <>
            <span className="sfb-sep" />
            <button
              type="button"
              className="sfb-btn sfb-labeled"
              disabled={allLocked}
              onClick={() => distributeSelected('horizontal')}
              title="Space evenly left-to-right (equal clear gaps)"
            >
              <AlignHorizontalSpaceAround size={13.5} />
              <span>Even ↔</span>
            </button>
            <button
              type="button"
              className="sfb-btn sfb-labeled"
              disabled={allLocked}
              onClick={() => distributeSelected('vertical')}
              title="Space evenly bottom-to-top (equal shelf/slat gaps)"
            >
              <AlignVerticalSpaceAround size={13.5} />
              <span>Even ↕</span>
            </button>
          </>
        )}

        <span className="sfb-sep" />

        <button
          type="button"
          className="sfb-btn"
          disabled={allLocked}
          onClick={dropSelectedToFloor}
          title="Drop group onto Floor (Y = 0)"
        >
          <ArrowDownToLine size={13.5} />
        </button>
        <button
          type="button"
          className="sfb-btn"
          onClick={duplicateSelected}
          title="Duplicate group (⌘D)"
        >
          <CopyPlus size={13.5} />
        </button>
        <button
          type="button"
          className="sfb-btn is-danger"
          disabled={allLocked}
          onClick={deleteSelectedParts}
          title="Delete selected (⌫)"
        >
          <Trash2 size={13.5} />
        </button>
      </div>
    );
  }

  // Single piece selected quick bar
  const single = selectedParts[0];
  const isLocked = Boolean(single.locked);

  return (
    <div
      className="selection-floating-bar"
      role="toolbar"
      aria-label="Selected piece quick tools"
    >
      <button
        type="button"
        className="sfb-btn sfb-labeled"
        onClick={duplicateSelected}
        title="Duplicate piece (⌘D)"
      >
        <CopyPlus size={13} />
        <span>Copy</span>
      </button>
      <button
        type="button"
        className="sfb-btn sfb-labeled"
        onClick={() => mirrorCopySelected('right')}
        title="Create mirrored twin beside this piece"
      >
        <FlipHorizontal2 size={13} />
        <span>Mirror+</span>
      </button>

      <span className="sfb-sep" />

      <button
        type="button"
        className="sfb-btn"
        disabled={isLocked}
        onClick={() => reflectSelected('horizontal')}
        title="Flip horizontally"
      >
        <FlipHorizontal2 size={13.5} />
      </button>
      <button
        type="button"
        className="sfb-btn"
        disabled={isLocked}
        onClick={() => reflectSelected('vertical')}
        title="Flip vertically"
      >
        <FlipVertical2 size={13.5} />
      </button>
      <button
        type="button"
        className="sfb-btn"
        disabled={isLocked}
        onClick={() => rotateSelected90(true)}
        title="Rotate 90° in current view"
      >
        <RotateCw size={13.5} />
      </button>

      {single.shape !== 'cylinder' && (
        <button
          type="button"
          className="sfb-btn sfb-labeled"
          disabled={isLocked}
          onClick={() => roundAllSelectedCorners('fillet', cornerRadiusMm)}
          title={`Round all sharp corners (R${cornerRadiusMm}mm)`}
        >
          <CornerUpRight size={13} />
          <span>Round</span>
        </button>
      )}

      <span className="sfb-sep" />

      <button
        type="button"
        className="sfb-btn is-danger"
        disabled={isLocked}
        onClick={deleteSelectedParts}
        title="Delete piece (⌫)"
      >
        <Trash2 size={13.5} />
      </button>
    </div>
  );
}

export default SelectionBar;
