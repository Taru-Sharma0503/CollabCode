import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';

const ToastContext = createContext(null);

const STYLES = {
  success: { icon: CheckCircle2, className: 'before:bg-success text-success' },
  error: { icon: AlertTriangle, className: 'before:bg-error text-error' },
  info: { icon: Info, className: 'before:bg-text-muted text-text-muted' }
};

/** In-app notifications that replace blocking window.alert() popups. */
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const show = useCallback(
    (type, message, { duration = type === 'error' ? 6000 : 3500 } = {}) => {
      const id = nextId.current++;
      setToasts((prev) => [...prev.slice(-4), { id, type, message }]);
      setTimeout(() => dismiss(id), duration);
      return id;
    },
    [dismiss]
  );

  const api = useMemo(
    () => ({
      success: (message, opts) => show('success', message, opts),
      error: (message, opts) => show('error', message, opts),
      info: (message, opts) => show('info', message, opts),
      dismiss
    }),
    [show, dismiss]
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        className="fixed bottom-4 left-4 right-4 sm:left-auto z-[60] flex flex-col items-end space-y-2 pointer-events-none"
        role="status"
        aria-live="polite"
      >
        {toasts.map((t) => {
          const { icon: Icon, className } = STYLES[t.type] || STYLES.info;
          return (
            <div
              key={t.id}
              className={`relative pointer-events-auto flex items-start gap-2.5 w-full max-w-sm overflow-hidden pl-4 pr-3 py-2.5 rounded-surface bg-bg-raised border border-border-strong shadow-[0_12px_32px_-8px_rgba(0,0,0,0.6)] animate-fade-in before:absolute before:left-0 before:inset-y-0 before:w-[3px] ${className}`}
            >
              <Icon className="w-4 h-4 mt-0.5 shrink-0" />
              <p className="text-[13px] leading-5 text-text-main flex-1 break-words">{t.message}</p>
              <button
                onClick={() => dismiss(t.id)}
                className="text-text-faint hover:text-text-main shrink-0 mt-0.5"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
