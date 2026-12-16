import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { X, AlertTriangle, CheckCircle, Info } from 'lucide-react';
import { ApiRequestError } from '@/services/api/client';

export function StatusBadge({ status, size = 'md' }: { status: string; size?: 'sm' | 'md' }) {
  const map: Record<string, { color: string; label: string }> = {
    normal: { color: '#16A36A', label: 'Normal' },
    warning: { color: '#F4B740', label: 'Warning' },
    critical: { color: '#E34D59', label: 'Critical' },
    open: { color: '#E34D59', label: 'Open' },
    in_review: { color: '#3987E8', label: 'In Review' },
    maintenance: { color: '#F4B740', label: 'Maintenance' },
    resolved: { color: '#16A36A', label: 'Resolved' },
    pending_review: { color: '#F4B740', label: 'Pending Review' },
    approved: { color: '#3987E8', label: 'Approved' },
    rejected: { color: '#E34D59', label: 'Rejected' },
    in_progress: { color: '#F4B740', label: 'In Progress' },
    completed: { color: '#3987E8', label: 'Completed' },
    verified_successful: { color: '#16A36A', label: 'Verified Successful' },
    verified_failed: { color: '#E34D59', label: 'Verified Failed' },
    failed: { color: '#E34D59', label: 'Failed' },
    unable_to_determine: { color: '#94A3B8', label: 'Unable to Determine' },
    proposed: { color: '#94A3B8', label: 'Proposed' },
    running: { color: '#16A36A', label: 'Running' },
    paused: { color: '#F4B740', label: 'Paused' },
    stopped: { color: '#94A3B8', label: 'Stopped' },
  };
  const cfg = map[status] ?? { color: '#94A3B8', label: status.replace(/_/g, ' ') };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium ${size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'}`}
      style={{ color: cfg.color, borderColor: `${cfg.color}55`, backgroundColor: `${cfg.color}14` }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: cfg.color }} />
      {cfg.label}
    </span>
  );
}

export function Card({ children, className = '', onClick }: { children: ReactNode; className?: string; onClick?: () => void }) {
  return (
    <div
      className={`card p-5 ${onClick ? 'cursor-pointer transition-shadow hover:shadow-md' : ''} ${className}`}
      onClick={onClick}
    >
      {children}
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between">
      <h2 className="text-lg font-semibold" style={{ color: 'var(--text)' }}>{children}</h2>
      {action}
    </div>
  );
}

export function Spinner({ className = '' }: { className?: string }) {
  return (
    <div
      className={`h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent ${className}`}
      style={{ color: 'var(--accent)' }}
    />
  );
}

export function LoadingState({ label = 'Loading...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-16">
      <Spinner />
      <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>{label}</p>
    </div>
  );
}

export function EmptyState({ icon, title, description, action }: { icon?: ReactNode; title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
      {icon && <div style={{ color: 'var(--disabled)' }}>{icon}</div>}
      <p className="font-medium" style={{ color: 'var(--text)' }}>{title}</p>
      {description && <p className="max-w-sm text-sm" style={{ color: 'var(--text-secondary)' }}>{description}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  const message = error instanceof ApiRequestError ? error.message : 'Something went wrong.';
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
      <AlertTriangle size={28} style={{ color: 'var(--critical)' }} />
      <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>{message}</p>
      {retry && (
        <button className="btn btn-ghost" onClick={retry}>Try again</button>
      )}
    </div>
  );
}

export function ConfirmDialog({
  open, title, message, confirmLabel = 'Confirm', onConfirm, onCancel, danger = false,
}: {
  open: boolean; title: string; message: string; confirmLabel?: string;
  onConfirm: () => void; onCancel: () => void; danger?: boolean;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onCancel}>
      <div className="card w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            {danger && <AlertTriangle size={20} style={{ color: 'var(--critical)' }} />}
            <h3 className="text-base font-semibold">{title}</h3>
          </div>
          <button onClick={onCancel} aria-label="Close" style={{ color: 'var(--text-secondary)' }}>
            <X size={18} />
          </button>
        </div>
        <p className="mb-6 text-sm" style={{ color: 'var(--text-secondary)' }}>{message}</p>
        <div className="flex justify-end gap-3">
          <button className="btn btn-ghost" onClick={onCancel}>Cancel</button>
          <button
            className="btn text-white"
            style={{ backgroundColor: danger ? 'var(--critical)' : 'var(--accent)' }}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function Toast({ message, kind, onDone }: { message: string; kind: 'success' | 'error' | 'info'; onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, 4000);
    return () => clearTimeout(t);
  }, [onDone]);
  const color = kind === 'success' ? 'var(--normal)' : kind === 'error' ? 'var(--critical)' : 'var(--info)';
  const Icon = kind === 'success' ? CheckCircle : kind === 'error' ? AlertTriangle : Info;
  return (
    <div
      className="fixed bottom-6 right-6 z-50 flex items-center gap-3 rounded-xl px-4 py-3 text-sm shadow-lg"
      style={{ backgroundColor: 'var(--card-elevated)', border: `1px solid ${color}55`, color: 'var(--text)' }}
      role="status"
    >
      <Icon size={18} style={{ color }} />
      {message}
    </div>
  );
}

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <div className="mb-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold" style={{ color: 'var(--text)' }}>{title}</h1>
          {subtitle && <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>{subtitle}</p>}
        </div>
        {children && <div className="flex items-center gap-3">{children}</div>}
      </div>
    </div>
  );
}
