import { useEffect } from 'react';
import {
  CheckCircle2,
  Compass,
  Download,
  Ruler,
  Scissors,
  X,
} from 'lucide-react';
import { TEXTURE_PRESETS } from '../types/project';

export interface QuickGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function QuickGuideModal({ isOpen, onClose }: QuickGuideModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-guide-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card guide-modal-card">
        <div className="modal-header">
          <div>
            <span className="guide-eyebrow">No-Stress Woodworking &amp; Craft CAD</span>
            <h2 id="quick-guide-title" className="modal-title">
              How Woodagram Works (in 60 Seconds)
            </h2>
          </div>
          <button
            id="guide-close-x"
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Close guide"
          >
            <X size={18} />
          </button>
        </div>

        <div className="guide-steps-grid">
          {/* Step 1 */}
          <div className="guide-step-card">
            <div className="guide-step-head">
              <span className="guide-step-num">1</span>
              <Compass size={17} className="guide-step-icon" />
              <h3>Switch Front, Side &amp; Top Views</h3>
            </div>
            <p>
              You never have to draw awkwardly in 3D space. Use the big bar above
              the paper to look straight at <strong>1. Front</strong>{' '}
              (Width × Height), <strong>2. Right Side</strong> (Depth × Height),
              or <strong>3. Top Plan</strong> (Width × Depth). Every piece you
              draw exists in full 3D automatically!
            </p>
            <div className="guide-mini-diagram">
              <span className="guide-axis-tag axis-x">Width (X)</span>
              <span className="guide-axis-tag axis-y">Height (Y)</span>
              <span className="guide-axis-tag axis-z">Depth (Z)</span>
            </div>
          </div>

          {/* Step 2 */}
          <div className="guide-step-card">
            <div className="guide-step-head">
              <span className="guide-step-num">2</span>
              <Scissors size={17} className="guide-step-icon" />
              <h3>Solid Lump → Duplicate View → Cut into Parts</h3>
            </div>
            <p>
              Start simple! Draw one big solid block for the overall size of your
              project. Then click{' '}
              <strong>Duplicate View (Keep Copy &amp; Break Apart)</strong> at
              the bottom, and use <strong>Saw / Split</strong> or{' '}
              <strong>Hollow Lump into Box Panels</strong> to turn that lump into
              real boards while keeping your original view untouched.
            </p>
            <div className="guide-mini-diagram">
              <span className="guide-flow-pill">1. Solid Lump</span>
              <span className="guide-flow-arrow">→</span>
              <span className="guide-flow-pill is-accent">2. Broken into Parts</span>
            </div>
          </div>

          {/* Step 3 */}
          <div className="guide-step-card">
            <div className="guide-step-head">
              <span className="guide-step-num">3</span>
              <Ruler size={17} className="guide-step-icon" />
              <h3>Exact Numbers Without Confusion</h3>
            </div>
            <p>
              Click any piece to see its complete <strong>Width</strong>,{' '}
              <strong>Height</strong>, and <strong>Depth</strong> on the right —
              labeled clearly with <em>Visible ↔</em>, <em>Visible ↕</em>, or{' '}
              <em>Into screen ↗</em>. You can also click directly on the
              dimension badges right on the 2D paper to type exact measurements!
            </p>
            <div className="guide-mini-diagram">
              <span className="guide-mono-pill">400 mm</span>
              <span className="guide-mono-pill">× 18 mm</span>
              <span className="guide-mono-pill">Sit on Floor (0)</span>
            </div>
          </div>

          {/* Step 4 */}
          <div className="guide-step-card">
            <div className="guide-step-head">
              <span className="guide-step-num">4</span>
              <Download size={17} className="guide-step-icon" />
              <h3>Cartoon Wood Textures, Blueprints &amp; 3D Models</h3>
            </div>
            <p>
              Dress pieces in 3 wood shades or 3 streaky craft paints and spin
              the live <strong>3D Cartoon View</strong> in the corner (or expand
              it full-screen). When ready, click <strong>Save &amp; Export</strong>{' '}
              for printable 3-view SVG/PNG blueprints, a CSV timber cut list, or
              3D <code>.glb</code> / <code>.stl</code> / <code>.obj</code> files.
            </p>
            <div className="guide-swatches-row">
              {TEXTURE_PRESETS.map((t) => (
                <span
                  key={t.id}
                  className={`guide-mini-swatch swatch-${t.id}`}
                  title={t.label}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="guide-shortcuts-bar">
          <span><strong>1 / 2 / 3</strong> Switch Views</span>
          <span><strong>V</strong> Select</span>
          <span><strong>B</strong> Draw Board</span>
          <span><strong>S</strong> Saw / Split</span>
          <span><strong>Ctrl+D</strong> Duplicate</span>
          <span><strong>Ctrl+Z</strong> Undo</span>
          <span><strong>Space + Drag</strong> Pan Paper</span>
        </div>

        <div className="modal-footer">
          <span className="guide-autosave-note">
            Your project auto-saves automatically in this browser as you work.
          </span>
          <button
            id="guide-done-btn"
            type="button"
            className="tb-btn tb-btn-primary"
            onClick={onClose}
          >
            <CheckCircle2 size={15} />
            <span>Got It — Back to Workbench</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default QuickGuideModal;
