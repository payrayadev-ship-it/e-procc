import React from 'react';
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  XCircle,
  Ban,
  FileEdit,
  Send,
  SearchCheck,
  ShieldAlert,
} from 'lucide-react';
import { ContractorStatus, DocumentVerificationStatus } from '../types/contractor';
import { DOC_STATUS_META, STATUS_META } from '../lib/constants';

export const StatusLabel: React.FC<{ status: ContractorStatus; showIcon?: boolean }> = ({
  status,
  showIcon = true,
}) => {
  const meta = STATUS_META[status] ?? {
    label: status,
    textClass: 'text-slate-700',
    dotColor: '#64748B',
    description: '',
  };

  const renderIcon = () => {
    const cls = 'w-3.5 h-3.5 shrink-0';
    switch (status) {
      case 'APPROVED':
        return <CheckCircle2 className={cls} />;
      case 'SUBMITTED':
        return <Send className={cls} />;
      case 'UNDER_REVIEW':
        return <SearchCheck className={cls} />;
      case 'REVISION_REQUIRED':
        return <AlertTriangle className={cls} />;
      case 'PENDING_APPROVAL':
        return <Clock className={cls} />;
      case 'REJECTED':
        return <XCircle className={cls} />;
      case 'SUSPENDED':
        return <Ban className={cls} />;
      case 'EXPIRED':
        return <ShieldAlert className={cls} />;
      default:
        return <FileEdit className={cls} />;
    }
  };

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${meta.textClass}`}>
      {showIcon && renderIcon()}
      <span>{meta.label}</span>
    </span>
  );
};

export const DocStatusLabel: React.FC<{ status: DocumentVerificationStatus }> = ({ status }) => {
  const meta = DOC_STATUS_META[status];
  const cls = 'w-3.5 h-3.5 shrink-0';
  const icon =
    status === 'VERIFIED' ? (
      <CheckCircle2 className={cls} />
    ) : status === 'REVISION_REQUIRED' ? (
      <AlertTriangle className={cls} />
    ) : status === 'REJECTED' ? (
      <XCircle className={cls} />
    ) : (
      <Clock className={cls} />
    );

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${meta.textClass}`}>
      {icon}
      <span>{meta.label}</span>
    </span>
  );
};
