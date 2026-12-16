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
    throw new Error('Could not decode 3D snapshot image data.');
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

function getFriendlyErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  return fallback;
}

const FONT_SANS = "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif";
const FONT_MONO = "'JetBrains Mono', ui-monospace, monospace";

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
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setStatusMessage(null);
      setErrorMessage(null);
      setBusyAction(null);
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const planeMeta = PLANE_META[activePlane];
  const projectSlug = slugifyFilename(project.title);
  const stageSlug = slugifyFilename(activeStage.name);
  const baseFilePrefix =
    stageSlug && stageSlug !== 'woodagram-project'
      ? `${projectSlug}-${stageSlug}`
      : projectSlug;
  const visiblePartsCount = activeStage.parts.filter(
    (p) => p.visible !== false
  ).length;

  const showSuccess = (msg: string) => {
    setErrorMessage(null);
    setStatusMessage(msg);
  };

  const showError = (msg: string) => {
    setStatusMessage(null);
    setErrorMessage(msg);
  };

  const handleDownloadProjectJson = () => {
    try {
      exportProjectJson(project);
      showSuccess(`Saved "${project.title}" (.woodagram.json)!`);
    } catch (err) {
      showError(
        getFriendlyErrorMessage(err, 'Could not save project JSON file.')
      );
    }
  };

  const handleTriggerOpenFile = () => {
    setErrorMessage(null);
    fileInputRef.current?.click();
  };

  const handleFileInputChange = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    // Reset input value so selecting the same file twice triggers onChange reliably
    event.target.value = '';
    if (!file) {
      return;
    }

    setBusyAction('import-json');
    try {
      const imported = await importProjectJsonFile(file);
      onImportProject(imported);
      showSuccess(`Opened project "${imported.title}"!`);
    } catch (err) {
      showError(
        getFriendlyErrorMessage(
          err,
          'Could not open that project file. Please choose a valid .woodagram.json file.'
        )
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportThreeViewSvg = () => {
    try {
      const svg = generateThreeViewBlueprintSvg(project, activeStage);
      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      downloadBlob(blob, `${baseFilePrefix}-3-view-blueprint.svg`);
      showSuccess('Saved Full 3-View Craft Blueprint (.svg)!');
    } catch (err) {
      showError(
        getFriendlyErrorMessage(err, 'Could not generate 3-view SVG blueprint.')
      );
    }
  };

  const handleExportThreeViewPng = async () => {
    setBusyAction('3view-png');
    try {
      const svg = generateThreeViewBlueprintSvg(project, activeStage);
      const pngBlob = await svgStringToPngBlob(svg, 1600, 1100);
      downloadBlob(pngBlob, `${baseFilePrefix}-3-view-blueprint.png`);
      showSuccess('Saved Full 3-View Craft Blueprint (.png)!');
    } catch (err) {
      showError(
        getFriendlyErrorMessage(err, 'Could not render 3-view PNG blueprint.')
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportSinglePlaneSvg = () => {
    try {
      const titleWithStage = `${project.title} — ${activeStage.name}`;
      const svg = generateSinglePlaneSvg(
        activeStage.parts,
        activePlane,
        project.unit,
        titleWithStage
      );
      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      downloadBlob(blob, `${baseFilePrefix}-${activePlane}-view.svg`);
      showSuccess(`Saved ${planeMeta.label} SVG!`);
    } catch (err) {
      showError(
        getFriendlyErrorMessage(
          err,
          `Could not generate ${planeMeta.label} SVG.`
        )
      );
    }
  };

  const handleExportSinglePlanePng = async () => {
    setBusyAction('single-png');
    try {
      const titleWithStage = `${project.title} — ${activeStage.name}`;
      const svg = generateSinglePlaneSvg(
        activeStage.parts,
        activePlane,
        project.unit,
        titleWithStage
      );
      const pngBlob = await svgStringToPngBlob(svg, 1200, 850);
      downloadBlob(pngBlob, `${baseFilePrefix}-${activePlane}-view.png`);
      showSuccess(`Saved ${planeMeta.label} PNG!`);
    } catch (err) {
      showError(
        getFriendlyErrorMessage(
          err,
          `Could not render ${planeMeta.label} PNG.`
        )
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportCutListCsv = () => {
    try {
      const csv = generateCutListCsv(project, activeStage);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      downloadBlob(blob, `${baseFilePrefix}-cut-list.csv`);
      showSuccess('Saved Woodworking Cut List (.csv)!');
    } catch (err) {
      showError(
        getFriendlyErrorMessage(err, 'Could not generate CSV cut list.')
      );
    }
  };

  const require3DHandle = () => {
    const handle = preview3DRef.current;
    if (!handle) {
      throw new Error(
        'The 3D Cartoon View is not ready yet. Make sure 3D preview has loaded and try again.'
      );
    }
    return handle;
  };

  const handleExport3DSnapshot = async () => {
    setBusyAction('3d-png');
    try {
      const handle = require3DHandle();
      const dataUrl = await handle.captureScreenshotPng();
      const blob = dataUrlToBlob(dataUrl);
      downloadBlob(blob, `${baseFilePrefix}-3d-cartoon.png`);
      showSuccess('Saved 3D Cartoon Snapshot (.png)!');
    } catch (err) {
      showError(
        getFriendlyErrorMessage(err, 'Could not capture 3D Cartoon Snapshot.')
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportGLB = async () => {
    setBusyAction('3d-glb');
    try {
      const handle = require3DHandle();
      const blob = await handle.exportGLB(baseFilePrefix);
      downloadBlob(blob, `${baseFilePrefix}.glb`);
      showSuccess('Exported 3D GLB model!');
    } catch (err) {
      showError(
        getFriendlyErrorMessage(err, 'Could not export 3D GLB model.')
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportSTL = () => {
    try {
      const handle = require3DHandle();
      const blob = handle.exportSTL();
      downloadBlob(blob, `${baseFilePrefix}.stl`);
      showSuccess('Exported 3D Printable STL mesh!');
    } catch (err) {
      showError(
        getFriendlyErrorMessage(err, 'Could not export 3D STL mesh.')
      );
    }
  };

  const handleExportOBJ = () => {
    try {
      const handle = require3DHandle();
      const blob = handle.exportOBJ();
      downloadBlob(blob, `${baseFilePrefix}.obj`);
      showSuccess('Exported 3D Wavefront OBJ model!');
    } catch (err) {
      showError(
        getFriendlyErrorMessage(err, 'Could not export 3D OBJ model.')
      );
    }
  };

  const isBusy = busyAction !== null;

  return (
    <div
      id="export-modal-backdrop"
      className="modal-backdrop export-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1200,
        backgroundColor: 'rgba(34, 31, 27, 0.46)',
        backdropFilter: 'blur(2px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
        fontFamily: FONT_SANS,
      }}
    >
      <div
        className="modal-card export-modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '780px',
          maxHeight: '90vh',
          overflowY: 'auto',
          backgroundColor: '#FAF7F0',
          border: '1.5px solid #C8BEAC',
          borderRadius: '14px',
          boxShadow: '0 22px 54px rgba(34, 31, 27, 0.24)',
          color: '#221F1B',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Modal Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: '16px',
            padding: '18px 24px',
            backgroundColor: '#F3EEE3',
            borderBottom: '1px solid #DDD5C7',
          }}
        >
          <div>
            <h2
              id="export-modal-title"
              style={{
                margin: 0,
                fontSize: '20px',
                fontWeight: 800,
                color: '#221F1B',
                letterSpacing: '-0.01em',
              }}
            >
              Save, Open &amp; Export Plans
            </h2>
            <p
              style={{
                margin: '4px 0 0',
                fontSize: '13px',
                color: '#5E584F',
              }}
            >
              Exporting view:{' '}
              <strong style={{ color: '#221F1B' }}>{activeStage.name}</strong>{' '}
              <span style={{ fontFamily: FONT_MONO, fontSize: '12px' }}>
                ({visiblePartsCount} visible{' '}
                {visiblePartsCount === 1 ? 'piece' : 'pieces'} •{' '}
                {project.unit})
              </span>
            </p>
          </div>

          <button
            id="export-modal-close-btn"
            type="button"
            onClick={onClose}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 12px',
              borderRadius: '8px',
              border: '1px solid #C8BEAC',
              backgroundColor: '#FFFFFF',
              color: '#221F1B',
              fontSize: '13px',
              fontWeight: 600,
              fontFamily: FONT_SANS,
              cursor: 'pointer',
            }}
          >
            <X size={15} />
            Close
          </button>
        </div>

        {/* Body */}
        <div
          style={{
            padding: '20px 24px 24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '18px',
          }}
        >
          {/* Status / Toast Banner */}
          {statusMessage && (
            <div
              id="export-modal-status-banner"
              role="status"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '11px 14px',
                borderRadius: '9px',
                backgroundColor: '#EAF5EE',
                border: '1px solid #2F6F4E',
                color: '#1E4D35',
                fontSize: '13.5px',
                fontWeight: 600,
              }}
            >
              <CheckCircle2 size={18} style={{ flexShrink: 0, color: '#2F6F4E' }} />
              <span>{statusMessage}</span>
            </div>
          )}

          {/* Error Banner */}
          {errorMessage && (
            <div
              id="export-modal-error-banner"
              role="alert"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '11px 14px',
                borderRadius: '9px',
                backgroundColor: '#FDF0EE',
                border: '1px solid #A63D2F',
                color: '#862B1F',
                fontSize: '13.5px',
                fontWeight: 600,
              }}
            >
              <AlertCircle size={18} style={{ flexShrink: 0, color: '#A63D2F' }} />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* SECTION 1: Save or Open Project */}
          <section
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid #DDD5C7',
              borderRadius: '11px',
              padding: '16px 18px',
            }}
          >
            <div style={{ marginBottom: '12px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  marginBottom: '4px',
                }}
              >
                <span
                  style={{
                    display: 'inline-block',
                    padding: '2px 7px',
                    borderRadius: '5px',
                    backgroundColor: '#FCEEE7',
                    color: '#C85A28',
                    fontFamily: FONT_MONO,
                    fontSize: '11px',
                    fontWeight: 700,
                  }}
                >
                  1. PROJECT FILE
                </span>
                <h3
                  style={{
                    margin: 0,
                    fontSize: '15.5px',
                    fontWeight: 700,
                    color: '#221F1B',
                  }}
                >
                  Save or Open Project
                </h3>
              </div>
              <p
                style={{
                  margin: 0,
                  fontSize: '13px',
                  color: '#5E584F',
                  lineHeight: 1.45,
                }}
              >
                Save your editable project to your computer, or open a saved
                file. Your work also auto-saves in this browser.
              </p>
            </div>

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '10px',
              }}
            >
              <button
                id="export-project-json-btn"
                type="button"
                disabled={isBusy}
                onClick={handleDownloadProjectJson}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '10px 16px',
                  borderRadius: '8px',
                  border: '1px solid #B04A1D',
                  backgroundColor: '#C85A28',
                  color: '#FFFFFF',
                  fontSize: '13.5px',
                  fontWeight: 700,
                  fontFamily: FONT_SANS,
                  cursor: isBusy ? 'wait' : 'pointer',
                }}
              >
                <FolderDown size={16} />
                Download Project (.woodagram.json)
              </button>

              <button
                id="import-project-json-btn"
                type="button"
                disabled={isBusy}
                onClick={handleTriggerOpenFile}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '10px 16px',
                  borderRadius: '8px',
                  border: '1px solid #C8BEAC',
                  backgroundColor: '#FAF7F0',
                  color: '#221F1B',
                  fontSize: '13.5px',
                  fontWeight: 700,
                  fontFamily: FONT_SANS,
                  cursor: isBusy ? 'wait' : 'pointer',
                }}
              >
                <FolderOpen size={16} style={{ color: '#C85A28' }} />
                {busyAction === 'import-json'
                  ? 'Opening Project...'
                  : 'Open Project File...'}
              </button>

              <input
                ref={fileInputRef}
                id="import-project-file-input"
                type="file"
                accept=".json,.woodagram.json,application/json"
                onChange={handleFileInputChange}
                style={{ display: 'none' }}
              />
            </div>
          </section>

          {/* SECTION 2: 2D Drawings & Printable Plans */}
          <section
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid #DDD5C7',
              borderRadius: '11px',
              padding: '16px 18px',
            }}
          >
            <div style={{ marginBottom: '12px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <span
                  style={{
                    display: 'inline-block',
                    padding: '2px 7px',
                    borderRadius: '5px',
                    backgroundColor: '#E9F0F6',
                    color: '#2B5B84',
                    fontFamily: FONT_MONO,
                    fontSize: '11px',
                    fontWeight: 700,
                  }}
                >
                  2. 2D BLUEPRINTS
                </span>
                <h3
                  style={{
                    margin: 0,
                    fontSize: '15.5px',
                    fontWeight: 700,
                    color: '#221F1B',
                  }}
                >
                  2D Drawings &amp; Printable Plans
                </h3>
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              {/* Row A: Full 3-View Craft Blueprint */}
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  padding: '12px 14px',
                  borderRadius: '9px',
                  backgroundColor: '#FAF7F0',
                  border: '1px solid #E5DEC9',
                }}
              >
                <div style={{ minWidth: '220px', flex: '1 1 240px' }}>
                  <div
                    style={{
                      fontSize: '14px',
                      fontWeight: 700,
                      color: '#221F1B',
                    }}
                  >
                    Full 3-View Craft Blueprint
                  </div>
                  <div
                    style={{
                      fontSize: '12.5px',
                      color: '#5E584F',
                      marginTop: '2px',
                    }}
                  >
                    Front, Side, Top views + Cut List on one printable sheet
                  </div>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  <button
                    id="export-3view-svg-btn"
                    type="button"
                    disabled={isBusy}
                    onClick={handleExportThreeViewSvg}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 12px',
                      borderRadius: '7px',
                      border: '1px solid #2B5B84',
                      backgroundColor: '#2B5B84',
                      color: '#FFFFFF',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      fontFamily: FONT_SANS,
                      cursor: isBusy ? 'wait' : 'pointer',
                    }}
                  >
                    <FileCode2 size={15} />
                    Full 3-View Craft Blueprint (.svg)
                  </button>

                  <button
                    id="export-3view-png-btn"
                    type="button"
                    disabled={isBusy}
                    onClick={handleExportThreeViewPng}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 12px',
                      borderRadius: '7px',
                      border: '1px solid #C8BEAC',
                      backgroundColor: '#FFFFFF',
                      color: '#221F1B',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      fontFamily: FONT_SANS,
                      cursor: isBusy ? 'wait' : 'pointer',
                    }}
                  >
                    <ImageIcon size={15} style={{ color: '#2B5B84' }} />
                    {busyAction === '3view-png'
                      ? 'Rendering PNG...'
                      : 'Full 3-View Craft Blueprint (.png)'}
                  </button>
                </div>
              </div>

              {/* Row B: Current 2D View */}
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  padding: '12px 14px',
                  borderRadius: '9px',
                  backgroundColor: '#FAF7F0',
                  border: '1px solid #E5DEC9',
                }}
              >
                <div style={{ minWidth: '220px', flex: '1 1 240px' }}>
                  <div
                    style={{
                      fontSize: '14px',
                      fontWeight: 700,
                      color: '#221F1B',
                    }}
                  >
                    Current 2D View ({planeMeta.shortLabel})
                  </div>
                  <div
                    style={{
                      fontSize: '12.5px',
                      color: '#5E584F',
                      marginTop: '2px',
                    }}
                  >
                    Scaled drawing of your {planeMeta.label.toLowerCase()} with
                    measurements &amp; finishes
                  </div>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  <button
                    id="export-single-svg-btn"
                    type="button"
                    disabled={isBusy}
                    onClick={handleExportSinglePlaneSvg}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 12px',
                      borderRadius: '7px',
                      border: '1px solid #C8BEAC',
                      backgroundColor: '#FFFFFF',
                      color: '#221F1B',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      fontFamily: FONT_SANS,
                      cursor: isBusy ? 'wait' : 'pointer',
                    }}
                  >
                    <FileCode2 size={15} style={{ color: '#2B5B84' }} />
                    Current 2D View ({planeMeta.shortLabel}) (.svg)
                  </button>

                  <button
                    id="export-single-png-btn"
                    type="button"
                    disabled={isBusy}
                    onClick={handleExportSinglePlanePng}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 12px',
                      borderRadius: '7px',
                      border: '1px solid #C8BEAC',
                      backgroundColor: '#FFFFFF',
                      color: '#221F1B',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      fontFamily: FONT_SANS,
                      cursor: isBusy ? 'wait' : 'pointer',
                    }}
                  >
                    <ImageIcon size={15} style={{ color: '#2B5B84' }} />
                    {busyAction === 'single-png'
                      ? 'Rendering PNG...'
                      : `Current 2D View (${planeMeta.shortLabel}) (.png)`}
                  </button>
                </div>
              </div>

              {/* Row C: Woodworking Cut List Spreadsheet (.csv) */}
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  padding: '12px 14px',
                  borderRadius: '9px',
                  backgroundColor: '#FAF7F0',
                  border: '1px solid #E5DEC9',
                }}
              >
                <div style={{ minWidth: '220px', flex: '1 1 240px' }}>
                  <div
                    style={{
                      fontSize: '14px',
                      fontWeight: 700,
                      color: '#221F1B',
                    }}
                  >
                    Woodworking Cut List Spreadsheet
                  </div>
                  <div
                    style={{
                      fontSize: '12.5px',
                      color: '#5E584F',
                      marginTop: '2px',
                    }}
                  >
                    Open in Excel / Google Sheets to take to the timber yard
                  </div>
                </div>

                <button
                  id="export-cutlist-csv-btn"
                  type="button"
                  disabled={isBusy}
                  onClick={handleExportCutListCsv}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '7px',
                    padding: '8px 14px',
                    borderRadius: '7px',
                    border: '1px solid #2F6F4E',
                    backgroundColor: '#EAF5EE',
                    color: '#1E4D35',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    fontFamily: FONT_SANS,
                    cursor: isBusy ? 'wait' : 'pointer',
                  }}
                >
                  <FileSpreadsheet size={15} style={{ color: '#2F6F4E' }} />
                  Woodworking Cut List Spreadsheet (.csv)
                </button>
              </div>
            </div>
          </section>

          {/* SECTION 3: 3D Models & Cartoon Render */}
          <section
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid #DDD5C7',
              borderRadius: '11px',
              padding: '16px 18px',
            }}
          >
            <div style={{ marginBottom: '12px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <span
                  style={{
                    display: 'inline-block',
                    padding: '2px 7px',
                    borderRadius: '5px',
                    backgroundColor: '#EAF5EE',
                    color: '#2F6F4E',
                    fontFamily: FONT_MONO,
                    fontSize: '11px',
                    fontWeight: 700,
                  }}
                >
                  3. 3D EXPORTS
                </span>
                <h3
                  style={{
                    margin: 0,
                    fontSize: '15.5px',
                    fontWeight: 700,
                    color: '#221F1B',
                  }}
                >
                  3D Models &amp; Cartoon Render
                </h3>
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
                gap: '10px',
              }}
            >
              {/* 3D Cartoon Snapshot (.png) */}
              <button
                id="export-3d-png-btn"
                type="button"
                disabled={isBusy}
                onClick={handleExport3DSnapshot}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: '5px',
                  padding: '12px 14px',
                  borderRadius: '9px',
                  border: '1px solid #DDD5C7',
                  backgroundColor: '#FAF7F0',
                  color: '#221F1B',
                  textAlign: 'left',
                  fontFamily: FONT_SANS,
                  cursor: isBusy ? 'wait' : 'pointer',
                }}
              >
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '7px',
                    fontSize: '13.5px',
                    fontWeight: 700,
                  }}
                >
                  <Camera size={16} style={{ color: '#C85A28' }} />
                  {busyAction === '3d-png'
                    ? 'Capturing Snapshot...'
                    : '3D Cartoon Snapshot (.png)'}
                </span>
                <span style={{ fontSize: '12px', color: '#5E584F' }}>
                  Picture of your 3D textured model
                </span>
              </button>

              {/* 3D Textured Model (.glb) */}
              <button
                id="export-3d-glb-btn"
                type="button"
                disabled={isBusy}
                onClick={handleExportGLB}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: '5px',
                  padding: '12px 14px',
                  borderRadius: '9px',
                  border: '1px solid #DDD5C7',
                  backgroundColor: '#FAF7F0',
                  color: '#221F1B',
                  textAlign: 'left',
                  fontFamily: FONT_SANS,
                  cursor: isBusy ? 'wait' : 'pointer',
                }}
              >
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '7px',
                    fontSize: '13.5px',
                    fontWeight: 700,
                  }}
                >
                  <Box size={16} style={{ color: '#2F6F4E' }} />
                  {busyAction === '3d-glb'
                    ? 'Exporting GLB...'
                    : '3D Textured Model (.glb)'}
                </span>
                <span style={{ fontSize: '12px', color: '#5E584F' }}>
                  Best all-round 3D format (includes wood &amp; paint textures)
                </span>
              </button>

              {/* 3D Printable Mesh (.stl) */}
              <button
                id="export-3d-stl-btn"
                type="button"
                disabled={isBusy}
                onClick={handleExportSTL}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: '5px',
                  padding: '12px 14px',
                  borderRadius: '9px',
                  border: '1px solid #DDD5C7',
                  backgroundColor: '#FAF7F0',
                  color: '#221F1B',
                  textAlign: 'left',
                  fontFamily: FONT_SANS,
                  cursor: isBusy ? 'wait' : 'pointer',
                }}
              >
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '7px',
                    fontSize: '13.5px',
                    fontWeight: 700,
                  }}
                >
                  <Cuboid size={16} style={{ color: '#2B5B84' }} />
                  3D Printable Mesh (.stl)
                </span>
                <span style={{ fontSize: '12px', color: '#5E584F' }}>
                  Standard millimeter mesh for 3D printers, CNC &amp; CAD
                </span>
              </button>

              {/* 3D Wavefront (.obj) */}
              <button
                id="export-3d-obj-btn"
                type="button"
                disabled={isBusy}
                onClick={handleExportOBJ}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: '5px',
                  padding: '12px 14px',
                  borderRadius: '9px',
                  border: '1px solid #DDD5C7',
                  backgroundColor: '#FAF7F0',
                  color: '#221F1B',
                  textAlign: 'left',
                  fontFamily: FONT_SANS,
                  cursor: isBusy ? 'wait' : 'pointer',
                }}
              >
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '7px',
                    fontSize: '13.5px',
                    fontWeight: 700,
                  }}
                >
                  <Layers size={16} style={{ color: '#A63D2F' }} />
                  3D Wavefront (.obj)
                </span>
                <span style={{ fontSize: '12px', color: '#5E584F' }}>
                  Universal 3D geometry for SketchUp, Blender &amp; craft apps
                </span>
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
