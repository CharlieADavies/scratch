import { describe, expect, it, vi } from 'vitest';
import type { ProjectStore } from '../../state/useProjectStore';
import type { EditorTool, PlaneId, ViewLayout, WoodPart } from '../../types/project';
import {
  cycleSelectedPartId,
  handleKeyboardControlEvent,
  isEditableElement,
  nudgePartsByKeyboard,
  resolveNudgeStepMm,
  type KeyboardEventLike,
  type UseKeyboardControlsOptions,
} from '../useKeyboardControls';

function makePart(overrides: Partial<WoodPart> = {}): WoodPart {
  return {
    id: 'part-1',
    name: 'Board 1',
    x: 100,
    y: 50,
    z: 20,
    width: 200,
    height: 100,
    depth: 18,
    texture: 'light-wood',
    shape: 'box',
    extrudePlane: 'front',
    visible: true,
    locked: false,
    ...overrides,
  };
}

function makeEvent(overrides: Partial<KeyboardEventLike> = {}): KeyboardEventLike {
  return {
    key: '',
    code: '',
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    target: null,
    preventDefault: vi.fn(),
    ...overrides,
  };
}

interface MockStoreOverrides {
  parts?: WoodPart[];
  selectedIds?: string[];
  clipboard?: WoodPart[];
  activePlane?: PlaneId;
  activeTool?: EditorTool;
  viewLayout?: ViewLayout;
  xrayMode?: boolean;
  snapMm?: number;
}

