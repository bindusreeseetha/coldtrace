import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, Filter, AlertTriangle, CheckCircle2, XOctagon, Activity, ChevronLeft, ChevronRight } from 'lucide-react';
import { incidentsApi } from '@/services/api';
import type { Incident, IncidentStatus } from '@/types';
import { Card, ErrorState, LoadingState, PageHeader, StatusBadge, Toast } from '@/components/common/ui';

const PAGE_SIZE = 8;

const STAGE_ORDER = [
  'anomaly_detected', 'threshold_crossed', 'incident_created', 'memory_search',
  'recommendation_prepared', 'human_review', 'maintenance_action', 'outcome_verification',
];
const STAGE_LABELS: Record<string, string> = {
  anomaly_detected: 'First abnormal reading',
  threshold_crossed: 'Anomaly threshold crossed',
  incident_created: 'Incident created',
  memory_search: 'Historical memory search',
  recommendation_prepared: 'Recommendation prepared',
  human_review: 'Human review',
  maintenance_action: 'Maintenance action',
  outcome_verification: 'Outcome verification',
};

export function Incidents() {
  const [searchParams] = useSearchParams();
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [search, setSearch] = useState(searchParams.get('search') ?? '');
  const [severity, setSeverity] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<Incident | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [toast, setToast] = useState<{ message: string; kind: 'success' | 'error' | 'info' } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await incidentsApi.list({ search: search || undefined, severity: severity || undefined, status: status || undefined });
      setIncidents(data);
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [search, severity, status]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const filtered = useMemo(() => incidents, [incidents]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const counts = {
    total: incidents.length,
    active: incidents.filter((i) => i.status !== 'resolved').length,
    critical: incidents.filter((i) => i.severity === 'critical' && i.status !== 'resolved').length,
    resolved: incidents.filter((i) => i.status === 'resolved').length,
  };

  const openDetail = async (inc: Incident) => {
    setDetailLoading(true);
    setDetail({ ...inc });
    try {
      setDetail(await incidentsApi.get(inc.id));
    } catch {
      setDetail(inc);
    } finally {
      setDetailLoading(false);
    }
  };

  const changeStatus = async (inc: Incident, newStatus: IncidentStatus) => {
    setUpdating(true);
    try {
      await incidentsApi.updateStatus(inc.id, newStatus);
      const fresh = await incidentsApi.get(inc.id);
      setDetail(fresh);
      await load();
      setToast({ message: `Incident ${inc.code} marked ${newStatus.replace('_', ' ')}`, kind: 'success' });
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Update failed', kind: 'error' });
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Incident Management" subtitle="Track, review and resolve equipment anomalies." />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          { label: 'Total Incidents', value: counts.total, icon: Activity, color: 'var(--info)' },
          { label: 'Active', value: counts.active, icon: AlertTriangle, color: 'var(--warning)' },
          { label: 'Critical (open)', value: counts.critical, icon: XOctagon, color: 'var(--critical)' },
          { label: 'Resolved', value: counts.resolved, icon: CheckCircle2, color: 'var(--normal)' },
        ].map(({ label, value, icon: Icon, color }) => (
          <Card key={label} className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{label}</p>
              <p className="tnum mt-1 text-2xl font-bold" style={{ color }}>{value}</p>
            </div>
            <Icon size={22} style={{ color }} />
          </Card>
        ))}
      </div>

      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="relative min-w-0 flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--disabled)' }} />
            <input
              className="input pl-9"
              placeholder="Search by incident ID or description..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            />
          </div>
          <div className="flex items-center gap-2">
            <Filter size={15} style={{ color: 'var(--disabled)' }} />
            <select className="input !w-auto" value={severity} onChange={(e) => { setSeverity(e.target.value); setPage(1); }}>
              <option value="">All severities</option>
              <option value="warning">Warning</option>
              <option value="critical">Critical</option>
            </select>
            <select className="input !w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
              <option value="">All statuses</option>
              <option value="open">Open</option>
              <option value="in_review">In Review</option>
              <option value="maintenance">Maintenance</option>
              <option value="resolved">Resolved</option>
            </select>
          </div>
        </div>

        {loading ? (
          <LoadingState label="Loading incidents..." />
        ) : error ? (
          <ErrorState error={error} retry={load} />
        ) : pageRows.length === 0 ? (
          <p className="py-12 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
            No incidents match the current filters.
          </p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="text-left text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {['Incident ID', 'Equipment', 'Severity', 'Description', 'Detected', 'Status', ''].map((h) => (
                      <th key={h} className="pb-3 pr-4 font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((inc) => (
                    <tr key={inc.id} className="cursor-pointer transition-colors" style={{ borderTop: '1px solid var(--border)' }} onClick={() => openDetail(inc)}>
                      <td className="py-3 pr-4 font-medium">{inc.code}</td>
                      <td className="py-3 pr-4">{inc.equipment?.code}</td>
                      <td className="py-3 pr-4"><StatusBadge status={inc.severity} /></td>
                      <td className="max-w-[240px] truncate py-3 pr-4" style={{ color: 'var(--text-secondary)' }}>{inc.description}</td>
                      <td className="tnum py-3 pr-4" style={{ color: 'var(--text-secondary)' }}>{new Date(inc.detected_at).toLocaleString()}</td>
                      <td className="py-3 pr-4"><StatusBadge status={inc.status} /></td>
                      <td className="py-3 text-sm font-medium" style={{ color: 'var(--accent)' }}>Details</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {pageCount > 1 && (
              <div className="mt-4 flex items-center justify-end gap-3 text-sm">
                <button className="btn btn-ghost !px-2 !py-1" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  <ChevronLeft size={15} />
                </button>
                <span className="tnum" style={{ color: 'var(--text-secondary)' }}>Page {page} of {pageCount}</span>
                <button className="btn btn-ghost !px-2 !py-1" disabled={page >= pageCount} onClick={() => setPage((p) => p + 1)}>
                  <ChevronRight size={15} />
                </button>
              </div>
            )}
          </>
        )}
      </Card>

      {/* Detail side panel */}
      {detail && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/40" onClick={() => setDetail(null)}>
          <div
            className="h-full w-full max-w-xl overflow-y-auto p-6"
            style={{ backgroundColor: 'var(--card)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-6 flex items-start justify-between">
              <div>
                <h2 className="text-xl font-semibold">{detail.code}</h2>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {detail.equipment?.code} · {detail.facilities?.name ?? '—'} · Detected {new Date(detail.detected_at).toLocaleString()}
                </p>
              </div>
              <div className="flex gap-2">
                <StatusBadge status={detail.severity} />
                <StatusBadge status={detail.status} />
              </div>
            </div>

            {detailLoading && <p className="mb-4 text-xs" style={{ color: 'var(--text-secondary)' }}>Loading full record...</p>}

            <section className="mb-6">
              <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>Description</h3>
              <p className="text-sm">{detail.description}</p>
              {detail.suspected_cause && (
                <p className="mt-2 text-sm" style={{ color: 'var(--text-secondary)' }}>
                  <strong>Suspected cause:</strong> {detail.suspected_cause}
                </p>
              )}
            </section>

            {detail.trigger_readings && (
              <section className="mb-6">
                <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>Triggering readings</h3>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {Object.entries(detail.trigger_readings).map(([k, v]) => (
                    <div key={k} className="rounded-lg p-2.5 text-sm" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}>
                      <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>{k.replace(/_/g, ' ')}</p>
                      <p className="tnum font-semibold capitalize">{String(v)}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="mb-6">
              <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>Timeline</h3>
              {(detail.events ?? []).length === 0 ? (
                <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>No timeline events recorded.</p>
              ) : (
                <div className="relative space-y-4 pl-6">
                  <span className="absolute left-[7px] top-1 h-[calc(100%-8px)] w-px" style={{ backgroundColor: 'var(--border)' }} />
                  {[...detail.events!]
                    .sort((a, b) => STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage))
                    .map((ev) => (
                      <div key={ev.id} className="relative">
                        <span
                          className="absolute -left-6 top-1 h-3.5 w-3.5 rounded-full border-2"
                          style={{ borderColor: 'var(--accent)', backgroundColor: 'var(--card)' }}
                        />
                        <p className="text-sm font-medium">{STAGE_LABELS[ev.stage] ?? ev.stage}</p>
                        <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>{ev.description}</p>
                        <p className="tnum mt-0.5 text-[10px]" style={{ color: 'var(--disabled)' }}>
                          {new Date(ev.created_at).toLocaleString()} · {ev.actor}
                        </p>
                      </div>
                    ))}
                </div>
              )}
            </section>

            {detail.status !== 'resolved' && (
              <section className="mb-6">
                <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>Update status</h3>
                <div className="flex flex-wrap gap-2">
                  {(['open', 'in_review', 'maintenance', 'resolved'] as IncidentStatus[]).map((s) => (
                    <button
                      key={s}
                      className="btn btn-ghost !px-3 !py-1.5 text-xs capitalize"
                      disabled={updating || detail.status === s}
                      onClick={() => changeStatus(detail, s)}
                    >
                      {s.replace('_', ' ')}
                    </button>
                  ))}
                </div>
              </section>
            )}

            <button className="btn btn-primary w-full" onClick={() => setDetail(null)}>Close</button>
          </div>
        </div>
      )}

      {toast && <Toast message={toast.message} kind={toast.kind} onDone={() => setToast(null)} />}
    </div>
  );
}
