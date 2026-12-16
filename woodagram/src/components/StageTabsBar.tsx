import { useEffect, useRef, useState } from 'react';
import { Copy, Ghost, Layers, Pencil, Plus, X } from 'lucide-react';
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
  const [renameDraft, setRenameDraft] = useState<string>('');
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

  const canDeleteStages = project.stages.length > 1;
  const hasMultipleStages = project.stages.length > 1;

  return (
    <footer className="stage-tabs-bar" role="region" aria-label="Project Design Stages & Views">
      <div className="stage-tabs-left">
        <span className="stage-bar-caption" title="Use stages like draw.io pages: sketch a solid block in View 1, duplicate it to View 2, and slice it into parts!">
          <Layers size={14} aria-hidden="true" />
          <span>Design Views:</span>
        </span>

        <div className="stage-tabs-list" role="tablist" aria-label="Design stage tabs">
          {project.stages.map((stage) => {
            const isActive = stage.id === activeStage.id;
            const isEditing = editingStageId === stage.id;

            return (
              <div
                key={stage.id}
                role="tab"
                aria-selected={isActive}
                className={`stage-tab-item ${isActive ? 'is-active' : ''}`}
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
                      if (e.key === 'Enter') {
                        commitRename();
                      } else if (e.key === 'Escape') {
                        setEditingStageId(null);
                      }
                    }}
                  />
                ) : (
                  <button
                    id={`stage-tab-${stage.id}`}
                    type="button"
                    className="stage-tab-select-btn"
                    onClick={() => setActiveStage(stage.id)}
                    onDoubleClick={() => startRename(stage.id, stage.name)}
                    title={`${stage.name} (${stage.parts.length} pieces) — Double-click to rename`}
                  >
                    <span className="stage-tab-name">{stage.name}</span>
                    <span className="stage-tab-count">{stage.parts.length}</span>
                  </button>
                )}

                {!isEditing && (
                  <div className="stage-tab-inline-actions">
                    <button
                      id={`stage-rename-btn-${stage.id}`}
                      type="button"
                      className="stage-mini-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        startRename(stage.id, stage.name);
                      }}
                      title={`Rename "${stage.name}"`}
                      aria-label={`Rename ${stage.name}`}
                    >
                      <Pencil size={11} />
                    </button>

                    {canDeleteStages && (
                      <button
                        id={`stage-delete-btn-${stage.id}`}
                        type="button"
                        className="stage-mini-btn is-delete"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteStage(stage.id);
                        }}
                        title={`Delete view "${stage.name}"`}
                        aria-label={`Delete view ${stage.name}`}
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="stage-tabs-actions">
          <button
            id="stage-duplicate-view-btn"
            type="button"
            className="stage-action-pill is-duplicate-cta"
            onClick={() => duplicateStage()}
            title="Clone the current view into a new tab so you can keep your solid lump copy and break the duplicate into boards!"
          >
            <Copy size={12.5} />
            <span>Duplicate View</span>
          </button>

          <button
            id="stage-add-empty-btn"
            type="button"
            className="stage-action-pill"
            onClick={addEmptyStage}
            title="Add a blank view tab"
          >
            <Plus size={12.5} />
            <span>Blank View</span>
          </button>
        </div>
      </div>

      {hasMultipleStages && (
        <div className="stage-tabs-right">
          <button
            id="stage-ghost-toggle"
            type="button"
            role="switch"
            aria-checked={ghostPreviousStage}
            disabled={!previousStage}
            className={`ghost-toggle-pill ${
              ghostPreviousStage && previousStage ? 'is-on' : ''
            }`}
            onClick={() => setGhostPreviousStage(!ghostPreviousStage)}
            title={
              previousStage
                ? `Show faint dashed outline of "${previousStage.name}" behind this view`
                : 'Select View 2 or later to see the previous view outline behind it'
            }
          >
            <Ghost size={13.5} />
            <span>Ghost Prev</span>
            <span className="ghost-status-tag">
              {!previousStage
                ? 'View 1'
                : ghostPreviousStage
                ? 'ON'
                : 'OFF'}
            </span>
          </button>
        </div>
      )}
    </footer>
  );
}

export default StageTabsBar;
