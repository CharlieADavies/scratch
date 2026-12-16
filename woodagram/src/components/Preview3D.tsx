import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { Box, Focus, Maximize2, Minimize2 } from 'lucide-react';
import { SceneController } from '../three-d/SceneController';
import type {
  CameraPreset,
  Preview3DHandle,
  Preview3DProps,
} from '../types/handles';

const FALLBACK_STYLES = `
:where(.preview3d-shell) {
  display: flex;
  flex-direction: column;
  background: #F4EFE6;
  border: 1.5px solid #CBBBA3;
  border-radius: 12px;
  overflow: hidden;
  box-shadow: 0 10px 28px rgba(45, 33, 20, 0.16), 0 2px 6px rgba(45, 33, 20, 0.08);
  user-select: none;
  box-sizing: border-box;
  font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  transition: width 160ms ease, height 160ms ease, box-shadow 160ms ease;
}
:where(.preview3d-docked) {
  position: absolute;
  right: 12px;
  bottom: 12px;
  width: 356px;
  height: 248px;
  z-index: 30;
}
:where(.preview3d-expanded) {
  position: absolute;
  inset: 10px;
  width: auto;
  height: auto;
  min-width: 350px;
  min-height: 255px;
  z-index: 40;
}
:where(.preview3d-header) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding: 4px 7px;
  background: linear-gradient(180deg, #EFE7DA 0%, #E7DEC9 100%);
  border-bottom: 1px solid #D3C5AF;
  flex-shrink: 0;
  min-height: 31px;
}
:where(.preview3d-title) {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  font-weight: 700;
  color: #3D2E1E;
  letter-spacing: 0.01em;
  white-space: nowrap;
}
:where(.preview3d-controls) {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex-wrap: nowrap;
}
:where(.preview3d-cam-group) {
  display: inline-flex;
  align-items: center;
  gap: 1px;
  background: rgba(255, 252, 246, 0.68);
  padding: 2px;
  border-radius: 7px;
  border: 1px solid #D5C8B3;
}
:where(.preview3d-btn) {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 2.5px;
  border: 1px solid transparent;
  background: transparent;
  color: #4A3928;
  font-size: 10px;
  font-weight: 600;
  line-height: 1;
  padding: 3.5px 5px;
  border-radius: 5px;
  cursor: pointer;
  transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
  white-space: nowrap;
}
:where(.preview3d-btn:hover) {
  background: #FFFDF9;
  color: #24190E;
  border-color: #CBBBA2;
}
:where(.preview3d-btn-active) {
  background: #D96B27;
  color: #FFFFFF;
  border-color: #BA5618;
}
:where(.preview3d-btn-active:hover) {
  background: #C65D1D;
  color: #FFFFFF;
  border-color: #A84B12;
}
:where(.preview3d-toggle-btn) {
  background: #FAF6EE;
  border: 1px solid #CBBBA2;
  padding: 3.5px 6px;
  border-radius: 6px;
}
:where(.preview3d-viewport) {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  width: 100%;
  height: 100%;
  background: #F4EFE6;
}
:where(.preview3d-canvas) {
  display: block;
  width: 100%;
  height: 100%;
  outline: none;
  touch-action: none;
  cursor: grab;
}
:where(.preview3d-canvas:active) {
  cursor: grabbing;
}
:where(.preview3d-footer-pill) {
  position: absolute;
  left: 50%;
  bottom: 7px;
  transform: translateX(-50%);
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(54, 41, 28, 0.74);
  backdrop-filter: blur(4px);
  color: #FAF6EF;
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.01em;
  white-space: nowrap;
  pointer-events: none;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.14);
}
`;

const CAMERA_BUTTONS: { preset: CameraPreset; label: string; title: string }[] = [
  { preset: 'iso', label: 'Iso', title: '3/4 Isometric Craft Perspective' },
  { preset: 'front', label: 'Front', title: 'Front View (Width × Height)' },
  { preset: 'side', label: 'Side', title: 'Right Side View (Depth × Height)' },
  { preset: 'top', label: 'Top', title: 'Top Plan View (Width × Depth)' },
];

