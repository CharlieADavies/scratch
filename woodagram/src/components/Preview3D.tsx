import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { Focus, Maximize2, Minimize2 } from 'lucide-react';
import { SceneController } from '../three-d/SceneController';
import type {
  CameraPreset,
  Preview3DHandle,
  Preview3DProps,
} from '../types/handles';

const PREVIEW3D_STYLES = `
:where(.preview3d-shell) {
  position: absolute;
  background: #DCE5EC;
  border: 1.5px solid rgba(27, 23, 20, 0.14);
  border-radius: 14px;
  overflow: hidden;
  box-shadow: 0 12px 32px rgba(18, 30, 42, 0.16), 0 2px 8px rgba(18, 30, 42, 0.08);
  user-select: none;
  box-sizing: border-box;
  font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  transition: width 160ms ease, height 160ms ease, box-shadow 160ms ease;
}
:where(.preview3d-docked) {
  right: 12px;
  bottom: 12px;
  width: 300px;
  height: 215px;
  z-index: 30;
}
:where(.preview3d-expanded) {
  top: 34px;
  left: 42px;
  right: 12px;
  bottom: 12px;
  width: auto;
  height: auto;
  min-width: 300px;
  min-height: 215px;
  z-index: 40;
}
:where(.preview3d-viewport) {
  position: relative;
  width: 100%;
  height: 100%;
  background: #DCE5EC;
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
:where(.preview3d-overlay-top) {
  position: absolute;
  top: 8px;
  left: 8px;
  right: 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  pointer-events: none;
  z-index: 2;
}
:where(.preview3d-pill) {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 1.5px;
  padding: 2px;
  border-radius: 999px;
  background: rgba(255, 253, 249, 0.86);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border: 1px solid rgba(27, 23, 20, 0.13);
  box-shadow: 0 2px 8px rgba(18, 30, 42, 0.09);
}
:where(.preview3d-btn) {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: transparent;
  color: #2B2520;
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0.01em;
  line-height: 1;
  padding: 3.5px 6.5px;
  border-radius: 999px;
  cursor: pointer;
  transition: background 110ms ease, color 110ms ease;
  white-space: nowrap;
}
:where(.preview3d-btn:hover) {
  background: rgba(27, 23, 20, 0.08);
  color: #14110F;
}
:where(.preview3d-btn-active) {
  background: #E04F16;
  color: #FFFFFF;
}
:where(.preview3d-btn-active:hover) {
  background: #C9430E;
  color: #FFFFFF;
}
:where(.preview3d-icon-btn) {
  padding: 3.5px 5.5px;
}
`;

const CAMERA_BUTTONS: { preset: CameraPreset; label: string; title: string }[] = [
  { preset: 'iso', label: 'Iso', title: '3/4 Studio Maquette Perspective' },
  { preset: 'front', label: 'Front', title: 'Front View (Width × Height)' },
  { preset: 'side', label: 'Side', title: 'Side View (Depth × Height)' },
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
    const orbitStartRef = useRef<{ x: number; y: number } | null>(null);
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

    // Keep active 2D plane synced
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
        aria-label="3D Studio Preview"
      >
        <style>{PREVIEW3D_STYLES}</style>

        <div ref={viewportRef} className="preview3d-viewport">
          <canvas
            ref={canvasRef}
            className="preview3d-canvas"
            onPointerDown={(e) => {
              orbitStartRef.current = { x: e.clientX, y: e.clientY };
            }}
            onPointerMove={(e) => {
              const start = orbitStartRef.current;
              if (!start || activePreset === null) return;
              if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) {
                setActivePreset(null);
              }
            }}
            onPointerUp={() => {
              orbitStartRef.current = null;
            }}
            onPointerCancel={() => {
              orbitStartRef.current = null;
            }}
          />

          <div className="preview3d-overlay-top">
            <div
              className="preview3d-pill"
              role="group"
              aria-label="3D Camera Presets"
            >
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
            </div>

            <div
              className="preview3d-pill"
              role="group"
              aria-label="3D Viewport Actions"
            >
              <button
                type="button"
                title="Zoom camera to fit"
                aria-label="Zoom camera to fit"
                className="preview3d-btn preview3d-icon-btn"
                onClick={handleZoomToFit}
              >
                <Focus size={11.5} strokeWidth={2.25} />
              </button>
              <button
                type="button"
                className="preview3d-btn preview3d-icon-btn"
                onClick={onToggleExpand}
                aria-label={expanded ? 'Shrink 3D preview' : 'Expand 3D preview'}
                title={
                  expanded
                    ? 'Dock 3D preview to bottom-right corner'
                    : 'Expand 3D preview to fill workspace'
                }
              >
                {expanded ? (
                  <Minimize2 size={11.5} strokeWidth={2.25} />
                ) : (
                  <Maximize2 size={11.5} strokeWidth={2.25} />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
);

export default Preview3D;
