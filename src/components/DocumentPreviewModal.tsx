import React from 'react';
import { Download, FileText, X } from 'lucide-react';
import { isInlinePreviewable } from '../lib/constants';

export interface PreviewDocumentData {
  title: string;
  filename: string;
  mimeType: string;
  url: string;
}

interface DocumentPreviewModalProps {
  doc: PreviewDocumentData | null;
  onClose: () => void;
}

export const DocumentPreviewModal: React.FC<DocumentPreviewModalProps> = ({ doc, onClose }) => {
  if (!doc) return null;

  const previewKind = isInlinePreviewable(doc.mimeType, doc.filename);

  const handleDownload = () => {
    const link = document.createElement('a');
    link.href = doc.url;
    link.download = doc.filename;
    link.rel = 'noopener noreferrer';
    link.target = '_blank';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#071528]/75 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="doc-preview-modal-title"
    >
      <div className="bg-white border border-[#DFE4EC] rounded-lg w-full max-w-5xl h-[86vh] flex flex-col shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#DFE4EC] flex items-center justify-between gap-4 bg-[#F4F6F9]/70 shrink-0">
          <div className="min-w-0">
            <h3
              id="doc-preview-modal-title"
              className="text-sm font-display font-bold text-[#0B1F3A] truncate"
            >
              {doc.title}
            </h3>
            <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">{doc.filename}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0B1F3A] hover:bg-[#153156] text-white rounded-md"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh File</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-500 hover:text-[#0B1F3A] rounded hover:bg-slate-200/70"
              aria-label="Tutup pratinjau"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 bg-slate-100 overflow-auto flex items-center justify-center">
          {previewKind === 'pdf' ? (
            <iframe
              src={doc.url}
              title={doc.filename}
              className="w-full h-full border-0 bg-white"
            />
          ) : previewKind === 'image' ? (
            <div className="p-4 w-full h-full flex items-center justify-center">
              <img
                src={doc.url}
                alt={doc.filename}
                className="max-w-full max-h-full object-contain rounded shadow-sm bg-white"
              />
            </div>
          ) : (
            <div className="p-8 text-center space-y-3 max-w-md">
              <FileText className="w-10 h-10 text-slate-400 mx-auto" />
              <p className="text-sm font-semibold text-[#0B1F3A]">
                Pratinjau langsung tidak tersedia untuk format file ini
              </p>
              <p className="text-xs text-slate-600">
                File Excel, Word, atau ZIP dapat diunduh secara aman untuk dibuka di perangkat Anda.
              </p>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0B1F3A] text-white rounded-md hover:bg-[#153156]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh {doc.filename}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
