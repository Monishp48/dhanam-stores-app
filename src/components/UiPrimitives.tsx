import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { CheckCircle2, AlertCircle, Info, X, Package } from 'lucide-react';
import { resolveApiUrl } from '../lib/api';

interface ToastItem {
  id: number;
  type: 'success' | 'error' | 'info';
  message: string;
}

interface ToastContextValue {
  notify: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const ToastContext = createContext<ToastContextValue>({ notify: () => {} });

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const notify = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div className="fixed bottom-4 right-4 z-[80] flex flex-col gap-2 max-w-sm w-full pointer-events-none no-print px-4 sm:px-0">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="ds-slide-up pointer-events-auto flex items-start gap-2.5 bg-white border border-[#E6E2D3] shadow-lg rounded-xl px-3.5 py-3 text-sm text-[#252B27]"
          >
            {t.type === 'success' && <CheckCircle2 className="w-4 h-4 text-[#39865A] shrink-0 mt-0.5" />}
            {t.type === 'error' && <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />}
            {t.type === 'info' && <Info className="w-4 h-4 text-[#174D35] shrink-0 mt-0.5" />}
            <span className="flex-1 leading-snug">{t.message}</span>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
              className="text-[#5A635C] hover:text-[#252B27] p-0.5"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  children: ReactNode;
  footer?: ReactNode;
}

const SIZE_CLASSES: Record<NonNullable<ModalProps['size']>, string> = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
  '2xl': 'max-w-5xl',
};

export function Modal({ open, onClose, title, subtitle, size = 'md', children, footer }: ModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="ds-fade-in fixed inset-0 bg-[#252B27]/50 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <div
        className={`ds-slide-up relative z-10 w-full ${SIZE_CLASSES[size]} bg-white rounded-2xl border border-[#E6E2D3] shadow-2xl flex flex-col max-h-[90vh]`}
      >
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-[#E6E2D3] shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-[#252B27] truncate">{title}</h2>
            {subtitle && <p className="text-xs text-[#5A635C] mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#5A635C] hover:text-[#252B27] hover:bg-[#FAF8F0] transition-colors shrink-0"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto flex-1">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-[#E6E2D3] bg-[#FAF8F0] rounded-b-2xl shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

// Clean Zero-Pill semantic text status indicator (never color-only, never pill badge spam)
export function StatusText({ status }: { status: string }) {
  const normalized = status.toLowerCase();
  let colorClass = 'text-[#5A635C]';
  if (['paid', 'delivered', 'completed', 'available', 'confirmed', 'active'].includes(normalized)) {
    colorClass = 'text-[#39865A]';
  } else if (
    ['pending', 'pending approval', 'verification required', 'preparing', 'scheduled', 'out for delivery', 'printing', 'approved', 'accepted', 'ready for dispatch', 'order placed', 'low stock'].includes(normalized)
  ) {
    colorClass = 'text-[#9F7318]';
  } else if (['failed', 'cancelled', 'rejected', 'refunded', 'out of stock', 'overdue', 'inactive'].includes(normalized)) {
    colorClass = 'text-red-700';
  }
  return <span className={`text-xs font-medium whitespace-nowrap ${colorClass}`}>{status}</span>;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-6">
      <div className="w-11 h-11 rounded-xl bg-[#FAF8F0] border border-[#E6E2D3] text-[#174D35] flex items-center justify-center mb-3">
        {icon || <Package className="w-5 h-5" />}
      </div>
      <h3 className="text-sm font-semibold text-[#252B27]">{title}</h3>
      <p className="text-xs text-[#5A635C] mt-1 max-w-sm leading-relaxed">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function SafeImage({
  src,
  alt,
  className = '',
  fallbackLabel,
}: {
  src?: string | null;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}) {
  const [failed, setFailed] = useState(false);

  const resolvedSrc = resolveApiUrl(src);

  if (!resolvedSrc || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#F3EFE0] text-[#5A635C] select-none ${className}`}
        aria-label={alt}
      >
        <Package className="w-6 h-6 opacity-60 text-[#174D35]" />
        {fallbackLabel && (
          <span className="mt-1 text-[11px] font-medium text-[#5A635C] px-2 text-center line-clamp-1">
            {fallbackLabel}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function TableSkeleton({ rows = 5, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="divide-y divide-[#E6E2D3]/60">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="grid gap-4 px-4 py-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {Array.from({ length: cols }).map((__, c) => (
            <div key={c} className="h-4 bg-[#F3EFE0] rounded animate-pulse" />
          ))}
        </div>
      ))}
    </div>
  );
}

interface ConfirmModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  message: string;
  confirmLabel?: string;
  tone?: 'danger' | 'primary';
  busy?: boolean;
}

export function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Confirm',
  tone = 'danger',
  busy = false,
}: ConfirmModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="h-9 px-3.5 rounded-lg border border-[#E6E2D3] bg-white hover:bg-[#FAF8F0] text-xs font-medium text-[#252B27] transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`h-9 px-4 rounded-lg text-white text-xs font-medium disabled:opacity-60 transition-colors ${
              tone === 'danger' ? 'bg-red-700 hover:bg-red-800' : 'bg-[#174D35] hover:bg-[#113B29]'
            }`}
          >
            {busy ? 'Please wait...' : confirmLabel}
          </button>
        </>
      }
    >
      <p className="text-xs text-[#5A635C] leading-relaxed">{message}</p>
    </Modal>
  );
}
