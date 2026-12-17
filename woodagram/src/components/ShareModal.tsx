import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Globe,
  Link2,
  X,
} from 'lucide-react';
import {
  encodeProjectToUrlHash,
  writeShareHashToWindow,
  type EncodedProjectShare,
} from '../io/urlShare';
import type { WoodagramProject } from '../types/project';
import './ShareModal.css';

export interface ShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: WoodagramProject;
}

const LONG_URL_WARNING_THRESHOLD = 4000;

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy execCommand copy
    }
  }

  if (typeof document === 'undefined') {
    return false;
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();

  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  } finally {
    document.body.removeChild(textarea);
  }
  return ok;
}

export function ShareModal({ isOpen, onClose, project }: ShareModalProps) {
  const urlInputRef = useRef<HTMLTextAreaElement | null>(null);
  const [share, setShare] = useState<EncodedProjectShare | null>(null);
  const [encoding, setEncoding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [appliedToBar, setAppliedToBar] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setCopied(false);
      setAppliedToBar(false);
      setError(null);
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    setEncoding(true);
    setError(null);
    setCopied(false);
    setAppliedToBar(false);

    encodeProjectToUrlHash(project)
      .then((result) => {
        if (cancelled) return;
        setShare(result);
        setEncoding(false);
      })
      .catch(() => {
        if (cancelled) return;
        setShare(null);
        setEncoding(false);
        setError('Could not generate a share link for this project.');
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, project]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2200);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (!appliedToBar) return;
    const timer = window.setTimeout(() => setAppliedToBar(false), 2400);
    return () => window.clearTimeout(timer);
  }, [appliedToBar]);

  if (!isOpen) return null;

  const totalParts = project.stages.reduce((sum, s) => sum + s.parts.length, 0);
  const stageCount = project.stages.length;
  const isLongUrl = Boolean(share && share.url.length > LONG_URL_WARNING_THRESHOLD);

  const handleCopy = async () => {
    if (!share) return;
    const ok = await copyTextWithFallback(share.url);
    if (ok) {
      setError(null);
      setCopied(true);
    } else {
      urlInputRef.current?.focus();
      urlInputRef.current?.select();
      setError('Press Ctrl+C (or Cmd+C) to copy the selected link.');
    }
  };

  const handlePutInAddressBar = () => {
    if (!share) return;
    writeShareHashToWindow(share.hash);
    setError(null);
    setAppliedToBar(true);
  };

  const handleSelectAll = (e: React.FocusEvent<HTMLTextAreaElement> | React.MouseEvent<HTMLTextAreaElement>) => {
    e.currentTarget.select();
  };

  return (
    <div
      id="share-modal-backdrop"
      className="share-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="share-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="share-dialog-head">
          <div className="share-dialog-heading">
            <span className="share-dialog-icon" aria-hidden="true">
              <Link2 size={16} />
            </span>
            <div>
              <h2 id="share-modal-title" className="share-dialog-title">
                Share Project Link
              </h2>
              <p className="share-dialog-sub">
                {project.title} · {stageCount}{' '}
                {stageCount === 1 ? 'stage' : 'stages'} · {totalParts}{' '}
                {totalParts === 1 ? 'piece' : 'pieces'}
              </p>
            </div>
          </div>

          <button
            id="share-modal-close-btn"
            type="button"
            className="share-close-btn"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        <div className="share-dialog-body">
          <div className="share-field-header">
            <label htmlFor="share-url-preview" className="share-field-label">
              Compressed Link
            </label>
            {share && !encoding && (
              <span
                id="share-stats-pill"
                className={`share-stats-pill${share.savingsPercent > 0 ? ' is-compact' : ''}`}
              >
                {share.encodedLength.toLocaleString()} chars · {share.savingsPercent}% smaller than JSON
              </span>
            )}
          </div>

          <textarea
            ref={urlInputRef}
            id="share-url-preview"
            className={`share-url-box${encoding ? ' is-loading' : ''}`}
            readOnly
            spellCheck={false}
            value={encoding ? 'Compressing project…' : share ? share.url : ''}
            onFocus={handleSelectAll}
            onClick={handleSelectAll}
            aria-label="Shareable project URL"
          />

          {error && (
            <div className="share-error-banner" role="alert">
              <AlertTriangle size={15} />
              <span>{error}</span>
            </div>
          )}

          {isLongUrl && share && (
            <div className="share-warning-banner" role="note">
              <AlertTriangle size={15} />
              <span>
                This link is {share.url.length.toLocaleString()} characters long. Some chat apps
                truncate very long URLs — for huge multi-stage projects, consider saving a{' '}
                <strong>.woodagram.json</strong> file from Export instead.
              </span>
            </div>
          )}

          <div className="share-actions">
            <button
              id="share-copy-btn"
              type="button"
              className={`share-btn share-btn-primary${copied ? ' is-done' : ''}`}
              disabled={encoding || !share}
              onClick={handleCopy}
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
              <span>{copied ? 'Copied!' : 'Copy Share Link'}</span>
            </button>

            <button
              id="share-addressbar-btn"
              type="button"
              className={`share-btn share-btn-secondary${appliedToBar ? ' is-done' : ''}`}
              disabled={encoding || !share}
              onClick={handlePutInAddressBar}
            >
              {appliedToBar ? <Check size={15} /> : <Globe size={15} />}
              <span>{appliedToBar ? 'In Address Bar' : 'Put in Address Bar'}</span>
            </button>
          </div>

          <p className="share-footnote">
            Everything is packed directly into the link — no server or account needed.
          </p>
        </div>
      </div>
    </div>
  );
}

export default ShareModal;
