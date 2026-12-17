import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PartReplacementBatchItem } from '../types/handles';
import type {
  DisplayUnit,
  EditorTool,
  PlaneId,
  Point2D,
  ProjectStage,
  TextureId,
  ViewLayout,
  WoodPart,
  WoodagramProject,
} from '../types/project';
import {
  STARTER_TEMPLATES,
  alignPartsInPlane,
  computeAssemblyBounds,
  createDefaultProject,
  createId,
  createPresetShapePart,
  distributePartsInPlane,
  dropPartsToFloor,
  duplicateParts,
  hollowLumpIntoPanels,
  linearArrayParts,
  mirrorCopyPartsInPlane,
  modifyAllPartCorners2D,
  reflectPartsInPlane,
  rotateParts90InPlane,
  snapPartsInThirdAxis,
  splitPartEqualSlices,
} from '../engine';
import {
  loadProjectFromLocalStorage,
  saveProjectToLocalStorage,
} from '../io';

const MAX_HISTORY = 60;

export interface HollowLumpOptions {
  boardThicknessMm: number;
  includeTop: boolean;
  includeBottom: boolean;
  includeLeft: boolean;
  includeRight: boolean;
  includeBack: boolean;
  includeFront?: boolean;
}

export interface ArrayPartsOptions {
  axis: 'u' | 'v' | 'w';
  count: number;
  spacingMode: 'gap' | 'step';
  amountMm: number;
}

interface HistoryState {
  project: WoodagramProject;
  past: WoodagramProject[];
  future: WoodagramProject[];
}

function clonePartWithNewId(part: WoodPart): WoodPart {
  return {
    ...part,
    id: createId('part'),
    points: part.points ? part.points.map((pt) => ({ ...pt })) : undefined,
    holes: part.holes
      ? part.holes.map((ring) => ring.map((pt) => ({ ...pt })))
      : undefined,
  };
}

function clonePartExact(part: WoodPart): WoodPart {
  return {
    ...part,
    points: part.points ? part.points.map((pt) => ({ ...pt })) : undefined,
    holes: part.holes
      ? part.holes.map((ring) => ring.map((pt) => ({ ...pt })))
      : undefined,
  };
}

function buildSmartDuplicatedStageName(
  sourceStage: ProjectStage,
  nextStageNumber: number,
  existingNames: string[]
): string {
  const stripped = sourceStage.name.replace(/^\d+\.\s*/, '').trim();
  const isLumpLike =
    existingNames.length === 1 ||
    /solid|lump|mass|block|outline|rough/i.test(stripped);

  const candidate = isLumpLike
    ? `${nextStageNumber}. Broken into Parts`
    : `${nextStageNumber}. ${stripped} (Copy)`;

  if (!existingNames.includes(candidate)) {
    return candidate;
  }
  return `${nextStageNumber}. ${stripped} (View ${nextStageNumber})`;
}

const DEFAULT_POLYGON_POINTS: Point2D[] = [
  { u: 0, v: 0 },
  { u: 1, v: 0 },
  { u: 1, v: 0.62 },
  { u: 0.5, v: 1 },
  { u: 0, v: 0.62 },
];

