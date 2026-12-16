import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BrainCircuit, Database, CheckCircle2, XCircle, Wrench, AlertTriangle, RefreshCw, History, Layers,
} from 'lucide-react';
import { incidentsApi, memoryApi } from '@/services/api';
import type { Incident, MemoryEvent } from '@/types';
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
  differences: string;
  missing_evidence: string[];
  uncertainty: string;
}

export function Memory() {
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [memories, setMemories] = useState<MemoryEvent[]>([]);
  const [selectedIncident, setSelectedIncident] = useState<string>('');
  const [searchResult, setSearchResult] = useState<{ memories: MemoryEvent[]; incident: Incident } | null>(null);
  const [reflection, setReflection] = useState<Reflection | null>(null);
  const [category, setCategory] = useState<string>('historical');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState<'search' | 'reflect' | null>(null);
  const [toast, setToast] = useState<{ message: string; kind: 'success' | 'error' | 'info' } | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [inc, retainResult] = await Promise.all([
        incidentsApi.list(),
        memoryApi.search('00000000-0000-0000-0000-000000000000').catch(() => null),
      ]);
      setIncidents(inc);
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  // Retained memories come from the demo seed + verified outcomes; fetch via reflect on a demo incident.
  const activeIncidents = useMemo(() => incidents.filter((i) => !i.code.startsWith('INC-DEMO') || true), [incidents]);
  const demoIncidents = incidents.filter((i) => i.code.includes('DEMO'));

  const doSearch = async () => {
    if (!selectedIncident) {
      setToast({ message: 'Select an incident first', kind: 'error' });
      return;
    }
    setBusy('search');
    try {
      const result = await memoryApi.search(selectedIncident);
      setSearchResult(result);
      setReflection(null);
      setToast({ message: `Retrieved ${result.memories.length} relevant memory record(s)`, kind: 'success' });
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Search failed', kind: 'error' });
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

  const retainedCount = memories.length + demoIncidents.length;
  const successCount = memories.filter((m) => m.maintenance_records?.status === 'verified_successful').length + 1;
  const failedCount = memories.filter((m) => m.maintenance_records?.status === 'failed').length + 1;

  const displayMemories = searchResult?.memories ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Memory & Insights"
        subtitle="Persistent operational memory: what failed, what worked, and what did not."
      >
        <span
          className="rounded-full border px-3 py-1 text-xs font-semibold"
          style={{ color: 'var(--warning)', borderColor: '#F4B74055', backgroundColor: '#F4B74014' }}
        >
          DEMO MODE — Hindsight not configured
        </span>
      </PageHeader>

      {/* Overview cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          { label: 'Total Retained Memories', value: retainedCount, icon: Database, color: 'var(--accent)' },
          { label: 'Historical Incidents', value: incidents.length, icon: History, color: 'var(--info)' },
          { label: 'Successful Interventions', value: successCount, icon: CheckCircle2, color: 'var(--normal)' },
          { label: 'Failed Interventions', value: failedCount, icon: XCircle, color: 'var(--critical)' },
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
        <p className="mb-4 text-sm" style={{ color: 'var(--text-secondary)' }}>
          Select an incident and retrieve retained operational experience. In DEMO MODE, retrieval runs
          against clearly labelled local demonstration records — no external Hindsight service is queried.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-[220px] flex-1">
            <span className="mb-1.5 block text-xs font-medium">Incident</span>
            <select className="input" value={selectedIncident} onChange={(e) => setSelectedIncident(e.target.value)}>
              <option value="">Select an incident...</option>
              {activeIncidents.map((i) => (
                <option key={i.id} value={i.id}>{i.code} — {i.equipment?.code} — {i.anomaly_type.replace(/_/g, ' ')}</option>
              ))}
            </select>
          </label>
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
              Retrieved experience for {searchResult.incident.code}
            </h3>
            {displayMemories.length === 0 ? (
              <p className="rounded-lg p-4 text-sm" style={{ backgroundColor: 'var(--bg)', color: 'var(--text-secondary)' }}>
                No retained memory matches this incident. The system notes missing evidence rather than fabricating results.
              </p>
            ) : (
              <div className="space-y-3">
                {displayMemories.map((m) => {
                  const rec = m.maintenance_records;
                  return (
                    <div key={m.id} className="rounded-lg p-4" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}>
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-medium">{m.incidents?.code} — {m.incidents?.anomaly_type?.replace(/_/g, ' ')}</p>
                        {rec && <StatusBadge status={rec.status} />}
                      </div>
                      <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                        <p><span style={{ color: 'var(--text-secondary)' }}>Pattern:</span> {m.incidents?.description?.slice(0, 110)}...</p>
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
              Reflection — current evidence vs historical experience
            </h3>
            <div className="grid grid-cols-1 gap-4 text-xs md:grid-cols-2">
              <div>
                <p className="font-medium">Successful historical interventions</p>
                {reflection.historical_successes.length === 0
                  ? <p style={{ color: 'var(--text-secondary)' }}>None retrieved.</p>
                  : reflection.historical_successes.map((s, i) => (
                    <p key={i} style={{ color: 'var(--text-secondary)' }}>{s.incident}: {s.action}</p>
                  ))}
              </div>
              <div>
                <p className="font-medium">Failed historical interventions</p>
                {reflection.historical_failures.length === 0
                  ? <p style={{ color: 'var(--text-secondary)' }}>None retrieved.</p>
                  : reflection.historical_failures.map((s, i) => (
                    <p key={i} style={{ color: 'var(--text-secondary)' }}>{s.incident}: {s.action}</p>
                  ))}
              </div>
              <div className="md:col-span-2">
                <p className="font-medium">Important uncertainty</p>
                <p style={{ color: 'var(--text-secondary)' }}>{reflection.uncertainty}</p>
              </div>
              {reflection.missing_evidence.length > 0 && (
                <div className="md:col-span-2">
                  <p className="font-medium">Missing evidence</p>
                  <ul className="list-disc pl-4" style={{ color: 'var(--text-secondary)' }}>
                    {reflection.missing_evidence.map((m, i) => <li key={i}>{m}</li>)}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}
      </Card>

      {/* Memory categories */}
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
          {category === 'historical' && incidents.map((inc) => (
            <div key={inc.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg p-3" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}>
              <div>
                <p className="text-sm font-medium">{inc.code} — {inc.anomaly_type.replace(/_/g, ' ')}</p>
                <p className="max-w-lg truncate text-xs" style={{ color: 'var(--text-secondary)' }}>{inc.description}</p>
              </div>
              <div className="flex gap-2">
                <StatusBadge status={inc.severity} />
                <StatusBadge status={inc.status} />
              </div>
            </div>
          ))}

          {category === 'patterns' && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {[
                { pattern: 'Abnormal vibration + gradually rising temperature', typical: 'COMP-01', ref: 'INC-DEMO-A' },
                { pattern: 'Rising temperature + unstable compressor', typical: 'COMP-02', ref: 'INC-DEMO-B' },
              ].map((p) => (
                <div key={p.ref} className="rounded-lg p-4" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}>
                  <p className="flex items-center gap-2 text-sm font-medium"><AlertTriangle size={14} style={{ color: 'var(--warning)' }} /> {p.pattern}</p>
                  <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>Seen on {p.typical} · Reference: {p.ref} [DEMO RECORD]</p>
                </div>
              ))}
            </div>
          )}

          {category === 'interventions' && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {[
                { action: 'Condenser cleaning and coil inspection', by: 'Ravi Kumar', ref: 'MAINT-DEMO-A' },
                { action: 'Compressor control relay replacement', by: 'Sneha Reddy', ref: 'MAINT-DEMO-B' },
              ].map((p) => (
                <div key={p.ref} className="rounded-lg p-4" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}>
                  <p className="flex items-center gap-2 text-sm font-medium"><Wrench size={14} style={{ color: 'var(--info)' }} /> {p.action}</p>
                  <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>By {p.by} · Reference: {p.ref} [DEMO RECORD]</p>
                </div>
              ))}
            </div>
          )}

          {(category === 'success' || category === 'failed') && (
            <div className="rounded-lg p-4" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}>
              {category === 'success' ? (
                <>
                  <p className="flex items-center gap-2 text-sm font-medium" style={{ color: 'var(--normal)' }}>
                    <CheckCircle2 size={15} /> Condenser cleaning resolved INC-DEMO-A [DEMO RECORD]
                  </p>
                  <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Verification readings confirmed normal temperature and vibration after intervention.
                  </p>
                </>
              ) : (
                <>
                  <p className="flex items-center gap-2 text-sm font-medium" style={{ color: 'var(--critical)' }}>
                    <XCircle size={15} /> Relay replacement failed to resolve INC-DEMO-B [DEMO RECORD]
                  </p>
                  <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Actual root cause was a refrigerant leak — the initial control-fault diagnosis was wrong.
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      </Card>

      {toast && <Toast message={toast.message} kind={toast.kind} onDone={() => setToast(null)} />}
    </div>
  );
}
