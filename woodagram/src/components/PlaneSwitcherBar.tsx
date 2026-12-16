import { useEffect, useState } from 'react';
import { Compass, Layers, Scissors } from 'lucide-react';
import { PLANE_META, type PlaneId } from '../types/project';
import { formatLength, parseLengthInput } from '../engine';
import type { ProjectStore } from '../state/useProjectStore';

export interface PlaneSwitcherBarProps {
  store: ProjectStore;
}

const PLANE_TABS: Array<{
  id: PlaneId;
  title: string;
  axesSubtitle: string;
}> = [
  {
    id: 'front',
    title: '1. Front View',
    axesSubtitle: 'Width × Height',
  },
  {
    id: 'side',
    title: '2. Right Side View',
    axesSubtitle: 'Depth × Height',
  },
  {
    id: 'top',
    title: '3. Top Plan View',
    axesSubtitle: 'Width × Depth',
  },
];

export function PlaneSwitcherBar({ store }: PlaneSwitcherBarProps) {
  const {
    project,
    activePlane,
    activeTool,
    sawKerfMm,
    setActivePlane,
    setDefaultThicknessMm,
    setSawKerfMm,
  } = store;

  const meta = PLANE_META[activePlane];
  const isDrawingTool = activeTool.startsWith('draw-');
  const isSawTool = activeTool === 'split-saw';

  const [thicknessDraft, setThicknessDraft] = useState(() =>
    formatLength(project.defaultThicknessMm, project.unit, false)
  );

  useEffect(() => {
    setThicknessDraft(
      formatLength(project.defaultThicknessMm, project.unit, false)
    );
  }, [project.defaultThicknessMm, project.unit]);

  const commitThickness = () => {
    const parsed = parseLengthInput(thicknessDraft, project.unit);
    if (parsed !== null && parsed >= 1) {
      setDefaultThicknessMm(parsed);
      setThicknessDraft(formatLength(parsed, project.unit, false));
    } else {
      setThicknessDraft(
        formatLength(project.defaultThicknessMm, project.unit, false)
      );
    }
  };

  return (
    <div className="plane-switcher-bar" role="region" aria-label="2D Drawing Plane Selector">
      <div className="plane-tabs-segmented" role="tablist" aria-label="2D Viewpoint">
        {PLANE_TABS.map((tab) => {
          const isActive = activePlane === tab.id;
          return (
            <button
              key={tab.id}
              id={`plane-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`plane-tab-btn ${isActive ? 'is-active' : ''}`}
              onClick={() => setActivePlane(tab.id)}
              title={`Switch 2D drawing canvas to ${tab.title} (Keyboard shortcut: ${PLANE_META[tab.id].shortcut})`}
            >
              <span className="plane-tab-title">{tab.title}</span>
              <span className="plane-tab-sub">({tab.axesSubtitle})</span>
            </button>
          );
        })}
      </div>

      <div className="plane-helper-callout">
        <Compass size={15} className="plane-helper-icon" aria-hidden="true" />
        <span>{meta.helperText}</span>
      </div>

      <div className="plane-context-setting">
        {isSawTool ? (
          <div className="plane-tool-pill is-saw-mode">
            <Scissors size={14} aria-hidden="true" />
            <span className="plane-tool-pill-label">Saw Gap / Kerf:</span>
            <div className="kerf-chip-group" role="group" aria-label="Saw blade gap">
              {[
                { label: '0 mm (Touching)', value: 0 },
                { label: '2 mm', value: 2 },
                { label: '3 mm (Blade)', value: 3 },
              ].map((opt) => (
                <button
                  key={opt.value}
                  id={`saw-kerf-${opt.value}`}
                  type="button"
                  className={`kerf-chip ${sawKerfMm === opt.value ? 'is-selected' : ''}`}
                  onClick={() => setSawKerfMm(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div
            className={`plane-tool-pill ${isDrawingTool ? 'is-draw-mode' : ''}`}
            title={`Sets the 3rd-dimension thickness (${meta.wLabel}) for newly drawn pieces`}
          >
            <Layers size={14} aria-hidden="true" />
            <label htmlFor="plane-new-thickness-input" className="plane-tool-pill-label">
              New Board Thickness:
            </label>
            <div className="mono-unit-input-wrap compact">
              <input
                id="plane-new-thickness-input"
                type="text"
                inputMode="decimal"
                className="mono-unit-input"
                value={thicknessDraft}
                onChange={(e) => setThicknessDraft(e.target.value)}
                onBlur={commitThickness}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.currentTarget.blur();
                  } else if (e.key === 'Escape') {
                    setThicknessDraft(
                      formatLength(project.defaultThicknessMm, project.unit, false)
                    );
                    e.currentTarget.blur();
                  }
                }}
              />
              <span className="mono-unit-suffix">{project.unit}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default PlaneSwitcherBar;
