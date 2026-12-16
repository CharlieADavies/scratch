import { useEffect, useRef, useState } from 'react';
import { Copy, Ghost, Plus, X } from 'lucide-react';
import type { ProjectStore } from '../state/useProjectStore';

export interface StageTabsBarProps {
  store: ProjectStore;
}

export function StageTabsBar({ store }: StageTabsBarProps) {
  const {
    project,
    activeStage,
    previousStage,
    ghostPreviousStage,
    setActiveStage,
    duplicateStage,
    addEmptyStage,
    renameStage,
    deleteStage,
    setGhostPreviousStage,
  } = store;

  const [editingStageId, setEditingStageId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editingStageId && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editingStageId]);

  const startRename = (stageId: string, currentName: string) => {
    setEditingStageId(stageId);
    setRenameDraft(currentName);
  };

  const commitRename = () => {
    if (editingStageId) {
      const trimmed = renameDraft.trim();
      if (trimmed) {
        renameStage(editingStageId, trimmed);
      }
      setEditingStageId(null);
    }
  };

  const hasMultipleStages = project.stages.length > 1;

  return (
    <footer
      className="stage-tabs-bar"
      role="region"
      aria-label="Design stage sheets"
    >
      <div className="stage-tabs-left">
        <div className="stage-tabs-list" role="tablist" aria-label="Design stages">
          {project.stages.map((stage) => {
            const isActive = stage.id === activeStage.id;
            const isEditing = editingStageId === stage.id;

            return (
              <div
                key={stage.id}
                role="tab"
                aria-selected={isActive}
                className={`stage-tab ${isActive ? 'is-active' : ''}`}
              >
                {isEditing ? (
                  <input
                    ref={inputRef}
                    id={`stage-rename-input-${stage.id}`}
                    type="text"
                    className="stage-rename-input"
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onBlur={commitRename}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename();
                      else if (e.key === 'Escape') setEditingStageId(null);
                    }}
                  />
                ) : (
                  <button
                    id={`stage-tab-${stage.id}`}
                    type="button"
                    className="stage-tab-btn"
                    onClick={() => setActiveStage(stage.id)}
                    onDoubleClick={() => startRename(stage.id, stage.name)}
                    title={`${stage.name} (${stage.parts.length} pieces) — Double-click to rename`}
                  >
                    <span className="stage-tab-name">{stage.name}</span>
                  </button>
                )}

                {!isEditing && hasMultipleStages && (
                  <button
                    id={`stage-delete-btn-${stage.id}`}
                    type="button"
                    className="stage-tab-close"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteStage(stage.id);
                    }}
                    aria-label={`Delete ${stage.name}`}
                    title={`Delete ${stage.name}`}
                  >
                    <X size={11} />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="stage-tabs-actions">
          <button
            id="stage-duplicate-view-btn"
            type="button"
            className="stage-add-btn is-duplicate"
            onClick={() => duplicateStage()}
            title="Duplicate this view into a new sheet so you can slice boards while keeping the original"
          >
            <Copy size={11.5} />
            <span>+ Duplicate View</span>
          </button>

          <button
            id="stage-add-empty-btn"
            type="button"
            className="stage-add-btn"
            onClick={addEmptyStage}
            title="Add a blank sheet"
          >
            <Plus size={12} />
            <span>Blank</span>
          </button>
        </div>
      </div>

      {hasMultipleStages && (
        <div className="stage-tabs-right">
          <button
            id="stage-ghost-toggle"
            type="button"
            role="switch"
            aria-checked={Boolean(ghostPreviousStage && previousStage)}
            disabled={!previousStage}
            className={`ghost-pill ${
              ghostPreviousStage && previousStage ? 'is-on' : ''
            }`}
            onClick={() => setGhostPreviousStage(!ghostPreviousStage)}
            title={
              previousStage
                ? `Overlay faint outline of "${previousStage.name}"`
                : 'Select sheet 2 or later to overlay previous sheet'
            }
          >
            <Ghost size={12.5} />
            <span>Ghost Prev</span>
          </button>
        </div>
      )}
    </footer>
  );
}

export default StageTabsBar;