export function useProjectStore() {
  const [history, setHistory] = useState<HistoryState>(() => {
    const loaded = loadProjectFromLocalStorage();
    const initial = loaded ?? createDefaultProject();
    return {
      project: initial,
      past: [],
      future: [],
    };
  });

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [clipboard, setClipboard] = useState<WoodPart[]>([]);
  const [activePlane, setActivePlane] = useState<PlaneId>('front');
  const [activeTool, setActiveTool] = useState<EditorTool>('select');
  const [viewLayout, setViewLayout] = useState<ViewLayout>('single');
  const [hoveredPartId, setHoveredPartId] = useState<string | null>(null);
  const [xrayMode, setXrayMode] = useState<boolean>(false);
  const [showOverallDims, setShowOverallDims] = useState<boolean>(true);
  const [ghostPreviousStage, setGhostPreviousStage] = useState<boolean>(false);
  const [sawKerfMm, setSawKerfMm] = useState<number>(0);
  const [drillDiameterMm, setDrillDiameterMmRaw] = useState<number>(32);
  const [cornerRadiusMm, setCornerRadiusMmRaw] = useState<number>(15);
  const [plankCount, setPlankCountRaw] = useState<number>(3);

  const setDrillDiameterMm = useCallback((mm: number) => {
    if (!Number.isFinite(mm)) return;
    setDrillDiameterMmRaw(Math.max(1, Math.round(mm * 100) / 100));
  }, []);

  const setCornerRadiusMm = useCallback((mm: number) => {
    if (!Number.isFinite(mm)) return;
    setCornerRadiusMmRaw(Math.max(0.5, Math.round(mm * 100) / 100));
  }, []);

  const setPlankCount = useCallback((count: number) => {
    if (!Number.isFinite(count)) return;
    setPlankCountRaw(Math.max(2, Math.min(12, Math.round(count))));
  }, []);

  /**
   * Holds the pre-drag project snapshot while transient `updateParts(..., false)`
   * updates stream in during canvas pointer drags, so pointer release commits
   * a single clean Undo entry.
   */
  const transientSnapshotRef = useRef<WoodagramProject | null>(null);
  const pasteCascadeCountRef = useRef<number>(0);

  const { project, past, future } = history;

  // Persist every project state change to browser localStorage
  useEffect(() => {
    saveProjectToLocalStorage(project);
  }, [project]);

  const activeStage = useMemo<ProjectStage>(() => {
    return (
      project.stages.find((s) => s.id === project.activeStageId) ??
      project.stages[0]
    );
  }, [project.stages, project.activeStageId]);

  const previousStage = useMemo<ProjectStage | null>(() => {
    const idx = project.stages.findIndex((s) => s.id === activeStage.id);
    if (idx > 0) {
      return project.stages[idx - 1];
    }
    return null;
  }, [project.stages, activeStage.id]);

  // Keep selectedIds valid for the active stage
  const validSelectedIds = useMemo<string[]>(() => {
    if (selectedIds.length === 0) return selectedIds;
    const partIdSet = new Set(activeStage.parts.map((p) => p.id));
    const filtered = selectedIds.filter((id) => partIdSet.has(id));
    return filtered.length === selectedIds.length ? selectedIds : filtered;
  }, [selectedIds, activeStage.parts]);

  const selectedParts = useMemo<WoodPart[]>(() => {
    if (validSelectedIds.length === 0) return [];
    const selectedSet = new Set(validSelectedIds);
    return activeStage.parts.filter((p) => selectedSet.has(p.id));
  }, [activeStage.parts, validSelectedIds]);

  /** Helper to commit an undoable transformation on `project`. */
  const commitProjectChange = useCallback(
    (updater: (current: WoodagramProject) => WoodagramProject | null) => {
      setHistory((prev) => {
        const baseSnapshot = transientSnapshotRef.current ?? prev.project;
        transientSnapshotRef.current = null;

        const nextProject = updater(prev.project);
        if (!nextProject || nextProject === prev.project) {
          return prev;
        }

        const stamped: WoodagramProject = {
          ...nextProject,
          updatedAt: new Date().toISOString(),
        };

        const nextPast = [...prev.past, baseSnapshot];
        if (nextPast.length > MAX_HISTORY) {
          nextPast.shift();
        }

        return {
          project: stamped,
          past: nextPast,
          future: [],
        };
      });
    },
    []
  );

  /** Helper for non-geometric metadata tweaks that shouldn't pollute 60 undo steps on every keystroke, or settings */
  const updateProjectSettings = useCallback(
    (updater: (current: WoodagramProject) => WoodagramProject) => {
      setHistory((prev) => {
        const nextProject = updater(prev.project);
        if (nextProject === prev.project) return prev;
        return {
          ...prev,
          project: {
            ...nextProject,
            updatedAt: new Date().toISOString(),
          },
        };
      });
    },
    []
  );

  // Selection helpers
  const selectPart = useCallback((id: string | null, additive = false) => {
    if (id === null) {
      setSelectedIds([]);
      return;
    }
    setSelectedIds((prev) => {
      if (!additive) {
        return [id];
      }
      return prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
    });
  }, []);

  // Project-level settings
  const setTitle = useCallback(
    (title: string) => {
      updateProjectSettings((curr) => ({ ...curr, title }));
    },
    [updateProjectSettings]
  );

  const setUnit = useCallback(
    (unit: DisplayUnit) => {
      updateProjectSettings((curr) => ({ ...curr, unit }));
    },
    [updateProjectSettings]
  );

  const setSnapMm = useCallback(
    (snapMm: number) => {
      updateProjectSettings((curr) => ({ ...curr, snapMm: Math.max(0, snapMm) }));
    },
    [updateProjectSettings]
  );

  const setDefaultThicknessMm = useCallback(
    (defaultThicknessMm: number) => {
      const clamped = Math.max(1, Math.round(defaultThicknessMm * 10) / 10);
      updateProjectSettings((curr) => ({ ...curr, defaultThicknessMm: clamped }));
    },
    [updateProjectSettings]
  );

  const setDefaultTexture = useCallback(
    (defaultTexture: TextureId) => {
      updateProjectSettings((curr) => ({ ...curr, defaultTexture }));
    },
    [updateProjectSettings]
  );

  // Stage / View actions
  const setActiveStage = useCallback(
    (stageId: string) => {
      transientSnapshotRef.current = null;
      setSelectedIds([]);
      setHoveredPartId(null);
      updateProjectSettings((curr) => {
        if (!curr.stages.some((s) => s.id === stageId)) return curr;
        return { ...curr, activeStageId: stageId };
      });
    },
    [updateProjectSettings]
  );

  const renumberSequentialStages = (stages: ProjectStage[]): ProjectStage[] => {
    const allNumbered = stages.every((s) => /^\d+\.\s+/.test(s.name));
    if (!allNumbered) return stages;
    return stages.map((s, i) => ({
      ...s,
      name: `${i + 1}. ${s.name.replace(/^\d+\.\s+/, '')}`,
    }));
  };

  const duplicateStage = useCallback(
    (stageId?: string) => {
      let newSelectedIds: string[] = [];
      commitProjectChange((curr) => {
        const targetId = stageId ?? curr.activeStageId;
        const sourceIndex = curr.stages.findIndex((s) => s.id === targetId);
        const sourceStage =
          sourceIndex >= 0 ? curr.stages[sourceIndex] : curr.stages[0];
        if (!sourceStage) return null;

        const insertAt = sourceIndex >= 0 ? sourceIndex + 1 : curr.stages.length;
        const clonedParts = sourceStage.parts.map(clonePartWithNewId);
        const newStageId = createId('stage');
        const newName = buildSmartDuplicatedStageName(
          sourceStage,
          insertAt + 1,
          curr.stages.map((s) => s.name)
        );

        const newStage: ProjectStage = {
          id: newStageId,
          name: newName,
          description: `Duplicated from ${sourceStage.name}`,
          parts: clonedParts,
        };

        const rawStages = [
          ...curr.stages.slice(0, insertAt),
          newStage,
          ...curr.stages.slice(insertAt),
        ];
        const nextStages = renumberSequentialStages(rawStages);

        newSelectedIds = clonedParts.length === 1 ? [clonedParts[0].id] : [];
        return {
          ...curr,
          stages: nextStages,
          activeStageId: newStageId,
        };
      });
      setSelectedIds(newSelectedIds);
      setHoveredPartId(null);
      setGhostPreviousStage(true);
    },
    [commitProjectChange]
  );

  const addEmptyStage = useCallback(() => {
    commitProjectChange((curr) => {
      const newStageId = createId('stage');
      const nextNum = curr.stages.length + 1;
      const newStage: ProjectStage = {
        id: newStageId,
        name: `${nextNum}. Empty View`,
        description: 'Fresh workbench view',
        parts: [],
      };
      return {
        ...curr,
        stages: renumberSequentialStages([...curr.stages, newStage]),
        activeStageId: newStageId,
      };
    });
    setSelectedIds([]);
    setHoveredPartId(null);
  }, [commitProjectChange]);

  const renameStage = useCallback(
    (stageId: string, name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      commitProjectChange((curr) => ({
        ...curr,
        stages: curr.stages.map((s) =>
          s.id === stageId ? { ...s, name: trimmed } : s
        ),
      }));
    },
    [commitProjectChange]
  );

  const deleteStage = useCallback(
    (stageId: string) => {
      commitProjectChange((curr) => {
        if (curr.stages.length <= 1) return null;
        const idx = curr.stages.findIndex((s) => s.id === stageId);
        if (idx < 0) return null;
        const nextStages = renumberSequentialStages(
          curr.stages.filter((s) => s.id !== stageId)
        );
        let nextActiveId = curr.activeStageId;
        if (curr.activeStageId === stageId) {
          const fallbackIdx = Math.max(0, idx - 1);
          nextActiveId = nextStages[fallbackIdx].id;
        }
        return {
          ...curr,
          stages: nextStages,
          activeStageId: nextActiveId,
        };
      });
      setSelectedIds([]);
      setHoveredPartId(null);
    },
    [commitProjectChange]
  );

  /** Helper to update parts inside the currently active stage */
  const mapActiveStageParts = (
    curr: WoodagramProject,
    mapper: (parts: WoodPart[]) => WoodPart[]
  ): WoodagramProject => {
    const targetStageId =
      curr.stages.find((s) => s.id === curr.activeStageId)?.id ??
      curr.stages[0].id;
    return {
      ...curr,
      stages: curr.stages.map((stage) =>
        stage.id === targetStageId
          ? { ...stage, parts: mapper(stage.parts) }
          : stage
      ),
    };
  };

  // Part actions (all undoable)
  const addPart = useCallback(
    (part: WoodPart) => {
      commitProjectChange((curr) =>
        mapActiveStageParts(curr, (parts) => [...parts, part])
      );
      setSelectedIds([part.id]);
    },
    [commitProjectChange]
  );

  const updateParts = useCallback(
    (updated: WoodPart[], commitHistory = true) => {
      if (updated.length === 0) return;
      const updateMap = new Map(updated.map((p) => [p.id, p]));

      setHistory((prev) => {
        if (!commitHistory) {
          if (transientSnapshotRef.current === null) {
            transientSnapshotRef.current = prev.project;
          }
          const nextProject = {
            ...mapActiveStageParts(prev.project, (parts) =>
              parts.map((p) => updateMap.get(p.id) ?? p)
            ),
            updatedAt: new Date().toISOString(),
          };
          return {
            ...prev,
            project: nextProject,
          };
        }

        // commitHistory === true
        const baseSnapshot = transientSnapshotRef.current ?? prev.project;
        transientSnapshotRef.current = null;

        const nextProject = {
          ...mapActiveStageParts(prev.project, (parts) =>
            parts.map((p) => updateMap.get(p.id) ?? p)
          ),
          updatedAt: new Date().toISOString(),
        };

        const nextPast = [...prev.past, baseSnapshot];
        if (nextPast.length > MAX_HISTORY) {
          nextPast.shift();
        }

        return {
          project: nextProject,
          past: nextPast,
          future: [],
        };
      });
    },
    []
  );

  const replacePartWithParts = useCallback(
    (targetId: string, replacements: WoodPart[], _actionLabel?: string) => {
      commitProjectChange((curr) =>
        mapActiveStageParts(curr, (parts) => {
          const idx = parts.findIndex((p) => p.id === targetId);
          if (idx < 0) return parts;
          return [
            ...parts.slice(0, idx),
            ...replacements,
            ...parts.slice(idx + 1),
          ];
        })
      );
      setSelectedIds((prev) => {
        const replacementIds = replacements.map((r) => r.id);
        if (prev.includes(targetId)) {
          return [
            ...prev.filter((id) => id !== targetId),
            ...replacementIds,
          ];
        }
        return replacementIds;
      });
    },
    [commitProjectChange]
  );

  const batchReplaceParts = useCallback(
    (batch: PartReplacementBatchItem[], _actionLabel?: string) => {
      if (batch.length === 0) return;

      const batchMap = new Map<string, WoodPart[]>();
      const targetIdSet = new Set<string>();
      const resultingIds: string[] = [];

      for (const item of batch) {
        batchMap.set(item.targetId, item.replacements);
        targetIdSet.add(item.targetId);
        for (const r of item.replacements) {
          resultingIds.push(r.id);
        }
      }

      commitProjectChange((curr) =>
        mapActiveStageParts(curr, (parts) => {
          if (!parts.some((p) => batchMap.has(p.id))) {
            return parts;
          }
          const out: WoodPart[] = [];
          for (const p of parts) {
            const replacements = batchMap.get(p.id);
            if (replacements !== undefined) {
              out.push(...replacements);
            } else {
              out.push(p);
            }
          }
          return out;
        })
      );

      setSelectedIds((prev) => {
        const hadTargetSelected = prev.some((id) => targetIdSet.has(id));
        if (hadTargetSelected) {
          const kept = prev.filter((id) => !targetIdSet.has(id));
          return Array.from(new Set([...kept, ...resultingIds]));
        }
        return Array.from(new Set(resultingIds));
      });
    },
    [commitProjectChange]
  );

  const togglePartVisibility = useCallback(
    (partId: string) => {
      commitProjectChange((curr) =>
        mapActiveStageParts(curr, (parts) =>
          parts.map((p) =>
            p.id === partId ? { ...p, visible: p.visible === false } : p
          )
        )
      );
      setSelectedIds((prev) => prev.filter((id) => id !== partId));
    },
    [commitProjectChange]
  );

  const togglePartLock = useCallback(
    (partId: string) => {
      commitProjectChange((curr) =>
        mapActiveStageParts(curr, (parts) =>
          parts.map((p) => (p.id === partId ? { ...p, locked: !p.locked } : p))
        )
      );
    },
    [commitProjectChange]
  );

  const deleteSelectedParts = useCallback(() => {
    if (validSelectedIds.length === 0) return;
    const selectedSet = new Set(validSelectedIds);
    const unlockedIds = new Set(
      activeStage.parts
        .filter((p) => selectedSet.has(p.id) && !p.locked)
        .map((p) => p.id)
    );
    if (unlockedIds.size === 0) return;

    commitProjectChange((curr) =>
      mapActiveStageParts(curr, (parts) =>
        parts.filter((p) => !unlockedIds.has(p.id))
      )
    );
    setSelectedIds((prev) => prev.filter((id) => !unlockedIds.has(id)));
    setHoveredPartId((prev) => (prev && unlockedIds.has(prev) ? null : prev));
  }, [validSelectedIds, activeStage.parts, commitProjectChange]);

  const copySelected = useCallback(() => {
    if (selectedParts.length === 0) return;
    setClipboard(selectedParts.map(clonePartExact));
    pasteCascadeCountRef.current = 0;
  }, [selectedParts]);

  const pasteClipboard = useCallback(() => {
    if (clipboard.length === 0) return;
    pasteCascadeCountRef.current += 1;
    const step = 24 * pasteCascadeCountRef.current;
    const pasted = duplicateParts(clipboard, { x: step, y: 0, z: step });
    commitProjectChange((curr) =>
      mapActiveStageParts(curr, (parts) => [...parts, ...pasted])
    );
    setSelectedIds(pasted.map((p) => p.id));
  }, [clipboard, commitProjectChange]);

  const duplicateSelected = useCallback(() => {
    if (selectedParts.length === 0) return;
    const clones = duplicateParts(selectedParts, { x: 24, y: 0, z: 24 });
    commitProjectChange((curr) =>
      mapActiveStageParts(curr, (parts) => [...parts, ...clones])
    );
    setSelectedIds(clones.map((p) => p.id));
  }, [selectedParts, commitProjectChange]);

  const reflectSelected = useCallback(
    (axis: 'horizontal' | 'vertical') => {
      const unlocked = selectedParts.filter((p) => !p.locked);
      if (unlocked.length === 0) return;
      const reflected = reflectPartsInPlane(unlocked, activePlane, axis);
      updateParts(reflected, true);
    },
    [selectedParts, activePlane, updateParts]
  );

  const mirrorCopySelected = useCallback(
    (direction: 'left' | 'right' | 'up' | 'down', gapMm = 0) => {
      if (selectedParts.length === 0) return;
      const mirrored = mirrorCopyPartsInPlane(
        selectedParts,
        activePlane,
        direction,
        gapMm
      );
      commitProjectChange((curr) =>
        mapActiveStageParts(curr, (parts) => [...parts, ...mirrored])
      );
      setSelectedIds(mirrored.map((p) => p.id));
    },
    [selectedParts, activePlane, commitProjectChange]
  );

  const rotateSelected90 = useCallback(
    (clockwise = true) => {
      const unlocked = selectedParts.filter((p) => !p.locked);
      if (unlocked.length === 0) return;
      const rotated = rotateParts90InPlane(unlocked, activePlane, clockwise);
      updateParts(rotated, true);
    },
    [selectedParts, activePlane, updateParts]
  );

  const dropSelectedToFloor = useCallback(() => {
    const unlocked = selectedParts.filter((p) => !p.locked);
    if (unlocked.length === 0) return;
    const dropped = dropPartsToFloor(unlocked);
    updateParts(dropped, true);
  }, [selectedParts, updateParts]);

  const applyTextureToSelected = useCallback(
    (texture: TextureId) => {
      const unlocked = selectedParts.filter((p) => !p.locked);
      if (unlocked.length === 0) return;
      const retextured = unlocked.map((p) => ({ ...p, texture }));
      updateParts(retextured, true);
    },
    [selectedParts, updateParts]
  );

  const alignSelected = useCallback(
    (alignment: 'left' | 'center' | 'right' | 'bottom' | 'middle' | 'top') => {
      if (selectedParts.length < 2) return;
      if (!selectedParts.some((p) => !p.locked)) return;
      const aligned = alignPartsInPlane(selectedParts, activePlane, alignment);
      const unlockedAligned = aligned.filter((p) => !p.locked);
      if (unlockedAligned.length === 0) return;
      updateParts(unlockedAligned, true);
    },
    [selectedParts, activePlane, updateParts]
  );

  const distributeSelected = useCallback(
    (axis: 'horizontal' | 'vertical') => {
      const unlocked = selectedParts.filter((p) => !p.locked);
      if (unlocked.length < 3) return;
      const distributed = distributePartsInPlane(unlocked, activePlane, axis);
      updateParts(distributed, true);
    },
    [selectedParts, activePlane, updateParts]
  );

  const arraySelected = useCallback(
    (options: ArrayPartsOptions) => {
      if (selectedParts.length === 0 || options.count < 2) return;
      const arrayed = linearArrayParts(selectedParts, activePlane, options);
      const sourceIds = new Set(selectedParts.map((p) => p.id));
      const newCopies = arrayed.filter((p) => !sourceIds.has(p.id));
      if (newCopies.length === 0) return;

      commitProjectChange((curr) =>
        mapActiveStageParts(curr, (parts) => [...parts, ...newCopies])
      );
      setSelectedIds([
        ...selectedParts.map((p) => p.id),
        ...newCopies.map((p) => p.id),
      ]);
    },
    [selectedParts, activePlane, commitProjectChange]
  );

  const snapSelectedInThirdAxis = useCallback(
    (target: 'near' | 'center' | 'far') => {
      const unlocked = selectedParts.filter((p) => !p.locked);
      if (unlocked.length === 0) return;
      const snapped = snapPartsInThirdAxis(
        unlocked,
        activeStage.parts,
        activePlane,
        target
      );
      updateParts(snapped, true);
    },
    [selectedParts, activeStage.parts, activePlane, updateParts]
  );

  const roundAllSelectedCorners = useCallback(
    (mode: 'fillet' | 'chamfer', radiusMm?: number) => {
      const unlocked = selectedParts.filter((p) => !p.locked);
      if (unlocked.length === 0) return;
      const effectiveRadius = radiusMm ?? cornerRadiusMm;
      const updated = unlocked.map((part) =>
        modifyAllPartCorners2D(part, activePlane, {
          mode,
          radiusMm: effectiveRadius,
        })
      );
      updateParts(updated, true);
    },
    [selectedParts, activePlane, cornerRadiusMm, updateParts]
  );

  const splitSelectedIntoSlices = useCallback(
    (axis: 'horizontal' | 'vertical', count: number, gapMm?: number) => {
      const unlocked = selectedParts.filter((p) => !p.locked);
      if (unlocked.length === 0 || count < 2) return;
      const effectiveGap = gapMm ?? sawKerfMm;

      const replacementsByTarget = new Map<string, WoodPart[]>();
      const nextSelected: string[] = [];

      for (const part of unlocked) {
        const slices = splitPartEqualSlices(
          part,
          activePlane,
          axis,
          count,
          effectiveGap
        );
        replacementsByTarget.set(part.id, slices);
        for (const s of slices) {
          nextSelected.push(s.id);
        }
      }

      commitProjectChange((curr) =>
        mapActiveStageParts(curr, (parts) => {
          const out: WoodPart[] = [];
          for (const p of parts) {
            const rep = replacementsByTarget.get(p.id);
            if (rep) {
              out.push(...rep);
            } else {
              out.push(p);
            }
          }
          return out;
        })
      );
      setSelectedIds(nextSelected);
    },
    [selectedParts, activePlane, sawKerfMm, commitProjectChange]
  );

  const hollowSelectedLump = useCallback(
    (options: HollowLumpOptions) => {
      const unlocked = selectedParts.filter((p) => !p.locked);
      if (unlocked.length === 0) return;

      const replacementsByTarget = new Map<string, WoodPart[]>();
      const nextSelected: string[] = [];

      for (const part of unlocked) {
        const panels = hollowLumpIntoPanels(part, options);
        replacementsByTarget.set(part.id, panels);
        for (const panel of panels) {
          nextSelected.push(panel.id);
        }
      }

      commitProjectChange((curr) =>
        mapActiveStageParts(curr, (parts) => {
          const out: WoodPart[] = [];
          for (const p of parts) {
            const rep = replacementsByTarget.get(p.id);
            if (rep) {
              out.push(...rep);
            } else {
              out.push(p);
            }
          }
          return out;
        })
      );
      setSelectedIds(nextSelected);
    },
    [selectedParts, commitProjectChange]
  );

  /**
   * Quick 1-click insert helper for dropping a preset shape onto the workbench.
   */
  const quickInsertShape = useCallback(
    (
      shapeKind:
        | 'box'
        | 'wedge'
        | 'gable'
        | 'trapezoid'
        | 'arch'
        | 'cylinder'
        | 'polygon'
    ) => {
      const bounds = computeAssemblyBounds(
        activeStage.parts.filter((p) => p.visible !== false)
      );
      const uSpan = shapeKind === 'cylinder' ? 80 : 180;
      const vSpan = shapeKind === 'cylinder' ? 80 : 120;
      const wSpan = project.defaultThicknessMm;

      let u = 0;
      let v = 0;
      const w = 0;

      if (bounds) {
        if (activePlane === 'front') {
          u = bounds.maxX + 30;
          v = 0;
        } else if (activePlane === 'side') {
          u = bounds.maxZ + 30;
          v = 0;
        } else {
          u = bounds.maxX + 30;
          v = bounds.minZ;
        }
      }

      const labelMap: Record<typeof shapeKind, string> = {
        box: 'Board',
        wedge: 'Sloped Wedge',
        gable: 'Gable Board',
        trapezoid: 'Mitred Board',
        arch: 'Arched Board',
        cylinder: 'Round Dowel',
        polygon: 'Custom Piece',
      };

      const count = activeStage.parts.length + 1;
      const created = createPresetShapePart({
        shapeKind,
        plane: activePlane,
        u,
        v,
        uSpan,
        vSpan,
        w,
        wSpan,
        texture: project.defaultTexture,
        name: `${labelMap[shapeKind]} ${count}`,
        points: shapeKind === 'polygon' ? DEFAULT_POLYGON_POINTS : undefined,
      });

      addPart(created);
      setActiveTool('select');
    },
    [
      activeStage.parts,
      activePlane,
      project.defaultThicknessMm,
      project.defaultTexture,
      addPart,
    ]
  );

  const loadProject = useCallback((next: WoodagramProject) => {
    transientSnapshotRef.current = null;
    setHistory({
      project: {
        ...next,
        updatedAt: new Date().toISOString(),
      },
      past: [],
      future: [],
    });
    setSelectedIds([]);
    setHoveredPartId(null);
    setActiveTool('select');
    setGhostPreviousStage(false);
  }, []);

  const loadTemplate = useCallback(
    (templateId: string) => {
      const found = STARTER_TEMPLATES.find((t) => t.id === templateId);
      if (!found) return;
      const next = found.createProject();
      loadProject(next);
    },
    [loadProject]
  );

  const undo = useCallback(() => {
    transientSnapshotRef.current = null;
    setHistory((prev) => {
      if (prev.past.length === 0) return prev;
      const previous = prev.past[prev.past.length - 1];
      const nextPast = prev.past.slice(0, -1);
      return {
        project: previous,
        past: nextPast,
        future: [prev.project, ...prev.future].slice(0, MAX_HISTORY),
      };
    });
  }, []);

  const redo = useCallback(() => {
    transientSnapshotRef.current = null;
    setHistory((prev) => {
      if (prev.future.length === 0) return prev;
      const next = prev.future[0];
      const nextFuture = prev.future.slice(1);
      return {
        project: next,
        past: [...prev.past, prev.project].slice(-MAX_HISTORY),
        future: nextFuture,
      };
    });
  }, []);

  return {
    // State
    project,
    past,
    future,
    selectedIds: validSelectedIds,
    selectedParts,
    clipboard,
    activePlane,
    activeTool,
    viewLayout,
    hoveredPartId,
    xrayMode,
    showOverallDims,
    ghostPreviousStage,
    sawKerfMm,
    drillDiameterMm,
    cornerRadiusMm,
    plankCount,
    activeStage,
    previousStage,
    canUndo: past.length > 0,
    canRedo: future.length > 0,

    // Selection & UI state setters
    setSelectedIds,
    selectPart,
    setTitle,
    setUnit,
    setSnapMm,
    setDefaultThicknessMm,
    setDefaultTexture,
    setActivePlane,
    setActiveTool,
    setViewLayout,
    setHoveredPartId,
    setXrayMode,
    setShowOverallDims,
    setGhostPreviousStage,
    setSawKerfMm,
    setDrillDiameterMm,
    setCornerRadiusMm,
    setPlankCount,

    // Stage / View actions
    setActiveStage,
    duplicateStage,
    addEmptyStage,
    renameStage,
    deleteStage,

    // Part & Craft actions
    addPart,
    updateParts,
    replacePartWithParts,
    batchReplaceParts,
    togglePartVisibility,
    togglePartLock,
    deleteSelectedParts,
    copySelected,
    pasteClipboard,
    duplicateSelected,
    reflectSelected,
    mirrorCopySelected,
    rotateSelected90,
    dropSelectedToFloor,
    applyTextureToSelected,
    alignSelected,
    distributeSelected,
    arraySelected,
    snapSelectedInThirdAxis,
    roundAllSelectedCorners,
    splitSelectedIntoSlices,
    hollowSelectedLump,
    quickInsertShape,

    // Project / History
    loadProject,
    loadTemplate,
    undo,
    redo,
  };
}

export type ProjectStore = ReturnType<typeof useProjectStore>;
