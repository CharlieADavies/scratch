import { useEffect, useRef } from 'react';
import { getPartBounds2D, setPartBounds2D } from '../engine/geometry';
import type { ProjectStore } from '../state/useProjectStore';
import type { EditorTool, PlaneId, WoodPart } from '../types/project';

export interface UseKeyboardControlsOptions {
  store: ProjectStore;
  /** Whether a blocking modal (such as Export or Share) is currently open. */
  isBlockingModalOpen: boolean;
  /** Whether the Keyboard Shortcuts modal is currently open. */
  shortcutsModalOpen: boolean;
  /** Whether the 3D preview pane is currently expanded. */
  previewExpanded: boolean;
  /** Opens the Export modal (Cmd/Ctrl + S). */
  onOpenExport: () => void;
  /** Toggles the Keyboard Shortcuts modal (? / Shift + /). */
  onToggleShortcutsModal: () => void;
  /** Closes the Keyboard Shortcuts modal (Escape). Defaults to onToggleShortcutsModal. */
  onCloseShortcutsModal?: () => void;
  /** Shrinks the expanded 3D preview (Escape). */
  onShrinkPreview: () => void;
}

export interface KeyboardEventLike {
  key: string;
  code?: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  target: EventTarget | null;
  preventDefault: () => void;
}

export interface NudgeDelta3D {
  du?: number;
  dv?: number;
  dw?: number;
}

const TOOL_SHORTCUTS: Record<string, EditorTool> = {
  v: 'select',
  b: 'draw-box',
  r: 'draw-box',
  w: 'draw-wedge',
  o: 'draw-cylinder',
  k: 'split-saw',
  p: 'split-planks',
  c: 'cut-rect',
  h: 'cut-hole',
  s: 'cut-slot',
  f: 'fillet-corner',
  m: 'measure',
};

function roundCoord(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Returns true if the event target is a form control or contentEditable region
 * where keyboard shortcuts should not intercept typing.
 */
export function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; isContentEditable?: boolean };
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    Boolean(el.isContentEditable)
  );
}

/**
 * Computes the nudge step in mm from the project's snap increment and modifier keys:
 * - Default: `snapMm > 0 ? snapMm : 5`
 * - Alt: fine `1 mm`
 * - Shift: coarse `Math.max(25, base * 5)`
 */
export function resolveNudgeStepMm(
  snapMm: number,
  modifiers: { altKey?: boolean; shiftKey?: boolean } = {}
): number {
  const base = snapMm > 0 ? snapMm : 5;
  if (modifiers.altKey) {
    return 1;
  }
  if (modifiers.shiftKey) {
    return Math.max(25, base * 5);
  }
  return base;
}

/**
 * Nudges all unlocked parts in `parts` along the active plane's `(u, v)` axes
 * and/or its perpendicular 3rd axis (`w`). Locked parts are skipped.
 */
export function nudgePartsByKeyboard(
  parts: readonly WoodPart[],
  plane: PlaneId,
  delta: NudgeDelta3D
): WoodPart[] {
  const du = delta.du ?? 0;
  const dv = delta.dv ?? 0;
  const dw = delta.dw ?? 0;

  const unlocked = parts.filter((p) => !p.locked);
  if (unlocked.length === 0) return [];
  if (du === 0 && dv === 0 && dw === 0) return unlocked;

  return unlocked.map((part) => {
    const b = getPartBounds2D(part, plane);
    return setPartBounds2D(part, plane, {
      u: roundCoord(b.u + du),
      v: roundCoord(b.v + dv),
      w: roundCoord(b.w + dw),
    });
  });
}

/**
 * Cycles selection forward (`direction = 1`) or backward (`direction = -1`)
 * through visible, unlocked parts in `parts`. Returns `null` when no eligible
 * parts exist.
 */
