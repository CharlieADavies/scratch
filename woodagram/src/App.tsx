import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Preview3DHandle } from './types/handles';
import type { PlaneId } from './types/project';
import { useProjectStore } from './state/useProjectStore';
import { TopToolbar } from './components/TopToolbar';
import { ToolDock } from './components/ToolDock';
import { SelectionBar } from './components/SelectionBar';
import { Canvas2D } from './components/canvas/Canvas2D';
import { Preview3D } from './components/Preview3D';
import { RightInspector } from './components/RightInspector';
import { StageTabsBar } from './components/StageTabsBar';
import { ExportModal } from './components/ExportModal';

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

export default function App() {
  const store = useProjectStore();
  const preview3DRef = useRef<Preview3DHandle | null>(null);

  const [previewExpanded, setPreviewExpanded] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);

  const ghostParts = useMemo(() => {
    if (!store.ghostPreviousStage || !store.previousStage) return undefined;
    return store.previousStage.parts.filter((p) => p.visible !== false);
  }, [store.ghostPreviousStage, store.previousStage]);

  const handleSelectFrom3D = useCallback(
    (partId: string | null, additive: boolean) => {
      if (partId === null) {
        if (!additive) {
          store.setSelectedIds([]);
        }
        return;
      }
      store.selectPart(partId, additive);
    },
    [store]
  );

  // Global keyboard shortcuts (disabled when typing inside inputs or modals)
  useEffect(() => {
    const onKeyDown = (evt: KeyboardEvent) => {
      const mod = evt.metaKey || evt.ctrlKey;

      if (mod && evt.key.toLowerCase() === 's') {
        evt.preventDefault();
        setExportModalOpen(true);
        return;
      }

      if (exportModalOpen) return;
      if (isEditableElement(evt.target)) return;

      const key = evt.key.toLowerCase();

      if (mod && key === 'z') {
        evt.preventDefault();
        if (evt.shiftKey) {
          store.redo();
        } else {
          store.undo();
        }
        return;
      }

      if (mod && key === 'y') {
        evt.preventDefault();
        store.redo();
        return;
      }

      if (mod && key === 'c') {
        if (store.selectedIds.length > 0) {
          evt.preventDefault();
          store.copySelected();
        }
        return;
      }

      if (mod && key === 'v') {
        if (store.clipboard.length > 0) {
          evt.preventDefault();
          store.pasteClipboard();
        }
        return;
      }

      if (mod && key === 'd') {
        if (store.selectedIds.length > 0) {
          evt.preventDefault();
          store.duplicateSelected();
        }
        return;
      }

      if (mod && key === 'a') {
        evt.preventDefault();
        store.setSelectedIds(
          store.activeStage.parts
            .filter((p) => p.visible !== false && !p.locked)
            .map((p) => p.id)
        );
        return;
      }

      if (evt.key === 'Delete' || evt.key === 'Backspace') {
        if (store.selectedIds.length > 0) {
          evt.preventDefault();
          store.deleteSelectedParts();
        }
        return;
      }

      if (evt.key === 'Escape') {
        if (previewExpanded) {
          setPreviewExpanded(false);
          return;
        }
        if (store.activeTool !== 'select') {
          store.setActiveTool('select');
          return;
        }
        if (store.selectedIds.length > 0) {
          store.setSelectedIds([]);
        }
        return;
      }

      if (!mod && !evt.altKey) {
        if (key === '1') {
          store.setActivePlane('front');
        } else if (key === '2') {
          store.setActivePlane('side');
        } else if (key === '3') {
          store.setActivePlane('top');
        } else if (key === '4') {
          store.setViewLayout(store.viewLayout === 'quad' ? 'single' : 'quad');
        } else if (key === 'v') {
          store.setActiveTool('select');
        } else if (key === 'r' || key === 'b') {
          store.setActiveTool('draw-box');
        } else if (key === 'k') {
          store.setActiveTool('split-saw');
        } else if (key === 'p') {
          store.setActiveTool('split-planks');
        } else if (key === 'c') {
          store.setActiveTool('cut-rect');
        } else if (key === 'h') {
          store.setActiveTool('cut-hole');
        } else if (key === 's') {
          store.setActiveTool('cut-slot');
        } else if (key === 'f') {
          store.setActiveTool('fillet-corner');
        } else if (key === 'm') {
          store.setActiveTool('measure');
        } else if (key === 'x') {
          store.setXrayMode(!store.xrayMode);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [exportModalOpen, previewExpanded, store]);

  const fitKey = `${store.project.title}::${store.activeStage.id}::${store.viewLayout}`;

  const renderCanvasPane = (plane: PlaneId, isQuadPane: boolean) => (
    <Canvas2D
      parts={store.activeStage.parts}
      ghostParts={ghostParts}
      plane={plane}
      tool={store.activeTool}
      unit={store.project.unit}
      snapMm={store.project.snapMm}
      defaultThicknessMm={store.project.defaultThicknessMm}
      defaultTexture={store.project.defaultTexture}
      selectedIds={store.selectedIds}
      hoveredPartId={store.hoveredPartId}
      sawKerfMm={store.sawKerfMm}
      drillDiameterMm={store.drillDiameterMm}
      cornerRadiusMm={store.cornerRadiusMm}
      plankCount={store.plankCount}
      xrayMode={store.xrayMode}
      showOverallDims={store.showOverallDims}
      isQuadPane={isQuadPane}
      isActivePane={store.activePlane === plane}
      fitKey={fitKey}
      onActivatePane={() => store.setActivePlane(plane)}
      onSelectIds={store.setSelectedIds}
      onHoverPart={store.setHoveredPartId}
      onAddPart={store.addPart}
      onUpdateParts={store.updateParts}
      onReplacePartWithParts={(targetId, replacements) =>
        store.replacePartWithParts(targetId, replacements)
      }
      onBatchReplaceParts={(batch) => store.batchReplaceParts(batch)}
      onToolChange={store.setActiveTool}
      onToggleXray={() => store.setXrayMode(!store.xrayMode)}
      onToggleOverallDims={() =>
        store.setShowOverallDims(!store.showOverallDims)
      }
    />
  );

  return (
    <div className="woodagram-app" id="woodagram-app">
      <TopToolbar
        store={store}
        onOpenExport={() => setExportModalOpen(true)}
      />

      <div className="app-workspace">
        <main className="workspace-center" aria-label="2D and 3D Craft Workspace">
          <div
            className={`canvas-viewport-container ${
              store.viewLayout === 'quad' ? 'is-quad-layout' : ''
            }`}
            id="canvas-viewport-container"
          >
            <ToolDock store={store} />
            <SelectionBar store={store} />

            {store.viewLayout === 'quad' ? (
              <div className="quad-workbench-grid" id="quad-workbench-grid">
                <div
                  className={`quad-pane ${
                    store.activePlane === 'top' ? 'is-active' : ''
                  }`}
                >
                  {renderCanvasPane('top', true)}
                </div>
                <div className="quad-pane quad-pane-3d">
                  <Preview3D
                    ref={preview3DRef}
                    parts={store.activeStage.parts}
                    ghostParts={ghostParts}
                    selectedIds={store.selectedIds}
                    hoveredPartId={store.hoveredPartId}
                    activePlane={store.activePlane}
                    expanded={false}
                    inQuadPane
                    fitKey={fitKey}
                    onToggleExpand={() => store.setViewLayout('single')}
                    onSelectPart={handleSelectFrom3D}
                    onHoverPart={store.setHoveredPartId}
                  />
                </div>
                <div
                  className={`quad-pane ${
                    store.activePlane === 'front' ? 'is-active' : ''
                  }`}
                >
                  {renderCanvasPane('front', true)}
                </div>
                <div
                  className={`quad-pane ${
                    store.activePlane === 'side' ? 'is-active' : ''
                  }`}
                >
                  {renderCanvasPane('side', true)}
                </div>
              </div>
            ) : (
              <>
                {renderCanvasPane(store.activePlane, false)}

                <Preview3D
                  ref={preview3DRef}
                  parts={store.activeStage.parts}
                  ghostParts={ghostParts}
                  selectedIds={store.selectedIds}
                  hoveredPartId={store.hoveredPartId}
                  activePlane={store.activePlane}
                  expanded={previewExpanded}
                  fitKey={fitKey}
                  onToggleExpand={() => setPreviewExpanded((prev) => !prev)}
                  onSelectPart={handleSelectFrom3D}
                  onHoverPart={store.setHoveredPartId}
                />
              </>
            )}
          </div>

          <StageTabsBar store={store} />
        </main>

        <RightInspector store={store} />
      </div>

      <ExportModal
        isOpen={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        project={store.project}
        activeStage={store.activeStage}
        activePlane={store.activePlane}
        preview3DRef={preview3DRef}
        onImportProject={store.loadProject}
      />
    </div>
  );
}
