import { useEffect, useState } from 'react';
import { useTheme } from '@/hooks/useTheme';
import { equipmentApi } from '@/services/api';
import type { Equipment } from '@/types';
import { Card, ErrorState, LoadingState, PageHeader, SectionTitle, Toast, Spinner, ConfirmDialog } from '@/components/common/ui';

const SECTIONS = [
  { key: 'profile', label: 'User Profile' },
  { key: 'thresholds', label: 'Equipment Thresholds' },
  { key: 'simulation', label: 'Simulation Settings' },
  { key: 'ai', label: 'AI Integration' },
  { key: 'notifications', label: 'Notification Preferences' },
  { key: 'theme', label: 'Theme Preferences' },
  { key: 'about', label: 'Application Information' },
] as const;

type SectionKey = typeof SECTIONS[number]['key'];

export function Settings() {
  const { theme, toggle } = useTheme();
  const [section, setSection] = useState<SectionKey>('profile');
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; kind: 'success' | 'error' | 'info' } | null>(null);

  // Editable threshold copies keyed by equipment code
  const [edits, setEdits] = useState<Record<string, { target_min: number; target_max: number; warning: number; critical: number }>>({});

  const load = async () => {
    setLoading(true);
    try {
      const eq = await equipmentApi.list();
      setEquipment(eq);
      setEdits(Object.fromEntries(eq.map((e) => [
        e.code, { target_min: e.target_temp_min, target_max: e.target_temp_max, warning: e.warning_threshold, critical: e.critical_threshold },
      ])));
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const validate = (e: { target_min: number; target_max: number; warning: number; critical: number }) => {
    if (e.target_min >= e.target_max) return 'Target minimum must be below target maximum.';
    if (e.target_max >= e.warning) return 'Warning threshold must be above the target range for an upper-temperature alarm.';
    if (e.warning >= e.critical) return 'Warning threshold must be below the critical threshold.';
    return null;
  };

  const saveThresholds = async (code: string) => {
    const e = edits[code];
    const err = validate(e);
    if (err) {
      setToast({ message: err, kind: 'error' });
      return;
    }
    setBusy(true);
    try {
      await equipmentApi.update(code, {
        target_temp_min: e.target_min,
        target_temp_max: e.target_max,
        warning_threshold: e.warning,
        critical_threshold: e.critical,
      });
      await load();
      setToast({ message: `Thresholds saved for ${code}`, kind: 'success' });
    } catch (err2) {
      setToast({ message: err2 instanceof Error ? err2.message : 'Save failed', kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const resetDefaults = async () => {
    setBusy(true);
    try {
      await Promise.all(equipment.map((eq) =>
        equipmentApi.update(eq.code, {
          target_temp_min: 2.0, target_temp_max: 6.0, warning_threshold: 8.0, critical_threshold: 12.0,
        })));
      await load();
      setResetOpen(false);
      setToast({ message: 'Thresholds reset to defaults', kind: 'success' });
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Reset failed', kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState label="Loading settings..." />;
  if (error) return <ErrorState error={error} retry={load} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" subtitle="Configure your profile, thresholds, simulation and integrations." />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
        <Card className="h-fit lg:col-span-1">
          <nav className="space-y-1">
            {SECTIONS.map(({ key, label }) => (
              <button
                key={key}
                className="w-full rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors"
                style={{
                  backgroundColor: section === key ? 'var(--accent-soft)' : 'transparent',
                  color: section === key ? 'var(--accent)' : 'var(--text-secondary)',
                }}
                onClick={() => setSection(key)}
              >
                {label}
              </button>
            ))}
          </nav>
        </Card>

        <div className="lg:col-span-3">
          {section === 'profile' && (
            <Card>
              <SectionTitle>User Profile</SectionTitle>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium">Display name</span>
                  <input className="input" defaultValue={sessionStorage.getItem('coldtrace-user') ? JSON.parse(sessionStorage.getItem('coldtrace-user')!).name : ''} placeholder="Operator" />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium">Role</span>
                  <input className="input" defaultValue={sessionStorage.getItem('coldtrace-user') ? JSON.parse(sessionStorage.getItem('coldtrace-user')!).role : 'Facility Operator'} disabled />
                </label>
              </div>
              <p className="mt-3 text-xs" style={{ color: 'var(--text-secondary)' }}>
                Role-based permissions: Administrators manage settings and records; Facility Operators monitor
                equipment and review incidents; Maintenance Technicians update maintenance actions and outcomes;
                Viewers have read-only access. Authorization is enforced server-side.
              </p>
            </Card>
          )}

          {section === 'thresholds' && (
            <div className="space-y-4">
              {equipment.map((eq) => {
                const e = edits[eq.code];
                const err = e ? validate(e) : null;
                return (
                  <Card key={eq.code}>
                    <SectionTitle action={
                      <button className="btn btn-primary !px-3 !py-1.5 text-xs" disabled={busy} onClick={() => saveThresholds(eq.code)}>
                        {busy ? <Spinner className="!h-3.5 !w-3.5" /> : null} Save
                      </button>
                    }>
                      {eq.code} — {eq.name}
                    </SectionTitle>
                    {e && (
                      <>
                        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                          {([
                            ['target_min', 'Target min (°C)'], ['target_max', 'Target max (°C)'],
                            ['warning', 'Warning (°C)'], ['critical', 'Critical (°C)'],
                          ] as const).map(([key, label]) => (
                            <label key={key} className="block">
                              <span className="mb-1.5 block text-xs font-medium">{label}</span>
                              <input
                                className="input" type="number" step="0.5"
                                value={e[key]}
                                onChange={(ev) => setEdits((prev) => ({ ...prev, [eq.code]: { ...e, [key]: Number(ev.target.value) } }))}
                              />
                            </label>
                          ))}
                        </div>
                        {err && <p className="mt-2 text-xs" style={{ color: 'var(--critical)' }}>{err}</p>}
                      </>
                    )}
                  </Card>
                );
              })}
              <button className="btn btn-ghost" onClick={() => setResetOpen(true)}>Reset all to defaults</button>
            </div>
          )}

          {section === 'simulation' && (
            <Card>
              <SectionTitle>Simulation Settings</SectionTitle>
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                Simulation is controlled from the Live Monitoring console: choose a scenario
                (Normal / Warning / Critical) and an interval, then Start, Pause or Reset. Scenario
                logic runs entirely on the server with deterministic, repeatable behavior, and all
                readings are clearly labelled as simulated.
              </p>
            </Card>
          )}

          {section === 'ai' && (
            <Card>
              <SectionTitle>AI Integration — Hindsight</SectionTitle>
              <div
                className="mb-4 rounded-lg border px-4 py-3 text-sm"
                style={{ borderColor: '#F4B74055', backgroundColor: '#F4B74014', color: 'var(--text)' }}
              >
                Status: <strong>DEMO MODE</strong> — the Hindsight memory service is not configured.
                Retention, recall and reflection run against clearly labelled local demonstration
                records. No credentials are stored or exposed in this page.
              </div>
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                When credentials are provisioned server-side (never in the browser), the adapter's
                retainMemory, recallMemories, reflectOnMemories and checkConnection methods will
                switch this status to CONNECTED after a verified connection check. Monitoring and
                incident management remain fully operational in demo mode.
              </p>
            </Card>
          )}

          {section === 'notifications' && (
            <Card>
              <SectionTitle>Notification Preferences</SectionTitle>
              {['Critical equipment alerts', 'New incident detected', 'Recommendation pending review', 'Outcome verification required'].map((label, i) => (
                <label key={label} className="flex items-center justify-between py-2.5 text-sm" style={{ borderBottom: i < 3 ? '1px solid var(--border)' : 'none' }}>
                  {label}
                  <input type="checkbox" defaultChecked className="h-4 w-4 accent-cyan-600" />
                </label>
              ))}
            </Card>
          )}

          {section === 'theme' && (
            <Card>
              <SectionTitle>Theme Preferences</SectionTitle>
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium">Current theme: <span className="capitalize">{theme}</span></p>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Applies across every page and persists after refresh.</p>
                </div>
                <button className="btn btn-ghost" onClick={toggle}>Switch to {theme === 'dark' ? 'light' : 'dark'}</button>
              </div>
            </Card>
          )}

          {section === 'about' && (
            <Card>
              <SectionTitle>Application Information</SectionTitle>
              <dl className="space-y-2 text-sm">
                {[
                  ['Application', 'COLDTRACE — Cold-Storage Failure Prevention Intelligence'],
                  ['Version', '1.0.0'],
                  ['Environment', 'DEMO (simulated readings)'],
                  ['Memory service', 'Hindsight — DEMO MODE (not configured)'],
                  ['Data', 'All readings, incidents, recommendations and maintenance records are persisted; telemetry is software-generated'],
                ].map(([k, v]) => (
                  <div key={k} className="flex flex-wrap justify-between gap-2" style={{ borderBottom: '1px solid var(--border)', paddingBottom: 8 }}>
                    <dt style={{ color: 'var(--text-secondary)' }}>{k}</dt>
                    <dd className="max-w-md text-right font-medium">{v}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={resetOpen}
        title="Reset all thresholds?"
        message="Every equipment unit will return to: target 2–6°C, warning 8°C, critical 12°C. This cannot be undone."
        confirmLabel="Reset"
        danger
        onCancel={() => setResetOpen(false)}
        onConfirm={resetDefaults}
      />

      {toast && <Toast message={toast.message} kind={toast.kind} onDone={() => setToast(null)} />}
    </div>
  );
}