export function cycleSelectedPartId(
  parts: readonly WoodPart[],
  currentSelectedIds: readonly string[],
  direction: 1 | -1
): string | null {
  const eligible = parts.filter((p) => p.visible !== false && !p.locked);
  if (eligible.length === 0) return null;

  let currentIndex = -1;
  for (let i = currentSelectedIds.length - 1; i >= 0; i -= 1) {
    const idx = eligible.findIndex((p) => p.id === currentSelectedIds[i]);
    if (idx >= 0) {
      currentIndex = idx;
      break;
    }
  }

  if (currentIndex < 0) {
    return direction === 1
      ? eligible[0].id
      : eligible[eligible.length - 1].id;
  }

  const nextIndex = (currentIndex + direction + eligible.length) % eligible.length;
  return eligible[nextIndex].id;
}

/**
 * Pure dispatcher for global keyboard controls. Returns `true` if the event
 * triggered a Woodagram action.
 */
export function handleKeyboardControlEvent(
  evt: KeyboardEventLike,
  options: UseKeyboardControlsOptions
): boolean {
  const {
    store,
    isBlockingModalOpen,
    shortcutsModalOpen,
    previewExpanded,
    onOpenExport,
    onToggleShortcutsModal,
    onCloseShortcutsModal,
    onShrinkPreview,
  } = options;

  const mod = evt.metaKey || evt.ctrlKey;
  const key = evt.key.toLowerCase();
  const code = evt.code ?? '';

  // Cmd/Ctrl + S: always open Export modal (prevents browser Save Page dialog)
  if (mod && !evt.altKey && key === 's') {
    evt.preventDefault();
    onOpenExport();
    return true;
  }

  if (isBlockingModalOpen) return false;
  if (isEditableElement(evt.target)) return false;

  // Help modal toggle: ? or Shift + /
  const isHelpShortcut =
    !mod && !evt.altKey && (evt.key === '?' || (evt.shiftKey && code === 'Slash'));
  if (isHelpShortcut) {
    evt.preventDefault();
    onToggleShortcutsModal();
    return true;
  }

  // Escape hierarchy: shortcuts modal -> expanded 3D preview -> select tool -> clear selection
  if (evt.key === 'Escape') {
    if (shortcutsModalOpen) {
      evt.preventDefault();
      if (onCloseShortcutsModal) {
        onCloseShortcutsModal();
      } else {
        onToggleShortcutsModal();
      }
      return true;
    }
    if (previewExpanded) {
      evt.preventDefault();
      onShrinkPreview();
      return true;
    }
    if (store.activeTool !== 'select') {
      evt.preventDefault();
      store.setActiveTool('select');
      return true;
    }
    if (store.selectedIds.length > 0) {
      evt.preventDefault();
      store.setSelectedIds([]);
      return true;
    }
    return false;
  }

  // While the shortcuts modal is open, ignore canvas/workspace shortcuts
  if (shortcutsModalOpen) return false;

  // History: Undo / Redo
  if (mod && !evt.altKey && key === 'z') {
    evt.preventDefault();
    if (evt.shiftKey) {
      store.redo();
    } else {
      store.undo();
    }
    return true;
  }

  if (mod && !evt.altKey && !evt.shiftKey && key === 'y') {
    evt.preventDefault();
    store.redo();
    return true;
  }

  // Clipboard & Selection (Cmd/Ctrl + C / V / D / A)
  if (mod && !evt.altKey && !evt.shiftKey) {
    if (key === 'c') {
      if (store.selectedIds.length > 0) {
        evt.preventDefault();
        store.copySelected();
        return true;
      }
      return false;
    }
    if (key === 'v') {
      if (store.clipboard.length > 0) {
        evt.preventDefault();
        store.pasteClipboard();
        return true;
      }
      return false;
    }
    if (key === 'd') {
      if (store.selectedIds.length > 0) {
        evt.preventDefault();
        store.duplicateSelected();
        return true;
      }
      return false;
    }
    if (key === 'a') {
      evt.preventDefault();
      const selectableIds = store.activeStage.parts
        .filter((p) => p.visible !== false && !p.locked)
        .map((p) => p.id);
      store.setSelectedIds(selectableIds);
      return true;
    }
    return false;
  }

  // Delete / Backspace
  if (!mod && !evt.altKey && (evt.key === 'Delete' || evt.key === 'Backspace')) {
    if (store.selectedIds.length > 0) {
      evt.preventDefault();
      store.deleteSelectedParts();
      return true;
    }
    return false;
  }

  // Tab / Shift + Tab: cycle selection through visible unlocked parts
  if (!mod && !evt.altKey && evt.key === 'Tab') {
    const nextId = cycleSelectedPartId(
      store.activeStage.parts,
      store.selectedIds,
      evt.shiftKey ? -1 : 1
    );
    if (nextId !== null) {
      evt.preventDefault();
      store.setSelectedIds([nextId]);
      return true;
    }
    return false;
  }

  // Precision Keyboard Nudging: 2D (Arrows) + 3rd Axis ([ / ])
  if (!mod && store.selectedParts.length > 0) {
    const step = resolveNudgeStepMm(store.project.snapMm, {
      altKey: evt.altKey,
      shiftKey: evt.shiftKey,
    });

    let delta: NudgeDelta3D | null = null;
    if (evt.key === 'ArrowLeft') {
      delta = { du: -step };
    } else if (evt.key === 'ArrowRight') {
      delta = { du: step };
    } else if (evt.key === 'ArrowUp') {
      delta = { dv: step };
    } else if (evt.key === 'ArrowDown') {
      delta = { dv: -step };
    } else if (code === 'BracketLeft' || evt.key === '[') {
      delta = { dw: -step };
    } else if (code === 'BracketRight' || evt.key === ']') {
      delta = { dw: step };
    }

    if (delta !== null) {
      evt.preventDefault();
      const nudged = nudgePartsByKeyboard(
        store.selectedParts,
        store.activePlane,
        delta
      );
      if (nudged.length > 0) {
        store.updateParts(nudged, true);
      }
      return true;
    }
  }

  // Shift-modified quick part transforms (when parts are selected)
  if (!mod && !evt.altKey && evt.shiftKey && store.selectedParts.length > 0) {
    if (key === 'h') {
      evt.preventDefault();
      store.reflectSelected('horizontal');
      return true;
    }
    if (key === 'v') {
      evt.preventDefault();
      store.reflectSelected('vertical');
      return true;
    }
    if (key === 'q') {
      evt.preventDefault();
      store.rotateSelected90(false);
      return true;
    }
  }

  // Plain single-key shortcuts (no Cmd/Ctrl, Alt, or Shift)
  if (!mod && !evt.altKey && !evt.shiftKey) {
    // Quick part transforms (when parts are selected)
    if (store.selectedParts.length > 0) {
      if (key === 'q') {
        evt.preventDefault();
        store.rotateSelected90(true);
        return true;
      }
      if (key === 'g') {
        evt.preventDefault();
        store.dropSelectedToFloor();
        return true;
      }
      if (key === 'l') {
        evt.preventDefault();
        const shouldLock = store.selectedParts.some((p) => !p.locked);
        const toggled = store.selectedParts.map((p) => ({
          ...p,
          locked: shouldLock,
        }));
        store.updateParts(toggled, true);
        return true;
      }
    }

    // Views & Display
    if (key === '1') {
      store.setActivePlane('front');
      return true;
    }
    if (key === '2') {
      store.setActivePlane('side');
      return true;
    }
    if (key === '3') {
      store.setActivePlane('top');
      return true;
    }
    if (key === '4') {
      store.setViewLayout(store.viewLayout === 'quad' ? 'single' : 'quad');
      return true;
    }
    if (key === 'x') {
      store.setXrayMode(!store.xrayMode);
      return true;
    }

    // Tools
    const mappedTool = TOOL_SHORTCUTS[key];
    if (mappedTool) {
      store.setActiveTool(mappedTool);
      return true;
    }
  }

  return false;
}

/**
 * Registers global Woodagram keyboard controls on `window`.
 */
export function useKeyboardControls(options: UseKeyboardControlsOptions): void {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    const onKeyDown = (evt: KeyboardEvent) => {
      handleKeyboardControlEvent(evt, optionsRef.current);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
