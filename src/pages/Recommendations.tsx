import { useCallback, useEffect, useState } from 'react';
import {
  Sparkles, CheckCircle2, XCircle, ClipboardList, History, ThumbsUp, ThumbsDown, Search, FlaskConical,
} from 'lucide-react';
import { recommendationsApi, memoryApi } from '@/services/api';
import type { MemoryStatus } from '@/services/api';
import type { Recommendation } from '@/types';
import {
  Card, ConfirmDialog, ErrorState, LoadingState, PageHeader, SectionTitle, StatusBadge, Toast, Spinner,
} from '@/components/common/ui';

const STATUS_CARDS = [
  { key: 'total', label: 'Total Recommendations', color: 'var(--accent)' },
  { key: 'pending_review', label: 'Pending Review', color: 'var(--warning)' },
  { key: 'approved', label: 'Approved', color: 'var(--info)' },
  { key: 'rejected', label: 'Rejected', color: 'var(--critical)' },
  { key: 'completed', label: 'Completed', color: 'var(--info)' },
  { key: 'verified', label: 'Verified Outcomes', color: 'var(--normal)' },
] as const;

export function Recommendations() {
  const [recs, setRecs] = useState<Recommendation[]>([]);
  const [memoryStatus, setMemoryStatus] = useState<MemoryStatus['status']>('configuration_required');
  const [selected, setSelected] = useState<Recommendation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; kind: 'success' | 'error' | 'info' } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [data, memStatus] = await Promise.all([
        recommendationsApi.list(),
        memoryApi.status().catch(() => null),
      ]);
      setRecs(data);
      if (memStatus) setMemoryStatus(memStatus.status);
      setError(null);
      if (selected) {
        const fresh = data.find((r) => r.id === selected.id);
        if (fresh) setSelected(fresh);
      }
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [selected]);

  useEffect(() => { load(); }, []); // initial

  const openDetail = async (rec: Recommendation) => {
    setSelected(rec);
    setNote('');
    try {
      setSelected(await recommendationsApi.get(rec.id));
    } catch { /* keep summary */ }
  };

  const act = async (fn: () => Promise<unknown>, msg: string) => {
    setBusy(true);
    try {
      await fn();
      await load();
      setToast({ message: msg, kind: 'success' });
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Action failed', kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState label="Loading recommendations..." />;
  if (error) return <ErrorState error={error} retry={load} />;

  const counts: Record<string, number> = {
    total: recs.length,
    pending_review: recs.filter((r) => r.status === 'pending_review').length,
    approved: recs.filter((r) => r.status === 'approved').length,
    rejected: recs.filter((r) => r.status === 'rejected').length,
    completed: recs.filter((r) => r.status === 'completed').length,
    verified: recs.filter((r) => r.status === 'verified_successful').length,
  };

  return (
    <div className="space-y-6">
      <PageHeader title="AI Recommendations" subtitle="Explainable, evidence-based maintenance suggestions with human approval." />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
        {STATUS_CARDS.map(({ key, label, color }) => (
          <Card key={key}>
            <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{label}</p>
            <p className="tnum mt-1 text-2xl font-bold" style={{ color }}>{counts[key]}</p>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* List */}
        <Card>
          <SectionTitle>Recommendations</SectionTitle>
          {recs.length === 0 ? (
            <p className="py-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
              No recommendations yet. They are generated automatically when an incident is detected and historical memory is recalled.
            </p>
          ) : (
            <div className="space-y-3">
              {recs.map((rec) => (
                <div
                  key={rec.id}
                  className="cursor-pointer rounded-lg p-4 transition-shadow hover:shadow-md"
                  style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}
                  onClick={() => openDetail(rec)}
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold">{rec.code}</p>
                    <StatusBadge status={rec.status} />
                  </div>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {rec.equipment?.code} · Incident {rec.incidents?.code}
                  </p>
                  <p className="mt-2 line-clamp-2 text-sm">{rec.recommended_action}</p>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Detail */}
        <div>
          {!selected ? (
            <Card className="flex h-full items-center justify-center">
              <p className="py-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
                Select a recommendation to review evidence and decide.
              </p>
            </Card>
          ) : (
            <Card>
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold">{selected.code}</h2>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {selected.equipment?.code} · Created {new Date(selected.created_at).toLocaleString()}
                  </p>
                </div>
                <StatusBadge status={selected.status} />
              </div>

              {/* A. Current evidence */}
              <section className="mb-5">
                <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
                  <ClipboardList size={14} /> A. Current evidence
                </h3>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {selected.current_evidence && Object.entries(selected.current_evidence).map(([k, v]) => (
                    <div key={k} className="rounded-lg p-2.5" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}>
                      <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>{k.replace(/_/g, ' ')}</p>
                      <p className="tnum text-sm font-semibold capitalize">{String(v)}</p>
                    </div>
                  ))}
                </div>
              </section>

              {/* B. Historical experience */}
              <section className="mb-5">
                <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
                  <History size={14} /> B. Historical experience
                </h3>
                <p className="rounded-lg p-3 text-sm" style={{ backgroundColor: 'var(--bg)' }}>
                  {selected.historical_experience
                    ? selected.historical_experience.source === 'hindsight'
                      ? `${selected.historical_experience.successful ?? 0} previously successful and ${selected.historical_experience.failed ?? 0} failed intervention(s) recalled from the live Hindsight memory bank.`
                      : memoryStatus === 'connected'
                        ? `${selected.historical_experience.successful ?? 0} previously successful and ${selected.historical_experience.failed ?? 0} failed intervention(s) recalled from Hindsight memory.`
                        : `${selected.historical_experience.successful ?? 0} previously successful and ${selected.historical_experience.failed ?? 0} failed intervention(s) retrieved from this system's own retained records${memoryStatus === 'unavailable' ? ' (Hindsight currently unreachable)' : ' (demo mode — Hindsight not configured)'}.`
                    : 'No historical experience was recalled for this incident; the recommendation is based on general investigative steps, not fabricated memory.'}
                </p>
              </section>

              {/* C. Recommended action */}
              <section className="mb-5">
                <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
                  <Sparkles size={14} /> C. Recommended action
                </h3>
                <p className="rounded-lg p-3 text-sm font-medium" style={{ backgroundColor: 'var(--accent-soft)' }}>{selected.recommended_action}</p>
                <p className="mt-2 text-sm" style={{ color: 'var(--text-secondary)' }}>{selected.reasoning}</p>
                {selected.risk_assessment && (
                  <p className="mt-2 flex items-start gap-2 rounded-lg p-3 text-sm" style={{ backgroundColor: 'var(--bg)' }}>
                    <FlaskConical size={15} className="mt-0.5 shrink-0" style={{ color: 'var(--warning)' }} />
                    {selected.risk_assessment}
                  </p>
                )}
                <p className="mt-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Required human verification: a technician must confirm recovery with new readings before any outcome is marked successful.
                </p>
              </section>

              {/* Review trail */}
              {(selected.reviews ?? []).length > 0 && (
                <section className="mb-5">
                  <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>Review trail</h3>
                  <div className="space-y-2">
                    {selected.reviews!.map((rv) => (
                      <div key={rv.id} className="rounded-lg p-2.5 text-xs" style={{ backgroundColor: 'var(--bg)' }}>
                        <strong className="capitalize">{rv.action.replace(/_/g, ' ')}</strong> by {rv.reviewer} · {new Date(rv.created_at).toLocaleString()}
                        {rv.note && <p style={{ color: 'var(--text-secondary)' }}>Note: {rv.note}</p>}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Actions */}
              {selected.status === 'pending_review' && (
                <div className="space-y-3">
                  <textarea
                    className="input"
                    rows={2}
                    placeholder="Review note (required to reject)"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                  <div className="flex flex-wrap gap-2">
                    <button className="btn btn-primary" disabled={busy} onClick={() => act(() => recommendationsApi.approve(selected.id, note || undefined), 'Recommendation approved')}>
                      <ThumbsUp size={15} /> Approve
                    </button>
                    <button className="btn btn-ghost" style={{ color: 'var(--critical)' }} disabled={busy} onClick={() => setRejectOpen(true)}>
                      <ThumbsDown size={15} /> Reject
                    </button>
                  </div>
                </div>
              )}
              {selected.status !== 'pending_review' && (
                <p className="rounded-lg p-3 text-xs" style={{ backgroundColor: 'var(--bg)', color: 'var(--text-secondary)' }}>
                  This recommendation has been reviewed. Follow-up maintenance and outcome verification happen in Maintenance History.
                </p>
              )}
            </Card>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={rejectOpen}
        title="Reject recommendation?"
        message="A review note is required to reject a recommendation. The incident will remain open for manual handling."
        confirmLabel="Reject"
        danger
        onCancel={() => setRejectOpen(false)}
        onConfirm={() => {
          if (!note.trim()) {
            setToast({ message: 'A review note is required to reject', kind: 'error' });
            return;
          }
          setRejectOpen(false);
          act(() => recommendationsApi.reject(selected!.id, note), 'Recommendation rejected');
        }}
      />

      {toast && <Toast message={toast.message} kind={toast.kind} onDone={() => setToast(null)} />}
      {busy && <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/20"><Spinner className="!h-8 !w-8" /></div>}
    </div>
  );
}
