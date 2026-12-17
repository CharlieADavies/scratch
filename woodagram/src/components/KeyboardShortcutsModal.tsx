import { useEffect, useMemo } from 'react';
import { Keyboard, X } from 'lucide-react';
import './KeyboardShortcutsModal.css';

export interface KeyboardShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ShortcutItem {
  label: string;
  keys: string[];
  /** Optional separator between keys (defaults to '+'). Use 'or' for alternatives. */
  joiner?: '+' | 'or' | ' ';
}

interface ShortcutGroup {
  id: string;
  title: string;
  subtitle: string;
  items: ShortcutItem[];
}

function detectApplePlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } })
      .userAgentData?.platform ??
    navigator.platform ??
    navigator.userAgent ??
    '';
  return /mac|iphone|ipad|ipod/i.test(platform);
}

function buildShortcutGroups(modKey: string): ShortcutGroup[] {
  return [
    {
      id: 'views-display',
      title: 'Views & Display',
      subtitle: 'Switch planes & inspect',
      items: [
        { label: 'Front View (Width × Height)', keys: ['1'] },
        { label: 'Side View (Depth × Height)', keys: ['2'] },
        { label: 'Top View (Width × Depth)', keys: ['3'] },
        { label: 'Toggle 4-View Split Workbench', keys: ['4'] },
        { label: 'Toggle X-Ray Wireframe', keys: ['X'] },
        { label: 'Keyboard Shortcuts Guide', keys: ['?'] },
        { label: 'Save & Export Dialog', keys: [modKey, 'S'] },
      ],
    },
    {
      id: 'drawing-cutting',
      title: 'Drawing & Cutting',
      subtitle: 'Active workbench tools',
      items: [
        { label: 'Select / Move', keys: ['V'] },
        { label: 'Draw Board', keys: ['B', 'R'], joiner: 'or' },
        { label: 'Draw Wedge', keys: ['W'] },
        { label: 'Draw Round / Cylinder', keys: ['O'] },
        { label: 'Saw Cut Line', keys: ['K'] },
        { label: 'Plank Slicer', keys: ['P'] },
        { label: 'Notch / Cutout', keys: ['C'] },
        { label: 'Drill Through-Hole', keys: ['H'] },
        { label: 'Router Slot', keys: ['S'] },
        { label: 'Fillet Corner', keys: ['F'] },
        { label: 'Tape Measure', keys: ['M'] },
      ],
    },
    {
      id: 'precision-nudging',
      title: 'Precision Nudging (2D + 3D)',
      subtitle: 'Move selected pieces by snap step',
      items: [
        { label: 'Nudge in Active 2D Plane', keys: ['←', '↑', '↓', '→'], joiner: ' ' },
        { label: 'Nudge Along 3rd Axis (Depth)', keys: ['[', ']'], joiner: ' ' },
        { label: 'Fine Nudge (1 mm)', keys: ['Alt', 'Arrows / [ ]'] },
        { label: 'Coarse Nudge (5× Step)', keys: ['Shift', 'Arrows / [ ]'] },
        { label: 'Cycle Next / Previous Piece', keys: ['Tab', 'Shift+Tab'], joiner: 'or' },
        { label: 'Lock Axis / Aspect / Square', keys: ['Shift', 'Drag'] },
        { label: 'Free Drag (Bypass Snap)', keys: [modKey, 'Drag'] },
      ],
    },
    {
      id: 'transform-edit',
      title: 'Transform & Edit',
      subtitle: 'Quick craft adjustments & history',
      items: [
        { label: 'Rotate 90° Clockwise', keys: ['Q'] },
        { label: 'Reflect Horizontally', keys: ['Shift', 'H'] },
        { label: 'Reflect Vertically', keys: ['Shift', 'V'] },
        { label: 'Drop Selection to Floor', keys: ['G'] },
        { label: 'Lock / Unlock Selected', keys: ['L'] },
        { label: 'Undo / Redo', keys: [`${modKey}+Z`, `${modKey}+Shift+Z`], joiner: 'or' },
        { label: 'Copy / Paste / Duplicate', keys: [`${modKey}+C`, `${modKey}+V`, `${modKey}+D`], joiner: ' ' },
        { label: 'Select All Unlocked Pieces', keys: [modKey, 'A'] },
        { label: 'Delete Selected', keys: ['Del', '⌫'], joiner: 'or' },
        { label: 'Step Back / Clear Selection', keys: ['Esc'] },
      ],
    },
  ];
}

export function KeyboardShortcutsModal({
  isOpen,
  onClose,
}: KeyboardShortcutsModalProps) {
  const isMac = useMemo(() => detectApplePlatform(), []);
  const modKey = isMac ? '⌘' : 'Ctrl';
  const groups = useMemo(() => buildShortcutGroups(modKey), [modKey]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') {
        evt.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      id="keyboard-shortcuts-modal-backdrop"
      className="shortcuts-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="shortcuts-modal-dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="shortcuts-modal-header">
          <div className="shortcuts-modal-title-wrap">
            <span className="shortcuts-modal-icon" aria-hidden="true">
              <Keyboard size={18} strokeWidth={1.9} />
            </span>
            <div>
              <h2 id="shortcuts-modal-title" className="shortcuts-modal-title">
                Keyboard Shortcuts
              </h2>
              <p className="shortcuts-modal-subtitle">
                Draft, nudge in 3D, and transform pieces without leaving the keyboard
              </p>
            </div>
          </div>

          <button
            type="button"
            className="shortcuts-modal-close"
            onClick={onClose}
            aria-label="Close keyboard shortcuts"
            title="Close (Esc)"
          >
            <X size={16} strokeWidth={2} />
          </button>
        </header>

        <div className="shortcuts-modal-body">
          <div className="shortcuts-modal-grid">
            {groups.map((group) => (
              <section
                key={group.id}
                className="shortcuts-group-card"
                aria-labelledby={`shortcuts-group-${group.id}`}
              >
                <div className="shortcuts-group-head">
                  <h3
                    id={`shortcuts-group-${group.id}`}
                    className="shortcuts-group-title"
                  >
                    {group.title}
                  </h3>
                  <span className="shortcuts-group-sub">{group.subtitle}</span>
                </div>

                <ul className="shortcuts-list">
                  {group.items.map((item) => {
                    const joiner = item.joiner ?? '+';
                    return (
                      <li key={item.label} className="shortcuts-row">
                        <span className="shortcuts-row-label">{item.label}</span>
                        <span className="shortcuts-keys">
                          {item.keys.map((keyLabel, idx) => (
                            <span
                              key={`${item.label}-${keyLabel}-${idx}`}
                              className="shortcuts-key-token"
                            >
                              {idx > 0 && joiner === '+' && (
                                <span className="shortcuts-key-sep" aria-hidden="true">
                                  +
                                </span>
                              )}
                              {idx > 0 && joiner === 'or' && (
                                <span className="shortcuts-key-sep is-word" aria-hidden="true">
                                  /
                                </span>
                              )}
                              <kbd className="shortcuts-kbd">{keyLabel}</kbd>
                            </span>
                          ))}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        </div>

        <footer className="shortcuts-modal-footer">
          <span className="shortcuts-footer-hint">
            Press <kbd className="shortcuts-kbd is-inline">?</kbd> anytime to toggle this guide
          </span>
          <span className="shortcuts-footer-hint">
            <kbd className="shortcuts-kbd is-inline">Esc</kbd> to close
          </span>
        </footer>
      </div>
    </div>
  );
}
