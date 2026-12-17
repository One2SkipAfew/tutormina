/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';

// ---------------------------------------------------------------------------
// Toasts — short, plain-language confirmations at the bottom of the screen.
// ---------------------------------------------------------------------------

type ToastTone = 'success' | 'error' | 'info';
interface Toast { id: number; tone: ToastTone; text: string }

const ToastContext = createContext<(text: string, tone?: ToastTone) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const show = useCallback((text: string, tone: ToastTone = 'success') => {
    const id = nextId.current++;
    setToasts(t => [...t, { id, tone, text }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), tone === 'error' ? 7000 : 4000);
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="sch-toasts" role="status" aria-live="polite">
        {toasts.map(t => (
          <div key={t.id} className={`sch-toast sch-toast-${t.tone}`}>
            {t.tone === 'success' ? <CheckCircle2 size={22} /> : t.tone === 'error' ? <AlertTriangle size={22} /> : <Info size={22} />}
            <span>{t.text}</span>
            <button aria-label="Dismiss" onClick={() => setToasts(x => x.filter(y => y.id !== t.id))}><X size={18} /></button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const show = useContext(ToastContext);
  // Memoised so callers can list the returned object in effect/callback dependency arrays
  // without re-running them on every render.
  return useMemo(() => ({
    success: (text: string) => show(text, 'success'),
    error: (err: unknown) => show(err instanceof Error ? err.message : String(err), 'error'),
    info: (text: string) => show(text, 'info'),
  }), [show]);
}

// ---------------------------------------------------------------------------
// Modal — a centred dialog on desktop, a bottom sheet on phones.
// ---------------------------------------------------------------------------

export function Modal({ title, onClose, children, footer, wide }: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);

  return (
    <div className="sch-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`sch-modal ${wide ? 'sch-modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="sch-modal-head">
          <h2>{title}</h2>
          <button className="sch-icon-btn" onClick={onClose} aria-label="Close"><X size={24} /></button>
        </div>
        <div className="sch-modal-body">{children}</div>
        {footer && <div className="sch-modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Small layout pieces
// ---------------------------------------------------------------------------

export function PageHeader({ title, subtitle, actions, icon }: { title: string; subtitle?: string; actions?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="sch-page-head">
      <div className="sch-page-title">
        {icon && <span className="sch-page-icon">{icon}</span>}
        <div>
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="sch-page-actions">{actions}</div>}
    </div>
  );
}

export function Empty({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="sch-empty">
      {icon && <div className="sch-empty-icon">{icon}</div>}
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return <div className="sch-loading"><div className="sch-spinner" /><span>{label}</span></div>;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="sch-field">
      <span className="sch-field-label">{label}</span>
      {children}
      {hint && <span className="sch-field-hint">{hint}</span>}
    </label>
  );
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'great' | 'good' | 'ok' | 'low' | 'role' }) {
  return <span className={`sch-badge sch-badge-${tone}`}>{children}</span>;
}
