import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Box,
  Camera,
  CheckCircle2,
  Cuboid,
  FileCode2,
  FileSpreadsheet,
  FolderDown,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  X,
} from 'lucide-react';
import {
  downloadBlob,
  exportProjectJson,
  generateCutListCsv,
  generateSinglePlaneSvg,
  generateThreeViewBlueprintSvg,
  importProjectJsonFile,
  slugifyFilename,
  svgStringToPngBlob,
} from '../io';
import type { ExportModalProps } from '../types/handles';
import { PLANE_META } from '../types/project';

function dataUrlToBlob(dataUrl: string): Blob {
  const commaIndex = dataUrl.indexOf(',');
  if (!dataUrl.startsWith('data:') || commaIndex === -1) {
    throw new Error('Could not decode 3D snapshot image.');
  }
  const header = dataUrl.slice(5, commaIndex);
  const payload = dataUrl.slice(commaIndex + 1);
  const isBase64 = header.includes(';base64');
  const mimeType = header.split(';')[0] || 'image/png';

  if (isBase64) {
    const binary = atob(payload);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType });
  }
  return new Blob([decodeURIComponent(payload)], { type: mimeType });
}

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message.trim() ? err.message : fallback;
}

export function ExportModal({
  isOpen,
  onClose,
  project,
  activeStage,
  activePlane,
  preview3DRef,
  onImportProject,
}: ExportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setStatusMessage(null);
      setErrorMessage(null);
      setBusy(false);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const planeMeta = PLANE_META[activePlane];
  const projectSlug = slugifyFilename(project.title);
  const stageSlug = slugifyFilename(activeStage.name);
  const prefix =
    stageSlug && stageSlug !== 'woodagram-project'
      ? `${projectSlug}-${stageSlug}`
      : projectSlug;
  const visibleCount = activeStage.parts.filter((p) => p.visible !== false).length;

  const ok = (msg: string) => {
    setErrorMessage(null);
    setStatusMessage(msg);
  };
  const fail = (msg: string) => {
    setStatusMessage(null);
    setErrorMessage(msg);
  };

  const require3D = () => {
    const handle = preview3DRef.current;
    if (!handle) throw new Error('3D preview is still loading. Try again in a moment.');
    return handle;
  };

  const handleThreeViewSvg = () => {
    try {
      const svg = generateThreeViewBlueprintSvg(project, activeStage);
      downloadBlob(
        new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }),
        `${prefix}-3-view-blueprint.svg`
      );
      ok('Downloaded 3-View Blueprint (.svg)');
    } catch (err) {
      fail(errorText(err, 'Could not generate 3-view SVG.'));
    }
  };

  const handleThreeViewPng = async () => {
    setBusy(true);
    try {
      const svg = generateThreeViewBlueprintSvg(project, activeStage);
      const png = await svgStringToPngBlob(svg, 1600, 1100);
      downloadBlob(png, `${prefix}-3-view-blueprint.png`);
      ok('Downloaded 3-View Blueprint (.png)');
    } catch (err) {
      fail(errorText(err, 'Could not render 3-view PNG.'));
    } finally {
      setBusy(false);
    }
  };

  const handleCurrentViewSvg = () => {
    try {
      const svg = generateSinglePlaneSvg(
        activeStage.parts,
        activePlane,
        project.unit,
        `${project.title} — ${activeStage.name}`
      );
      downloadBlob(
        new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }),
        `${prefix}-${activePlane}-view.svg`
      );
      ok(`Downloaded ${planeMeta.shortLabel} View (.svg)`);
    } catch (err) {
      fail(errorText(err, 'Could not generate current view SVG.'));
    }
  };

  const handleCutListCsv = () => {
    try {
      const csv = generateCutListCsv(project, activeStage);
      downloadBlob(
        new Blob([csv], { type: 'text/csv;charset=utf-8' }),
        `${prefix}-cut-list.csv`
      );
      ok('Downloaded Cut List (.csv)');
    } catch (err) {
      fail(errorText(err, 'Could not generate CSV cut list.'));
    }
  };

  const handleExportGLB = async () => {
    setBusy(true);
    try {
      const blob = await require3D().exportGLB(prefix);
      downloadBlob(blob, `${prefix}.glb`);
      ok('Downloaded Textured 3D (.glb)');
    } catch (err) {
      fail(errorText(err, 'Could not export GLB model.'));
    } finally {
      setBusy(false);
    }
  };

  const handleExportSTL = () => {
    try {
      downloadBlob(require3D().exportSTL(), `${prefix}.stl`);
      ok('Downloaded 3D Print (.stl)');
    } catch (err) {
      fail(errorText(err, 'Could not export STL mesh.'));
    }
  };

  const handleExportOBJ = () => {
    try {
      downloadBlob(require3D().exportOBJ(), `${prefix}.obj`);
      ok('Downloaded CAD Mesh (.obj)');
    } catch (err) {
      fail(errorText(err, 'Could not export OBJ mesh.'));
    }
  };

  const handle3DSnapshot = async () => {
    setBusy(true);
    try {
      const dataUrl = await require3D().captureScreenshotPng();
      downloadBlob(dataUrlToBlob(dataUrl), `${prefix}-3d.png`);
      ok('Downloaded 3D Snapshot (.png)');
    } catch (err) {
      fail(errorText(err, 'Could not capture 3D snapshot.'));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveJson = () => {
    try {
      exportProjectJson(project);
      ok(`Saved "${project.title}" (.woodagram.json)`);
    } catch (err) {
      fail(errorText(err, 'Could not save project file.'));
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const imported = await importProjectJsonFile(file);
      onImportProject(imported);
      ok(`Opened "${imported.title}"`);
    } catch (err) {
      fail(errorText(err, 'Please select a valid .woodagram.json file.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      id="export-modal-backdrop"
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="export-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="export-dialog-head">
          <div>
            <h2 id="export-modal-title" className="export-dialog-title">
              Save &amp; Export
            </h2>
            <p className="export-dialog-sub">
              {activeStage.name} · {visibleCount}{' '}
              {visibleCount === 1 ? 'piece' : 'pieces'} ({project.unit})
            </p>
          </div>
          <button
            id="export-modal-close-btn"
            type="button"
            className="export-close-btn"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        <div className="export-dialog-body">
          {statusMessage && (
            <div className="export-toast is-ok" role="status">
              <CheckCircle2 size={15} />
              <span>{statusMessage}</span>
            </div>
          )}
          {errorMessage && (
            <div className="export-toast is-err" role="alert">
              <AlertCircle size={15} />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* 2D Drawings */}
          <section className="export-group">
            <h3 className="export-group-title">2D Drawings</h3>
            <div className="export-btn-grid">
              <button
                id="export-3view-svg"
                type="button"
                disabled={busy}
                className="export-item-btn is-featured"
                onClick={handleThreeViewSvg}
              >
                <Layers size={15} />
                <span>3-View Blueprint (.svg)</span>
              </button>
              <button
                id="export-3view-png"
                type="button"
                disabled={busy}
                className="export-item-btn"
                onClick={handleThreeViewPng}
              >
                <ImageIcon size={15} />
                <span>3-View Blueprint (.png)</span>
              </button>
              <button
                id="export-current-svg"
                type="button"
                disabled={busy}
                className="export-item-btn"
                onClick={handleCurrentViewSvg}
              >
                <FileCode2 size={15} />
                <span>Current View (.svg)</span>
              </button>
              <button
                id="export-cutlist-csv"
                type="button"
                disabled={busy}
                className="export-item-btn"
                onClick={handleCutListCsv}
              >
                <FileSpreadsheet size={15} />
                <span>Cut List (.csv)</span>
              </button>
            </div>
          </section>

          {/* 3D Model */}
          <section className="export-group">
            <h3 className="export-group-title">3D Model</h3>
            <div className="export-btn-grid">
              <button
                id="export-3d-glb"
                type="button"
                disabled={busy}
                className="export-item-btn"
                onClick={handleExportGLB}
              >
                <Cuboid size={15} />
                <span>Textured 3D (.glb)</span>
              </button>
              <button
                id="export-3d-stl"
                type="button"
                disabled={busy}
                className="export-item-btn"
                onClick={handleExportSTL}
              >
                <Box size={15} />
                <span>3D Print (.stl)</span>
              </button>
              <button
                id="export-3d-obj"
                type="button"
                disabled={busy}
                className="export-item-btn"
                onClick={handleExportOBJ}
              >
                <Box size={15} />
                <span>CAD Mesh (.obj)</span>
              </button>
              <button
                id="export-3d-png"
                type="button"
                disabled={busy}
                className="export-item-btn"
                onClick={handle3DSnapshot}
              >
                <Camera size={15} />
                <span>3D Snapshot (.png)</span>
              </button>
            </div>
          </section>

          {/* Project File */}
          <section className="export-group">
            <h3 className="export-group-title">Project File</h3>
            <div className="export-btn-grid">
              <button
                id="export-save-json"
                type="button"
                disabled={busy}
                className="export-item-btn"
                onClick={handleSaveJson}
              >
                <FolderDown size={15} />
                <span>Save Project (.json)</span>
              </button>
              <button
                id="export-open-json"
                type="button"
                disabled={busy}
                className="export-item-btn"
                onClick={() => fileInputRef.current?.click()}
              >
                <FolderOpen size={15} />
                <span>Open Project…</span>
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.woodagram.json,application/json"
              className="sr-only"
              onChange={handleFileChange}
            />
          </section>
        </div>
      </div>
    </div>
  );
}

export default ExportModal;
