import { useCallback, useEffect, useState } from 'react';
import {
  BrainCircuit, Database, CheckCircle2, XCircle, Wrench, AlertTriangle, RefreshCw, History, Layers,
} from 'lucide-react';
import { incidentsApi, memoryApi } from '@/services/api';
import type { Incident, MemoryEvent } from '@/types';
import type { MemoryStatus } from '@/services/api';
import { Card, ErrorState, LoadingState, PageHeader, SectionTitle, StatusBadge, Toast } from '@/components/common/ui';

const CATEGORIES = [
  { key: 'historical', label: 'Historical Incidents', icon: History },
  { key: 'patterns', label: 'Warning Patterns', icon: AlertTriangle },
  { key: 'interventions', label: 'Maintenance Interventions', icon: Wrench },
  { key: 'success', label: 'Successful Outcomes', icon: CheckCircle2 },
  { key: 'failed', label: 'Failed Outcomes', icon: XCircle },
] as const;

interface Reflection {
  current_evidence: Record<string, unknown> | null;
  historical_successes: { incident: string; action: string; outcome: string }[];
  historical_failures: { incident: string; action: string; outcome: string }[];
  differences?: string;
  missing_evidence?: string[];
  uncertainty?: string;
  summary?: string;
  evidence?: { id: string; text: string; type: string }[];
  source?: string;
  error?: string;
}

function StatusPill({ status }: { status: MemoryStatus['status'] }) {
  const config = {
    connected: { label: 'LIVE — Hindsight connected', color: 'var(--normal)', bg: '#22C55E14', border: '#22C55E55' },
    configuration_required: { label: 'DEMO MODE — Hindsight not configured', color: 'var(--warning)', bg: '#F4B74014', border: '#F4B74055' },
    unavailable: { label: 'DISCONNECTED — service unreachable', color: 'var(--critical)', bg: '#EF444414', border: '#EF444455' },
  }[status];
  return (
    <span className="rounded-full border px-3 py-1 text-xs font-semibold" style={{ color: config.color, borderColor: config.border, backgroundColor: config.bg }}>
      {config.label}
    </span>
  );
}

