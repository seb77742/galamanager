import { useEffect } from 'react';
import { X, LoaderCircle, Inbox } from 'lucide-react';
import { initials } from '../lib/format.js';
import { DEVICE_KIND_MAP } from '../lib/devices.js';

const STATUS_MAP = {
  geplant: ['Geplant', 'blue'],
  laufend: ['Laufend', 'green'],
  pausiert: ['Pausiert', 'amber'],
  abgeschlossen: ['Abgeschlossen', 'gray'],
  eingereicht: ['Offen', 'amber'],
  genehmigt: ['Genehmigt', 'green'],
  abgelehnt: ['Abgelehnt', 'red'],
};

export function StatusBadge({ status }) {
  const [label, tone] = STATUS_MAP[status] || [status, 'gray'];
  return (
    <span className={`badge badge-${tone}`}>
      <span className="badge-dot" />
      {label}
    </span>
  );
}

export function RoleBadge({ role }) {
  const label = role === 'admin' ? 'Admin' : role === 'bauleiter' ? 'Bauleitung' : 'Mitarbeiter';
  return <span className={`role-pill role-${role}`}>{label}</span>;
}

export function DeviceKindBadge({ kind }) {
  const k = DEVICE_KIND_MAP[kind] || { label: kind || '–', tone: 'gray' };
  return (
    <span className={`badge badge-${k.tone}`}>
      <span className="badge-dot" />
      {k.label}
    </span>
  );
}

export function Avatar({ name, color = '#2f855a', size = 36 }) {
  return (
    <span
      className="avatar"
      style={{ width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.36)), background: color }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

export function Loading({ label = 'Wird geladen …' }) {
  return (
    <div className="loading">
      <LoaderCircle size={26} className="spin" />
      <span>{label}</span>
    </div>
  );
}

export function FullScreenLoading() {
  return (
    <div className="fullscreen-loading">
      <div className="brand-mark">
        <svg viewBox="0 0 64 64" width="34" height="34" aria-hidden="true">
          <path d="M48 12c-18 1-30 9-30 24 0 7 5 13 12 14 14 1 19-17 18-38Z" fill="#86efac" />
          <path d="M14 54c5-15 13-24 25-31" stroke="#14532d" strokeWidth="4" strokeLinecap="round" fill="none" />
        </svg>
      </div>
      <LoaderCircle size={24} className="spin" />
    </div>
  );
}

export function EmptyState({ icon: Icon = Inbox, title, text, action }) {
  return (
    <div className="empty-state">
      <div className="empty-icon">
        <Icon size={26} />
      </div>
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

export function Modal({ title, subtitle, onClose, children, footer, size = 'md' }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return (
    <div
      className="modal-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className={`modal modal-${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Schließen">
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  title,
  children,
  confirmLabel = 'Löschen',
  cancelLabel = 'Abbrechen',
  onConfirm,
  onCancel,
  busy = false,
  tone = 'danger',
  error,
}) {
  return (
    <Modal
      title={title}
      onClose={busy ? undefined : onCancel}
      size="sm"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button type="button" className={`btn btn-${tone}`} onClick={onConfirm} disabled={busy}>
            {busy ? 'Bitte warten …' : confirmLabel}
          </button>
        </>
      }
    >
      <div className="confirm-text">{children}</div>
      {error && <div className="alert alert-error">{error}</div>}
    </Modal>
  );
}

export function Field({ label, hint, children, className = '', required = false }) {
  return (
    <label className={`field ${className}`}>
      <span className="field-label">
        {label}
        {required && <span className="req">*</span>}
      </span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function ColorPicker({ value, onChange, colors }) {
  return (
    <div className="color-picker" role="radiogroup" aria-label="Farbe wählen">
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value === c}
          aria-label={`Farbe ${c}`}
          className={`color-dot ${value === c ? 'is-active' : ''}`}
          style={{ background: c }}
          onClick={() => onChange(c)}
        />
      ))}
    </div>
  );
}