function createMockOptions(
  storeOverrides: MockStoreOverrides = {},
  optionOverrides: Partial<UseKeyboardControlsOptions> = {}
) {
  const parts = storeOverrides.parts ?? [
    makePart({ id: 'p1', name: 'Left Panel' }),
    makePart({ id: 'p2', name: 'Right Panel', x: 400 }),
  ];
  const selectedIds = storeOverrides.selectedIds ?? [];
  const selectedSet = new Set(selectedIds);
  const selectedParts = parts.filter((p) => selectedSet.has(p.id));

  const mockStore = {
    project: {
      version: 1 as const,
      title: 'Test Project',
      unit: 'mm' as const,
      snapMm: storeOverrides.snapMm ?? 10,
      defaultThicknessMm: 18,
      defaultTexture: 'light-wood' as const,
      activeStageId: 'stage-1',
      stages: [{ id: 'stage-1', name: '1. Main', parts }],
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    activeStage: { id: 'stage-1', name: '1. Main', parts },
    selectedIds,
    selectedParts,
    clipboard: storeOverrides.clipboard ?? [],
    activePlane: storeOverrides.activePlane ?? 'front',
    activeTool: storeOverrides.activeTool ?? 'select',
    viewLayout: storeOverrides.viewLayout ?? 'single',
    xrayMode: storeOverrides.xrayMode ?? false,
    undo: vi.fn(),
    redo: vi.fn(),
    copySelected: vi.fn(),
    pasteClipboard: vi.fn(),
    duplicateSelected: vi.fn(),
    deleteSelectedParts: vi.fn(),
    setSelectedIds: vi.fn(),
    setActivePlane: vi.fn(),
    setActiveTool: vi.fn(),
    setViewLayout: vi.fn(),
    setXrayMode: vi.fn(),
    updateParts: vi.fn(),
    rotateSelected90: vi.fn(),
    reflectSelected: vi.fn(),
    dropSelectedToFloor: vi.fn(),
    togglePartLock: vi.fn(),
  } as unknown as ProjectStore;

  const options: UseKeyboardControlsOptions = {
    store: mockStore,
    isBlockingModalOpen: false,
    shortcutsModalOpen: false,
    previewExpanded: false,
    onOpenExport: vi.fn(),
    onToggleShortcutsModal: vi.fn(),
    onCloseShortcutsModal: vi.fn(),
    onShrinkPreview: vi.fn(),
    ...optionOverrides,
  };

  return { mockStore, options };
}

describe('resolveNudgeStepMm', () => {
  it('uses snapMm by default and falls back to 5 mm when snap is 0', () => {
    expect(resolveNudgeStepMm(10)).toBe(10);
    expect(resolveNudgeStepMm(2)).toBe(2);
    expect(resolveNudgeStepMm(0)).toBe(5);
  });

  it('uses 1 mm fine step when Alt is held', () => {
    expect(resolveNudgeStepMm(10, { altKey: true })).toBe(1);
    expect(resolveNudgeStepMm(0, { altKey: true })).toBe(1);
    expect(resolveNudgeStepMm(10, { altKey: true, shiftKey: true })).toBe(1);
  });

  it('uses coarse step Math.max(25, base * 5) when Shift is held', () => {
    expect(resolveNudgeStepMm(10, { shiftKey: true })).toBe(50);
    expect(resolveNudgeStepMm(2, { shiftKey: true })).toBe(25);
    expect(resolveNudgeStepMm(0, { shiftKey: true })).toBe(25);
  });
});

describe('nudgePartsByKeyboard', () => {
  it('nudges along (u, v, w) in front plane (x, y, z) while skipping locked parts', () => {
    const unlocked = makePart({ id: 'u1', x: 100, y: 50, z: 20 });
    const locked = makePart({ id: 'l1', x: 200, y: 60, z: 30, locked: true });

    const res = nudgePartsByKeyboard([unlocked, locked], 'front', {
      du: 15,
      dv: -5,
      dw: 10,
    });

    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({
      id: 'u1',
      x: 115,
      y: 45,
      z: 30,
      width: 200,
      height: 100,
      depth: 18,
    });
  });

  it('nudges along the correct axes in side plane (u=z, v=y, w=x)', () => {
    const part = makePart({ id: 's1', x: 10, y: 20, z: 30 });
    const [nudged] = nudgePartsByKeyboard([part], 'side', {
      du: 5,
      dv: 10,
      dw: -3,
    });
    expect(nudged).toMatchObject({ x: 7, y: 30, z: 35 });
  });

  it('nudges along the correct axes in top plane (u=x, v=z, w=y)', () => {
    const part = makePart({ id: 't1', x: 10, y: 20, z: 30 });
    const [nudged] = nudgePartsByKeyboard([part], 'top', {
      du: -4,
      dv: 8,
      dw: 12,
    });
    expect(nudged).toMatchObject({ x: 6, y: 32, z: 38 });
  });
});

describe('cycleSelectedPartId', () => {
  const parts = [
    makePart({ id: 'a' }),
    makePart({ id: 'hidden', visible: false }),
    makePart({ id: 'b' }),
    makePart({ id: 'locked', locked: true }),
    makePart({ id: 'c' }),
  ];

  it('selects first visible unlocked part on forward cycle when nothing is selected', () => {
    expect(cycleSelectedPartId(parts, [], 1)).toBe('a');
  });

  it('selects last visible unlocked part on backward cycle when nothing is selected', () => {
    expect(cycleSelectedPartId(parts, [], -1)).toBe('c');
  });

  it('cycles forward and backward skipping hidden and locked parts with wrap-around', () => {
    expect(cycleSelectedPartId(parts, ['a'], 1)).toBe('b');
    expect(cycleSelectedPartId(parts, ['b'], 1)).toBe('c');
    expect(cycleSelectedPartId(parts, ['c'], 1)).toBe('a');

    expect(cycleSelectedPartId(parts, ['a'], -1)).toBe('c');
    expect(cycleSelectedPartId(parts, ['c'], -1)).toBe('b');
    expect(cycleSelectedPartId(parts, ['b'], -1)).toBe('a');
  });

  it('returns null when no eligible parts exist', () => {
    const ineligible = [
      makePart({ id: 'h', visible: false }),
      makePart({ id: 'l', locked: true }),
    ];
    expect(cycleSelectedPartId(ineligible, [], 1)).toBeNull();
  });
});

describe('isEditableElement', () => {
  it('identifies inputs, textareas, selects, and contentEditable elements', () => {
    expect(isEditableElement({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
    expect(isEditableElement({ tagName: 'textarea' } as unknown as EventTarget)).toBe(true);
    expect(isEditableElement({ tagName: 'SELECT' } as unknown as EventTarget)).toBe(true);
    expect(
      isEditableElement({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget)
    ).toBe(true);
    expect(isEditableElement({ tagName: 'DIV' } as unknown as EventTarget)).toBe(false);
    expect(isEditableElement(null)).toBe(false);
  });
});

describe('handleKeyboardControlEvent', () => {
  it('handles File & History shortcuts (Cmd/Ctrl+S, Z, Shift+Z, Y)', () => {
    const { mockStore, options } = createMockOptions();

    handleKeyboardControlEvent(makeEvent({ key: 's', metaKey: true }), options);
    expect(options.onOpenExport).toHaveBeenCalledTimes(1);

    handleKeyboardControlEvent(makeEvent({ key: 'z', ctrlKey: true }), options);
    expect(mockStore.undo).toHaveBeenCalledTimes(1);

    handleKeyboardControlEvent(
      makeEvent({ key: 'Z', metaKey: true, shiftKey: true }),
      options
    );
    expect(mockStore.redo).toHaveBeenCalledTimes(1);

    handleKeyboardControlEvent(makeEvent({ key: 'y', ctrlKey: true }), options);
    expect(mockStore.redo).toHaveBeenCalledTimes(2);
  });

  it('handles Clipboard, Select All, Delete, and Tab cycling', () => {
    const p1 = makePart({ id: 'p1' });
    const p2 = makePart({ id: 'p2' });
    const pLocked = makePart({ id: 'p3', locked: true });
    const { mockStore, options } = createMockOptions({
      parts: [p1, p2, pLocked],
      selectedIds: ['p1'],
      clipboard: [p1],
    });

    handleKeyboardControlEvent(makeEvent({ key: 'c', metaKey: true }), options);
    expect(mockStore.copySelected).toHaveBeenCalledTimes(1);

    handleKeyboardControlEvent(makeEvent({ key: 'v', metaKey: true }), options);
    expect(mockStore.pasteClipboard).toHaveBeenCalledTimes(1);

    handleKeyboardControlEvent(makeEvent({ key: 'd', metaKey: true }), options);
    expect(mockStore.duplicateSelected).toHaveBeenCalledTimes(1);

    handleKeyboardControlEvent(makeEvent({ key: 'a', ctrlKey: true }), options);
    expect(mockStore.setSelectedIds).toHaveBeenCalledWith(['p1', 'p2']);

    handleKeyboardControlEvent(makeEvent({ key: 'Tab' }), options);
    expect(mockStore.setSelectedIds).toHaveBeenCalledWith(['p2']);

    handleKeyboardControlEvent(makeEvent({ key: 'Tab', shiftKey: true }), options);
    expect(mockStore.setSelectedIds).toHaveBeenCalledWith(['p2']);

    handleKeyboardControlEvent(makeEvent({ key: 'Backspace' }), options);
    expect(mockStore.deleteSelectedParts).toHaveBeenCalledTimes(1);
  });

  it('follows Escape priority: shortcuts modal -> expanded preview -> select tool -> clear selection', () => {
    const step1 = createMockOptions(
      { activeTool: 'draw-box', selectedIds: ['p1'] },
      { shortcutsModalOpen: true, previewExpanded: true }
    );
    handleKeyboardControlEvent(makeEvent({ key: 'Escape' }), step1.options);
    expect(step1.options.onCloseShortcutsModal).toHaveBeenCalledTimes(1);
    expect(step1.options.onShrinkPreview).not.toHaveBeenCalled();

    const step2 = createMockOptions(
      { activeTool: 'draw-box', selectedIds: ['p1'] },
      { shortcutsModalOpen: false, previewExpanded: true }
    );
    handleKeyboardControlEvent(makeEvent({ key: 'Escape' }), step2.options);
    expect(step2.options.onShrinkPreview).toHaveBeenCalledTimes(1);
    expect(step2.mockStore.setActiveTool).not.toHaveBeenCalled();

    const step3 = createMockOptions(
      { activeTool: 'draw-box', selectedIds: ['p1'] },
      { shortcutsModalOpen: false, previewExpanded: false }
    );
    handleKeyboardControlEvent(makeEvent({ key: 'Escape' }), step3.options);
    expect(step3.mockStore.setActiveTool).toHaveBeenCalledWith('select');
    expect(step3.mockStore.setSelectedIds).not.toHaveBeenCalled();

    const step4 = createMockOptions(
      { activeTool: 'select', selectedIds: ['p1'] },
      { shortcutsModalOpen: false, previewExpanded: false }
    );
    handleKeyboardControlEvent(makeEvent({ key: 'Escape' }), step4.options);
    expect(step4.mockStore.setSelectedIds).toHaveBeenCalledWith([]);
  });

  it('nudges selected unlocked parts in 2D and along the 3rd axis with default/Alt/Shift steps', () => {
    const p1 = makePart({ id: 'p1', x: 100, y: 50, z: 20 });
    const { mockStore, options } = createMockOptions({
      parts: [p1],
      selectedIds: ['p1'],
      activePlane: 'front',
      snapMm: 10,
    });

    // Default step (10mm) right
    handleKeyboardControlEvent(makeEvent({ key: 'ArrowRight' }), options);
    expect(mockStore.updateParts).toHaveBeenLastCalledWith(
      [expect.objectContaining({ id: 'p1', x: 110, y: 50, z: 20 })],
      true
    );

    // Fine step (1mm) up with Alt
    handleKeyboardControlEvent(
      makeEvent({ key: 'ArrowUp', altKey: true }),
      options
    );
    expect(mockStore.updateParts).toHaveBeenLastCalledWith(
      [expect.objectContaining({ id: 'p1', x: 100, y: 51, z: 20 })],
      true
    );

    // Coarse step (50mm) along 3rd axis (z) with Shift + ]
    handleKeyboardControlEvent(
      makeEvent({ key: '}', code: 'BracketRight', shiftKey: true }),
      options
    );
    expect(mockStore.updateParts).toHaveBeenLastCalledWith(
      [expect.objectContaining({ id: 'p1', x: 100, y: 50, z: 70 })],
      true
    );

    // Fine step (-1mm) along 3rd axis (z) with Alt + [ (macOS code fallback)
    handleKeyboardControlEvent(
      makeEvent({ key: '“', code: 'BracketLeft', altKey: true }),
      options
    );
    expect(mockStore.updateParts).toHaveBeenLastCalledWith(
      [expect.objectContaining({ id: 'p1', x: 100, y: 50, z: 19 })],
      true
    );
  });

  it('handles Quick Part Transforms (Q, Shift+H, Shift+V, G, L) only when parts are selected', () => {
    const p1 = makePart({ id: 'p1', locked: false });
    const { mockStore, options } = createMockOptions({
      parts: [p1],
      selectedIds: ['p1'],
    });

    handleKeyboardControlEvent(makeEvent({ key: 'q' }), options);
    expect(mockStore.rotateSelected90).toHaveBeenCalledWith(true);

    handleKeyboardControlEvent(makeEvent({ key: 'H', shiftKey: true }), options);
    expect(mockStore.reflectSelected).toHaveBeenCalledWith('horizontal');
    expect(mockStore.setActiveTool).not.toHaveBeenCalled();

    handleKeyboardControlEvent(makeEvent({ key: 'V', shiftKey: true }), options);
    expect(mockStore.reflectSelected).toHaveBeenCalledWith('vertical');
    expect(mockStore.setActiveTool).not.toHaveBeenCalled();

    handleKeyboardControlEvent(makeEvent({ key: 'g' }), options);
    expect(mockStore.dropSelectedToFloor).toHaveBeenCalledTimes(1);

    handleKeyboardControlEvent(makeEvent({ key: 'l' }), options);
    expect(mockStore.updateParts).toHaveBeenCalledWith(
      [expect.objectContaining({ id: 'p1', locked: true })],
      true
    );
  });

  it('switches views (1/2/3/4/X), all tools, and toggles help modal (?)', () => {
    const { mockStore, options } = createMockOptions({
      viewLayout: 'single',
      xrayMode: false,
    });

    handleKeyboardControlEvent(makeEvent({ key: '1' }), options);
    expect(mockStore.setActivePlane).toHaveBeenLastCalledWith('front');
    handleKeyboardControlEvent(makeEvent({ key: '2' }), options);
    expect(mockStore.setActivePlane).toHaveBeenLastCalledWith('side');
    handleKeyboardControlEvent(makeEvent({ key: '3' }), options);
    expect(mockStore.setActivePlane).toHaveBeenLastCalledWith('top');
    handleKeyboardControlEvent(makeEvent({ key: '4' }), options);
    expect(mockStore.setViewLayout).toHaveBeenLastCalledWith('quad');
    handleKeyboardControlEvent(makeEvent({ key: 'x' }), options);
    expect(mockStore.setXrayMode).toHaveBeenLastCalledWith(true);

    const toolCases: Array<[string, EditorTool]> = [
      ['v', 'select'],
      ['b', 'draw-box'],
      ['r', 'draw-box'],
      ['w', 'draw-wedge'],
      ['o', 'draw-cylinder'],
      ['k', 'split-saw'],
      ['p', 'split-planks'],
      ['c', 'cut-rect'],
      ['h', 'cut-hole'],
      ['s', 'cut-slot'],
      ['f', 'fillet-corner'],
      ['m', 'measure'],
    ];

    for (const [key, expectedTool] of toolCases) {
      handleKeyboardControlEvent(makeEvent({ key }), options);
      expect(mockStore.setActiveTool).toHaveBeenLastCalledWith(expectedTool);
    }

    handleKeyboardControlEvent(
      makeEvent({ key: '?', code: 'Slash', shiftKey: true }),
      options
    );
    expect(options.onToggleShortcutsModal).toHaveBeenCalledTimes(1);
  });

  it('ignores workspace shortcuts when typing in an input or when a blocking modal is open', () => {
    const { mockStore, options } = createMockOptions();

    const typingHandled = handleKeyboardControlEvent(
      makeEvent({ key: 'k', target: { tagName: 'INPUT' } as unknown as EventTarget }),
      options
    );
    expect(typingHandled).toBe(false);
    expect(mockStore.setActiveTool).not.toHaveBeenCalled();

    const blocked = createMockOptions({}, { isBlockingModalOpen: true });
    expect(
      handleKeyboardControlEvent(makeEvent({ key: 'k' }), blocked.options)
    ).toBe(false);
    expect(blocked.mockStore.setActiveTool).not.toHaveBeenCalled();
  });
});