export function Memory() {
  const [status, setStatus] = useState<MemoryStatus | null>(null);
  const [history, setHistory] = useState<MemoryEvent[]>([]);
  const [selectedIncident, setSelectedIncident] = useState<string>('');
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [searchResult, setSearchResult] = useState<{ memories: MemoryEvent[]; mode: string } | null>(null);
  const [reflection, setReflection] = useState<Reflection | null>(null);
  const [category, setCategory] = useState<string>('historical');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState<'search' | 'reflect' | null>(null);
  const [toast, setToast] = useState<{ message: string; kind: 'success' | 'error' | 'info' } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [statusResult, historyResult, incidentList] = await Promise.all([
        memoryApi.status(),
        memoryApi.history(100),
        incidentsApi.list(),
      ]);
      setStatus(statusResult);
      setHistory(historyResult);
      setIncidents(incidentList);
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const doSearch = async () => {
    if (!selectedIncident) {
      setToast({ message: 'Select an incident first', kind: 'error' });
      return;
    }
    setBusy('search');
    try {
      const result = await memoryApi.recall(selectedIncident);
      setSearchResult({ memories: result.memories, mode: result.mode });
      setReflection(null);
      setToast({
        message: `Retrieved ${result.memories.length} relevant memory record(s) — mode: ${result.mode}`,
        kind: result.memories.length > 0 ? 'success' : 'info',
      });
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Recall failed', kind: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const doReflect = async () => {
    if (!selectedIncident) {
      setToast({ message: 'Select an incident first', kind: 'error' });
      return;
    }
    setBusy('reflect');
    try {
      const result = await memoryApi.reflect(selectedIncident);
      setReflection(result.reflection as unknown as Reflection);
      setToast({ message: 'Reflection completed — review the comparison below', kind: 'success' });
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Reflection failed', kind: 'error' });
    } finally {
      setBusy(null);
    }
  };

  if (loading) return <LoadingState label="Loading memory intelligence..." />;
  if (error) return <ErrorState error={error} retry={load} />;

  const retainEvents = history.filter((h) => h.event_type === 'retain');
  const successRetains = retainEvents.filter((h) => h.maintenance_records?.status === 'verified_successful' || h.payload?.outcome === 'verified_successful');
  const failedRetains = retainEvents.filter((h) => h.maintenance_records?.status === 'failed' || h.payload?.outcome === 'failed');

  const connected = status?.status === 'connected';
  const modeNote = connected
    ? `Recall and reflection run against the live Hindsight bank${status?.bankId ? ` (${status.bankId})` : ''}.`
    : status?.status === 'configuration_required'
      ? 'Hindsight credentials are not configured; retrieval runs against clearly labelled local retained records. No external service is queried.'
      : 'The Hindsight service could not be reached; retrieval falls back to local retained records while monitoring continues unaffected.';

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Memory & Insights"
        subtitle="Persistent operational memory: what failed, what worked, and what did not."
      >
        <StatusPill status={status?.status ?? 'configuration_required'} />
      </PageHeader>

      {/* Overview cards — real counts from memory history */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          { label: 'Total Retained Memories', value: retainEvents.length, icon: Database, color: 'var(--accent)' },
          { label: 'Memory Operations Logged', value: history.length, icon: Layers, color: 'var(--info)' },
          { label: 'Verified Successful', value: successRetains.length, icon: CheckCircle2, color: 'var(--normal)' },
          { label: 'Failed Interventions', value: failedRetains.length, icon: XCircle, color: 'var(--critical)' },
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

      {/* Recall / reflect console */}
      <Card>
        <SectionTitle>Memory Recall & Reflection</SectionTitle>
        <p className="mb-4 text-sm" style={{ color: 'var(--text-secondary)' }}>{modeNote}</p>
        <div className="mb-4">
          <label className="min-w-[220px] flex-1">
            <span className="mb-1.5 block text-xs font-medium">Incident</span>
            <select className="input" value={selectedIncident} onChange={(e) => setSelectedIncident(e.target.value)}>
              <option value="">Select an incident...</option>
              {incidents.map((i) => (
                <option key={i.id} value={i.id}>{i.code} — {i.equipment?.code ?? 'equipment'} — {i.anomaly_type.replace(/_/g, ' ')}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap gap-3">
          <button className="btn btn-primary" disabled={busy !== null} onClick={doSearch}>
            <RefreshCw size={15} className={busy === 'search' ? 'animate-spin' : ''} />
            Recall Memories
          </button>
          <button className="btn btn-ghost" disabled={busy !== null || !searchResult} onClick={doReflect}>
            <BrainCircuit size={15} />
            Reflect
          </button>
        </div>

        {searchResult && (
          <div className="mt-6">
            <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
              Retrieved experience — source: {searchResult.mode}
            </h3>
            {searchResult.memories.length === 0 ? (
              <p className="rounded-lg p-4 text-sm" style={{ backgroundColor: 'var(--bg)', color: 'var(--text-secondary)' }}>
                No retained memory matches this incident. The system notes missing evidence rather than fabricating results.
              </p>
            ) : (
              <div className="space-y-3">
                {searchResult.memories.map((m) => {
                  const rec = m.maintenance_records;
                  return (
                    <div key={m.id} className="rounded-lg p-4" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}>
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-medium">{m.incidents?.code ?? String(m.payload?.incidentCode ?? 'Retained memory')} — {(m.incidents?.anomaly_type ?? '').replace(/_/g, ' ')}</p>
                        {rec && <StatusBadge status={rec.status} />}
                      </div>
                      <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                        <p><span style={{ color: 'var(--text-secondary)' }}>Pattern:</span> {String(m.payload?.incidentSummary ?? m.incidents?.description ?? '').slice(0, 110)}</p>
                        {rec && (
                          <>
                            <p><span style={{ color: 'var(--text-secondary)' }}>Previous action:</span> {rec.action_performed}</p>
                            <p><span style={{ color: 'var(--text-secondary)' }}>Outcome:</span> {rec.outcome ?? '—'}</p>
                            <p><span style={{ color: 'var(--text-secondary)' }}>Recorded:</span> {new Date(rec.performed_at).toLocaleDateString()} · {rec.technician}</p>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {reflection && (
          <div className="mt-6 rounded-lg p-4" style={{ backgroundColor: 'var(--accent-soft)', border: '1px solid var(--border)' }}>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <BrainCircuit size={16} style={{ color: 'var(--accent)' }} />
              Reflection — source: {reflection.source ?? 'local_retained_records'}
            </h3>
            {reflection.summary && (
              <div className="mb-4 whitespace-pre-wrap text-sm">{reflection.summary}</div>
            )}
            <div className="grid grid-cols-1 gap-4 text-xs md:grid-cols-2">
              <div>
                <p className="font-medium">Successful historical interventions</p>
                {reflection.historical_successes.length === 0
                  ? <p style={{ color: 'var(--text-secondary)' }}>None retrieved.</p>
                  : reflection.historical_successes.map((s, i) => (
                    <p key={i} style={{ color: 'var(--text-secondary)' }}>{s.incident}: {s.action} — {s.outcome}</p>
                  ))}
              </div>
              <div>
                <p className="font-medium">Failed historical interventions</p>
                {reflection.historical_failures.length === 0
                  ? <p style={{ color: 'var(--text-secondary)' }}>None retrieved.</p>
                  : reflection.historical_failures.map((s, i) => (
                    <p key={i} style={{ color: 'var(--text-secondary)' }}>{s.incident}: {s.action} — {s.outcome}</p>
                  ))}
              </div>
              {reflection.evidence && reflection.evidence.length > 0 && (
                <div className="md:col-span-2">
                  <p className="font-medium">Evidence references</p>
                  {reflection.evidence.map((e, i) => (
                    <p key={i} style={{ color: 'var(--text-secondary)' }}>{e.id.slice(0, 8)}… ({e.type}): {e.text.slice(0, 120)}</p>
                  ))}
                </div>
              )}
              {reflection.uncertainty && (
                <div className="md:col-span-2">
                  <p className="font-medium">Important uncertainty</p>
                  <p style={{ color: 'var(--text-secondary)' }}>{reflection.uncertainty}</p>
                </div>
              )}
              {reflection.missing_evidence && reflection.missing_evidence.length > 0 && (
                <div className="md:col-span-2">
                  <p className="font-medium">Missing evidence</p>
                  <ul className="list-disc pl-4" style={{ color: 'var(--text-secondary)' }}>
                    {reflection.missing_evidence.map((m, i) => <li key={i}>{m}</li>)}
                  </ul>
                </div>
              )}
              {reflection.error && (
                <div className="md:col-span-2">
                  <p className="font-medium" style={{ color: 'var(--critical)' }}>Degraded mode notice</p>
                  <p style={{ color: 'var(--text-secondary)' }}>{reflection.error} — comparison fell back to local retained records.</p>
                </div>
              )}
            </div>
          </div>
        )}
      </Card>

      {/* Memory categories — from real memory history */}
      <Card>
        <SectionTitle>Memory Categories</SectionTitle>
        <div className="mb-4 flex flex-wrap gap-2">
          {CATEGORIES.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors"
              style={{
                backgroundColor: category === key ? 'var(--accent-soft)' : 'transparent',
                color: category === key ? 'var(--accent)' : 'var(--text-secondary)',
                border: '1px solid var(--border)',
              }}
              onClick={() => setCategory(key)}
            >
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>

        <div className="space-y-3">
          {category === 'historical' && (
            retainEvents.length === 0 ? (
              <p className="rounded-lg p-4 text-sm" style={{ backgroundColor: 'var(--bg)', color: 'var(--text-secondary)' }}>
                No incidents retained to memory yet. Experiences are retained only after a verified successful outcome.
              </p>
            ) : retainEvents.map((m) => (
              <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg p-3" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}>
                <div>
                  <p className="text-sm font-medium">{m.incidents?.code ?? String(m.payload?.incidentCode ?? 'Retained memory')} — {(m.incidents?.anomaly_type ?? '').replace(/_/g, ' ')}</p>
                  <p className="max-w-lg truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {String(m.payload?.incidentSummary ?? m.incidents?.description ?? '')}
                  </p>
                </div>
                <span className="rounded-full border px-2 py-0.5 text-xs" style={{ color: 'var(--text-secondary)', borderColor: 'var(--border)' }}>
                  {m.hindsight_status.replace(/_/g, ' ')}
                </span>
              </div>
            ))
          )}

          {category === 'patterns' && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {retainEvents.filter((m) => m.payload?.pattern).map((m) => (
                <div key={m.id} className="rounded-lg p-4" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}>
                  <p className="flex items-center gap-2 text-sm font-medium"><AlertTriangle size={14} style={{ color: 'var(--warning)' }} /> {String(m.payload?.pattern).replace(/\+/g, ' + ').replace(/_/g, ' ')}</p>
                  <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Reference: {m.incidents?.code ?? m.hindsight_reference ?? '—'} · {m.hindsight_status.replace(/_/g, ' ')}
                  </p>
                </div>
              ))}
              {retainEvents.filter((m) => m.payload?.pattern).length === 0 && (
                <p className="rounded-lg p-4 text-sm" style={{ backgroundColor: 'var(--bg)', color: 'var(--text-secondary)' }}>
                  No warning-pattern records retained yet.
                </p>
              )}
            </div>
          )}

          {category === 'interventions' && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {retainEvents.map((m) => (
                <div key={m.id} className="rounded-lg p-4" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}>
                  <p className="flex items-center gap-2 text-sm font-medium"><Wrench size={14} style={{ color: 'var(--info)' }} /> {String(m.payload?.intervention ?? m.maintenance_records?.action_performed ?? 'Intervention')}</p>
                  <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Outcome: {String(m.payload?.outcome ?? m.maintenance_records?.status ?? '—')} · Reference: {m.hindsight_reference ?? m.incidents?.code ?? '—'}
                  </p>
                </div>
              ))}
              {retainEvents.length === 0 && (
                <p className="rounded-lg p-4 text-sm" style={{ backgroundColor: 'var(--bg)', color: 'var(--text-secondary)' }}>
                  No interventions retained yet.
                </p>
              )}
            </div>
          )}

          {category === 'success' && (
            successRetains.length === 0 ? (
              <div className="rounded-lg p-4" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}>
                <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>No verified successful outcomes retained yet.</p>
              </div>
            ) : successRetains.map((m) => (
              <div key={m.id} className="rounded-lg p-4" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}>
                <p className="flex items-center gap-2 text-sm font-medium" style={{ color: 'var(--normal)' }}>
                  <CheckCircle2 size={15} /> {m.incidents?.code ?? 'Retained memory'} — {String(m.payload?.intervention ?? m.maintenance_records?.action_performed ?? 'intervention')} resolved the incident
                </p>
                <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Verified with recorded readings. Reference: {m.hindsight_reference ?? m.incidents?.code}
                </p>
              </div>
            ))
          )}

          {category === 'failed' && (
            failedRetains.length === 0 ? (
              <div className="rounded-lg p-4" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}>
                <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>No failed interventions retained yet.</p>
              </div>
            ) : failedRetains.map((m) => (
              <div key={m.id} className="rounded-lg p-4" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}>
                <p className="flex items-center gap-2 text-sm font-medium" style={{ color: 'var(--critical)' }}>
                  <XCircle size={15} /> {m.incidents?.code ?? 'Retained memory'} — {String(m.payload?.intervention ?? m.maintenance_records?.action_performed ?? 'intervention')} did not resolve the incident
                </p>
                <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {m.payload?.actual_root_cause
                    ? `Actual root cause retained: ${String(m.payload.actual_root_cause).replace(/_/g, ' ')}.`
                    : 'Root cause was not fully addressed by the earlier action.'}
                </p>
              </div>
            ))
          )}
        </div>
      </Card>

      {toast && <Toast message={toast.message} kind={toast.kind} onDone={() => setToast(null)} />}
    </div>
  );
}
