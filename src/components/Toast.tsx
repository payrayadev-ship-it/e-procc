import React, { useEffect } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  description?: string;
}

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-5 right-5 z-50 flex flex-col gap-2.5 max-w-sm w-full pointer-events-none"
      aria-live="polite"
    >
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
};

const ToastItem: React.FC<{ toast: ToastMessage; onDismiss: (id: string) => void }> = ({
  toast,
  onDismiss,
}) => {
  useEffect(() => {
    const timer = window.setTimeout(() => onDismiss(toast.id), 5500);
    return () => window.clearTimeout(timer);
  }, [toast.id, onDismiss]);

  const icon =
    toast.type === 'success' ? (
      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
    ) : toast.type === 'error' ? (
      <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
    ) : (
      <Info className="w-4 h-4 text-[#0B1F3A] shrink-0 mt-0.5" />
    );

  return (
    <div className="pointer-events-auto bg-white border border-[#DFE4EC] rounded-lg shadow-lg p-3.5 flex items-start gap-3 transition-opacity">
      {icon}
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-[#0F172A] leading-snug">{toast.title}</p>
        {toast.description && (
          <p className="text-xs text-slate-600 mt-1 leading-relaxed">{toast.description}</p>
        )}
      </div>
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        className="text-slate-400 hover:text-slate-700 p-0.5 shrink-0"
        aria-label="Tutup notifikasi"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
