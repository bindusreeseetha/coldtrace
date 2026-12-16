import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Play, Pause, RotateCcw, Activity, Thermometer, Waves, Zap, CheckCircle2, AlertTriangle, XOctagon,
} from 'lucide-react';
import {
  CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { equipmentApi, incidentsApi, maintenanceApi, readingsApi, simulationApi } from '@/services/api';
import type { Equipment, Incident, MaintenanceRecord, Reading, Scenario, SimulationSession } from '@/types';
import {
  Card, ConfirmDialog, ErrorState, LoadingState, PageHeader, SectionTitle, Spinner, StatusBadge, Toast,
} from '@/components/common/ui';

const SCENARIOS: { value: Scenario; label: string }[] = [
  { value: 'normal', label: 'Normal Operation' },
  { value: 'warning', label: 'Warning Condition' },
  { value: 'critical', label: 'Critical Condition' },
];

function VibrationIcon({ level }: { level: number }) {
  const color = level >= 2 ? 'var(--critical)' : level >= 1.5 ? 'var(--warning)' : 'var(--normal)';
  const label = level >= 2 ? 'High' : level >= 1.5 ? 'Elevated' : 'Normal';
  return <span className="inline-flex items-center gap-1.5 text-sm"><Waves size={15} style={{ color }} />{label}</span>;
}

export function Monitoring() {
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const [readings, setReadings] = useState<Reading[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [maintenance, setMaintenance] = useState<MaintenanceRecord[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [session, setSession] = useState<SimulationSession | null>(null);
  const [scenario, setScenario] = useState<Scenario>('normal');
  const [intervalSec, setIntervalSec] = useState(5);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; kind: 'success' | 'error' | 'info' } | null>(null);
  const [tab, setTab] = useState<'overview' | 'telemetry' | 'incidents' | 'maintenance'>('overview');
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    try {
      const [eq, rds, inc, maint, sess] = await Promise.all([
        equipmentApi.list(), readingsApi.list(undefined, 150), incidentsApi.list(), maintenanceApi.list(), simulationApi.status(),
      ]);
      setEquipment(eq);
      setReadings(rds);
      setIncidents(inc);
      setMaintenance(maint);
      setSession(sess);
      if (!selected && eq.length > 0) setSelected(eq[0].code);
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [selected]);

  useEffect(() => { load(); }, []); // initial load

  // Poll the backend tick: the server generates readings + runs the incident pipeline.
  useEffect(() => {
    if (timer.current) clearInterval(timer.current);
    if (session?.status === 'running') {
      const tick = async () => {
        try {
          await simulationApi.tick();
          await load();
        } catch { /* transient poll error; next tick retries */ }
      };
      tick();
      timer.current = setInterval(tick, intervalSec * 1000);
    }
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [session?.status, session?.id, intervalSec]);

  const run = async (fn: () => Promise<unknown>, successMsg: string) => {
    setBusy(true);
    try {
      await fn();
      await load();
      setToast({ message: successMsg, kind: 'success' });
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Operation failed', kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState label="Loading monitoring console..." />;
  if (error) return <ErrorState error={error} retry={load} />;

  const current = equipment.find((e) => e.code === selected) ?? equipment[0];
  const eqReadings = readings.filter((r) => r.equipment_id === current?.id);
  const latest = eqReadings[0];
  const chartData = [...eqReadings].reverse().map((r) => ({
    time: new Date(r.recorded_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    temperature: r.temperature,
    vibration: r.vibration,
    power: r.power_kw,
  }));
  const eqIncidents = incidents.filter((i) => i.equipment_id === current?.id);
  const eqMaint = maintenance.filter((m) => m.equipment_id === current?.id);
  const StatusIcon = current?.status === 'critical' ? XOctagon : current?.status === 'warning' ? AlertTriangle : CheckCircle2;

  return (
    <div className="space-y-6">
      <PageHeader title="Live Equipment Monitoring" subtitle="Track temperature, compressor health and operating conditions.">
        <span
          className="rounded-full border px-2.5 py-1 text-[11px] font-medium"
          style={{ color: 'var(--warning)', borderColor: '#F4B74055', backgroundColor: '#F4B74014' }}
        >
          DEMO SIMULATION — all readings are software-generated
        </span>
      </PageHeader>

      {/* Simulation control panel */}
      <Card>
        <SectionTitle>Simulation Control</SectionTitle>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium">Scenario</span>
            <select className="input" value={scenario} onChange={(e) => setScenario(e.target.value as Scenario)} disabled={session?.status === 'running'}>
              {SCENARIOS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium">Interval (seconds)</span>
            <input
              className="input" type="number" min={3} max={60} value={intervalSec}
              onChange={(e) => setIntervalSec(Math.max(3, Number(e.target.value) || 5))}
            />
          </label>
          <div className="flex items-end gap-2">
            {session?.status !== 'running' ? (
              <button
                className="btn btn-primary flex-1"
                disabled={busy}
                onClick={() => run(() => simulationApi.start(scenario), `Simulation started (${scenario} scenario)`)}
              >
                {busy ? <Spinner className="!h-4 !w-4" /> : <Play size={15} />}
                Start
              </button>
            ) : (
              <button className="btn btn-ghost flex-1" disabled={busy} onClick={() => run(() => simulationApi.pause(), 'Simulation paused')}>
                <Pause size={15} /> Pause
              </button>
            )}
            <button className="btn btn-ghost" disabled={busy} onClick={() => setResetOpen(true)}>
              <RotateCcw size={15} /> Reset
            </button>
          </div>
          <div className="flex items-center justify-end gap-3 text-sm">
            <span style={{ color: 'var(--text-secondary)' }}>Status:</span>
            {session ? <StatusBadge status={session.status} /> : <StatusBadge status="stopped" />}
          </div>
        </div>
      </Card>

      {/* Equipment list */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {equipment.map((eq) => {
          const last = readings.find((r) => r.equipment_id === eq.id);
          const isSel = eq.code === selected;
          return (
            <Card key={eq.id} className={isSel ? 'ring-2' : ''} onClick={() => { setSelected(eq.code); setTab('overview'); }}>
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <p className="font-semibold">{eq.code}</p>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>{eq.name}</p>
                </div>
                <StatusBadge status={eq.status} />
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="flex items-center gap-2">
                  <Thermometer size={15} style={{ color: 'var(--info)' }} />
                  <span className="tnum">{last ? `${last.temperature.toFixed(1)}°C` : '—'}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Zap size={15} style={{ color: 'var(--info)' }} />
                  <span className="tnum">{last ? `${last.power_kw.toFixed(1)} kW` : '—'}</span>
                </div>
                <div className="col-span-2 flex items-center justify-between">
                  <VibrationIcon level={last?.vibration ?? 0} />
                  <span className="text-xs tnum" style={{ color: 'var(--text-secondary)' }}>
                    {last ? new Date(last.recorded_at).toLocaleTimeString() : 'no data'}
                  </span>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Equipment detail */}
      {current && (
        <Card>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <StatusIcon size={22} style={{ color: current.status === 'critical' ? 'var(--critical)' : current.status === 'warning' ? 'var(--warning)' : 'var(--normal)' }} />
              <div>
                <h2 className="text-lg font-semibold">{current.code} — {current.name}</h2>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Target {current.target_temp_min}–{current.target_temp_max}°C · Warning {current.warning_threshold}°C · Critical {current.critical_threshold}°C
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              {(['overview', 'telemetry', 'incidents', 'maintenance'] as const).map((t) => (
                <button
                  key={t}
                  className="rounded-lg px-3 py-1.5 text-sm font-medium capitalize transition-colors"
                  style={{
                    backgroundColor: tab === t ? 'var(--accent-soft)' : 'transparent',
                    color: tab === t ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                  onClick={() => setTab(t)}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          {latest && (
            <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
              {[
                { label: 'Temperature', value: `${latest.temperature.toFixed(1)}°C` },
                { label: 'Compressor', value: latest.compressor_state },
                { label: 'Vibration', value: `${latest.vibration.toFixed(2)} mm/s` },
                { label: 'Power', value: `${latest.power_kw.toFixed(1)} kW` },
              ].map((s) => (
                <div key={s.label} className="rounded-lg p-3" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}>
                  <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{s.label}</p>
                  <p className="tnum mt-1 text-lg font-semibold capitalize">{s.value}</p>
                </div>
              ))}
            </div>
          )}

          {tab === 'overview' && (
            chartData.length === 0
              ? <p className="py-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>No readings yet. Start the simulation above.</p>
              : <ResponsiveContainer width="100%" height={280}>
                  <LineChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="time" tick={{ fontSize: 10, fill: 'var(--text-secondary)' }} />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} unit="°C" />
                    <Tooltip contentStyle={{ backgroundColor: 'var(--card-elevated)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text)' }} />
                    <Line type="monotone" dataKey="temperature" name="Temperature" stroke="#16B8D4" strokeWidth={2} dot={false} />
                    <Line type="monotone" dataKey={() => current.warning_threshold} name="Warning threshold" stroke="#F4B740" strokeDasharray="5 5" dot={false} />
                  </LineChart>
                </ResponsiveContainer>
          )}

          {tab === 'telemetry' && (
            <div className="space-y-6">
              {chartData.length === 0
                ? <p className="py-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>No telemetry yet.</p>
                : (
                <>
                  <ResponsiveContainer width="100%" height={200}>
                    <LineChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis dataKey="time" tick={{ fontSize: 10, fill: 'var(--text-secondary)' }} />
                      <YAxis tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} />
                      <Tooltip contentStyle={{ backgroundColor: 'var(--card-elevated)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text)' }} />
                      <Line type="monotone" dataKey="vibration" name="Vibration (mm/s)" stroke="#F4B740" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                  <ResponsiveContainer width="100%" height={200}>
                    <LineChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis dataKey="time" tick={{ fontSize: 10, fill: 'var(--text-secondary)' }} />
                      <YAxis tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} />
                      <Tooltip contentStyle={{ backgroundColor: 'var(--card-elevated)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text)' }} />
                      <Line type="monotone" dataKey="power" name="Power (kW)" stroke="#3987E8" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </>
              )}
            </div>
          )}

          {tab === 'incidents' && (
            eqIncidents.length === 0
              ? <p className="py-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>No incidents recorded for this equipment.</p>
              : (
                <div className="space-y-3">
                  {eqIncidents.map((inc) => (
                    <div key={inc.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg p-3" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}>
                      <div>
                        <p className="text-sm font-medium">{inc.code} — {inc.anomaly_type.replace(/_/g, ' ')}</p>
                        <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>{new Date(inc.detected_at).toLocaleString()}</p>
                      </div>
                      <div className="flex gap-2">
                        <StatusBadge status={inc.severity} />
                        <StatusBadge status={inc.status} />
                      </div>
                    </div>
                  ))}
                  <Link to="/incidents" className="inline-flex items-center gap-1 text-sm font-medium" style={{ color: 'var(--accent)' }}>
                    Manage incidents <Activity size={14} />
                  </Link>
                </div>
              )
          )}

          {tab === 'maintenance' && (
            eqMaint.length === 0
              ? <p className="py-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>No maintenance history for this equipment.</p>
              : (
                <div className="space-y-3">
                  {eqMaint.map((m) => (
                    <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg p-3" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}>
                      <div>
                        <p className="text-sm font-medium">{m.code} — {m.action_performed}</p>
                        <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>{m.technician} · {new Date(m.performed_at).toLocaleString()}</p>
                      </div>
                      <StatusBadge status={m.status} />
                    </div>
                  ))}
                </div>
              )
          )}
        </Card>
      )}

      <ConfirmDialog
        open={resetOpen}
        title="Reset simulation?"
        message="This will stop the active simulation, reset all equipment to normal status and resolve any open incidents. Generated readings remain stored for history."
        confirmLabel="Reset"
        danger
        onCancel={() => setResetOpen(false)}
        onConfirm={() => { setResetOpen(false); run(() => simulationApi.reset(), 'Simulation reset'); }}
      />

      {toast && <Toast message={toast.message} kind={toast.kind} onDone={() => setToast(null)} />}
    </div>
  );
}
