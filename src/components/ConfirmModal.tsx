import React from 'react';
import { X } from 'lucide-react';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  variant?: 'navy' | 'danger' | 'gold';
  loading?: boolean;
  onConfirm: () => void;
  onClose: () => void;
  maxWidthClass?: string;
  children?: React.ReactNode;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Batal',
  variant = 'navy',
  loading = false,
  onConfirm,
  onClose,
  maxWidthClass = 'max-w-lg',
  children,
}) => {
  if (!open) return null;

  const confirmClass =
    variant === 'danger'
      ? 'bg-red-700 hover:bg-red-800 text-white'
      : variant === 'gold'
      ? 'bg-[#B88A2E] hover:bg-[#936D21] text-white'
      : 'bg-[#0B1F3A] hover:bg-[#153156] text-white';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#071528]/60 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div className={`bg-white border border-[#DFE4EC] rounded-lg ${maxWidthClass} w-full shadow-xl overflow-hidden`}>
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-[#DFE4EC]">
          <div>
            <h3 id="confirm-modal-title" className="text-base font-display font-semibold text-[#0B1F3A]">
              {title}
            </h3>
            <p className="text-sm text-slate-600 mt-1 leading-relaxed">{description}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 p-1 -mr-1"
            aria-label="Tutup dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {children && <div className="px-6 py-4">{children}</div>}
        <div className="flex items-center justify-end gap-3 px-6 py-4 bg-[#F4F6F9] border-t border-[#DFE4EC]">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-[#DFE4EC] rounded-md hover:bg-slate-50 transition-colors disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`px-4 py-2 text-sm font-medium rounded-md transition-colors disabled:opacity-50 ${confirmClass}`}
          >
            {loading ? 'Memproses...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
