import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Preview3DHandle } from './types/handles';
import type { PlaneId } from './types/project';
import { useProjectStore } from './state/useProjectStore';
import { useKeyboardControls } from './hooks/useKeyboardControls';
import { decodeProjectFromUrlHash, readShareHashFromWindow } from './io';
import { TopToolbar } from './components/TopToolbar';
import { ToolDock } from './components/ToolDock';
import { SelectionBar } from './components/SelectionBar';
import { Canvas2D } from './components/canvas/Canvas2D';
import { Preview3D } from './components/Preview3D';
import { RightInspector } from './components/RightInspector';
import { StageTabsBar } from './components/StageTabsBar';
import { ExportModal } from './components/ExportModal';
import { ShareModal } from './components/ShareModal';
import { KeyboardShortcutsModal } from './components/KeyboardShortcutsModal';

export default function App() {
  const store = useProjectStore();
  const preview3DRef = useRef<Preview3DHandle | null>(null);
  const loadProjectRef = useRef(store.loadProject);
  loadProjectRef.current = store.loadProject;

  const [previewExpanded, setPreviewExpanded] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState(false);
  const [sharedToast, setSharedToast] = useState<string | null>(null);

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

  // Hydrate shared project from compressed URL hash (#w=...) on initial load & hashchange
  useEffect(() => {
    let cancelled = false;
    const tryLoadFromHash = async () => {
      const hash = readShareHashFromWindow();
      if (!hash) return;
      const decoded = await decodeProjectFromUrlHash(hash);
      if (cancelled || !decoded) return;
      loadProjectRef.current(decoded);
      setSharedToast(`Loaded “${decoded.title}” from shared link`);
    };

    void tryLoadFromHash();
    const onHashChange = () => {
      void tryLoadFromHash();
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      cancelled = true;
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  // Auto-dismiss shared link toast after 5s
  useEffect(() => {
    if (!sharedToast) return;
    const timer = window.setTimeout(() => setSharedToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [sharedToast]);

  // Ergonomic global keyboard controls (2D+3D nudging, Tab cycling, tools, transforms, ?)
  useKeyboardControls({
    store,
    isBlockingModalOpen: exportModalOpen || shareModalOpen,
    shortcutsModalOpen,
    previewExpanded,
    onOpenExport: () => setExportModalOpen(true),
    onToggleShortcutsModal: () => setShortcutsModalOpen((prev) => !prev),
    onCloseShortcutsModal: () => setShortcutsModalOpen(false),
    onShrinkPreview: () => setPreviewExpanded(false),
  });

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
        onOpenShare={() => setShareModalOpen(true)}
        onOpenShortcuts={() => setShortcutsModalOpen(true)}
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

            {sharedToast && (
              <div
                id="shared-link-toast"
                className="shared-link-toast"
                role="status"
                aria-live="polite"
              >
                <span>{sharedToast}</span>
                <button
                  type="button"
                  className="shared-link-toast-close"
                  onClick={() => setSharedToast(null)}
                  aria-label="Dismiss notification"
                >
                  ×
                </button>
              </div>
            )}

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

      <ShareModal
        isOpen={shareModalOpen}
        onClose={() => setShareModalOpen(false)}
        project={store.project}
      />

      <KeyboardShortcutsModal
        isOpen={shortcutsModalOpen}
        onClose={() => setShortcutsModalOpen(false)}
      />
    </div>
  );
}