export const Preview3D = forwardRef<Preview3DHandle, Preview3DProps>(
  function Preview3D(
    {
      parts,
      ghostParts,
      selectedIds,
      activePlane,
      expanded,
      fitKey,
      onToggleExpand,
      onSelectPart,
    },
    ref
  ) {
    const shellRef = useRef<HTMLDivElement | null>(null);
    const viewportRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const controllerRef = useRef<SceneController | null>(null);
    const prevFitKeyRef = useRef<string | undefined>(fitKey);
    const onSelectRef = useRef(onSelectPart);
    onSelectRef.current = onSelectPart;

    const [activePreset, setActivePreset] = useState<CameraPreset | null>('iso');

    // Initialize Babylon SceneController once per mount
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const controller = new SceneController({
        canvas,
        onSelectPart: (id, additive) => {
          onSelectRef.current(id, additive);
        },
      });
      controllerRef.current = controller;

      controller.setActivePlane(activePlane);
      controller.setParts(parts, selectedIds);
      controller.setGhostParts(ghostParts ?? []);

      return () => {
        controllerRef.current = null;
        controller.dispose();
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Keep parts and selection synced
    useEffect(() => {
      controllerRef.current?.setParts(parts, selectedIds);
    }, [parts, selectedIds]);

    // Auto-frame 3D camera when switching stages or loading a template
    useEffect(() => {
      if (fitKey !== undefined && prevFitKeyRef.current !== fitKey) {
        prevFitKeyRef.current = fitKey;
        requestAnimationFrame(() => {
          controllerRef.current?.zoomToFit();
        });
      }
    }, [fitKey]);

    // Keep ghost parts synced
    useEffect(() => {
      controllerRef.current?.setGhostParts(ghostParts ?? []);
    }, [ghostParts]);

    // Keep active 2D plane orientation indicator synced
    useEffect(() => {
      controllerRef.current?.setActivePlane(activePlane);
    }, [activePlane]);

    // Resize engine on container size changes and expand/collapse toggles
    useEffect(() => {
      const target = viewportRef.current ?? shellRef.current;
      if (!target) return;

      const handleResize = () => {
        controllerRef.current?.resize();
      };

      let observer: ResizeObserver | null = null;
      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(() => {
          handleResize();
        });
        observer.observe(target);
      }

      window.addEventListener('resize', handleResize);
      const rafId = window.requestAnimationFrame(handleResize);

      return () => {
        observer?.disconnect();
        window.removeEventListener('resize', handleResize);
        window.cancelAnimationFrame(rafId);
      };
    }, [expanded]);

    const handleSelectPreset = useCallback((preset: CameraPreset) => {
      setActivePreset(preset);
      controllerRef.current?.setCameraPreset(preset);
    }, []);

    const handleZoomToFit = useCallback(() => {
      controllerRef.current?.zoomToFit();
    }, []);

    useImperativeHandle(
      ref,
      (): Preview3DHandle => ({
        setCameraPreset: (preset: CameraPreset) => {
          setActivePreset(preset);
          controllerRef.current?.setCameraPreset(preset);
        },
        zoomToFit: () => {
          controllerRef.current?.zoomToFit();
        },
        captureScreenshotPng: async () => {
          if (!controllerRef.current) {
            return '';
          }
          return controllerRef.current.captureScreenshotPng();
        },
        exportGLB: async (fileNamePrefix?: string) => {
          if (!controllerRef.current) {
            return new Blob([], { type: 'model/gltf-binary' });
          }
          return controllerRef.current.exportGLB(fileNamePrefix);
        },
        exportSTL: () => {
          if (!controllerRef.current) {
            return new Blob(['solid woodagram\nendsolid woodagram\n'], {
              type: 'model/stl',
            });
          }
          return controllerRef.current.exportSTL();
        },
        exportOBJ: () => {
          if (!controllerRef.current) {
            return new Blob(['# Woodagram OBJ export\n'], {
              type: 'model/obj',
            });
          }
          return controllerRef.current.exportOBJ();
        },
      }),
      []
    );

    const shellClassName = `preview3d-shell ${
      expanded ? 'preview3d-expanded' : 'preview3d-docked'
    }`;

    return (
      <div
        ref={shellRef}
        className={shellClassName}
        data-expanded={expanded ? 'true' : 'false'}
        aria-label="3D Cartoon View"
      >
        <style>{FALLBACK_STYLES}</style>

        <div className="preview3d-header">
          <div className="preview3d-title">
            <Box size={12.5} strokeWidth={2.3} color="#B85318" />
            <span>{expanded ? '3D Cartoon View' : '3D View'}</span>
          </div>

          <div className="preview3d-controls">
            <div className="preview3d-cam-group" role="group" aria-label="3D Camera Presets">
              {CAMERA_BUTTONS.map(({ preset, label, title }) => (
                <button
                  key={preset}
                  type="button"
                  title={title}
                  className={`preview3d-btn ${
                    activePreset === preset ? 'preview3d-btn-active' : ''
                  }`}
                  onClick={() => handleSelectPreset(preset)}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                title="Zoom camera to fit all parts"
                className="preview3d-btn"
                onClick={handleZoomToFit}
              >
                <Focus size={11} strokeWidth={2.2} />
                <span>Fit</span>
              </button>
            </div>

            <button
              type="button"
              className="preview3d-btn preview3d-toggle-btn"
              onClick={onToggleExpand}
              title={
                expanded
                  ? 'Dock 3D preview to bottom-right corner'
                  : 'Expand 3D preview to fill workspace'
              }
            >
              {expanded ? (
                <>
                  <Minimize2 size={11} strokeWidth={2.2} />
                  <span>Corner</span>
                </>
              ) : (
                <>
                  <Maximize2 size={11} strokeWidth={2.2} />
                  <span>Expand</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div ref={viewportRef} className="preview3d-viewport">
          <canvas
            ref={canvasRef}
            className="preview3d-canvas"
            onPointerDown={() => {
              // Orbit interaction clears active fixed preset highlight only after drag
            }}
          />
          <div className="preview3d-footer-pill">
            Drag to orbit • Scroll to zoom • Click part to select
          </div>
        </div>
      </div>
    );
  }
);

export default Preview3D;
