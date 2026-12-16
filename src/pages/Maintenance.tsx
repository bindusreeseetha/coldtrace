import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Wrench, CheckCircle2, XCircle, HelpCircle, Plus } from 'lucide-react';
import { equipmentApi, incidentsApi, maintenanceApi } from '@/services/api';
import type { Equipment, Incident, MaintenanceRecord, MaintenanceStatus } from '@/types';
import { Card, ErrorState, LoadingState, PageHeader, SectionTitle, StatusBadge, Toast, Spinner } from '@/components/common/ui';

const OUTCOME_STATES: MaintenanceStatus[] = [
  'proposed', 'approved', 'in_progress', 'completed', 'verified_successful', 'failed', 'unable_to_determine',
];

export function Maintenance() {
  const [records, setRecords] = useState<MaintenanceRecord[]>([]);
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [verifying, setVerifying] = useState<MaintenanceRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ message: string; kind: 'success' | 'error' | 'info' } | null>(null);

  // New record form
  const [equipmentId, setEquipmentId] = useState('');
  const [incidentId, setIncidentId] = useState('');
  const [action, setAction] = useState('');
  const [technician, setTechnician] = useState('');
  const [notes, setNotes] = useState('');

  // Verification form
  const [vTemp, setVTemp] = useState('');
  const [vVibration, setVVibration] = useState('');
  const [vPower, setVPower] = useState('');
  const [vOutcome, setVOutcome] = useState('verified_successful');
  const [vNotes, setVNotes] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [rec, eq, inc] = await Promise.all([maintenanceApi.list(), equipmentApi.list(), incidentsApi.list()]);
      setRecords(rec);
      setEquipment(eq);
      setIncidents(inc);
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, []);

  const submitRecord = async () => {
    if (!equipmentId || !action.trim() || !technician.trim()) {
      setToast({ message: 'Equipment, action and technician are required', kind: 'error' });
      return;
    }
    setBusy(true);
    try {
      await maintenanceApi.create({
        equipment_id: equipmentId,
        incident_id: incidentId || undefined,
        action_performed: action,
        technician,
        notes: notes || undefined,
      });
      setFormOpen(false);
      setEquipmentId(''); setIncidentId(''); setAction(''); setTechnician(''); setNotes('');
      await load();
      setToast({ message: 'Maintenance record created', kind: 'success' });
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Failed to create record', kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const submitVerification = async () => {
    if (!verifying) return;
    if (!vTemp.trim() || !vVibration.trim() || !vPower.trim()) {
      setToast({ message: 'All verification readings are required', kind: 'error' });
      return;
    }
    setBusy(true);
    try {
      await maintenanceApi.update(verifying.id, {
        status: vOutcome,
        outcome: vOutcome === 'verified_successful'
          ? 'Equipment returned to normal operating range after intervention.'
          : vOutcome === 'failed'
            ? 'Equipment did not recover; abnormal conditions persisted after intervention.'
            : 'Readings inconclusive; further monitoring required.',
        verification_readings: { temperature: Number(vTemp), vibration: Number(vVibration), power_kw: Number(vPower), recorded_at: new Date().toISOString() },
        follow_up_notes: vNotes || undefined,
        technician,
      });
      setVerifying(null);
      setVTemp(''); setVVibration(''); setVPower(''); setVNotes('');
      await load();
      setToast({
        message: vOutcome === 'verified_successful'
          ? 'Outcome verified successful — incident resolved and experience retained to memory'
          : 'Outcome recorded',
        kind: 'success',
      });
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Verification failed', kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState label="Loading maintenance history..." />;
  if (error) return <ErrorState error={error} retry={load} />;

  const counts = {
    verified: records.filter((r) => r.status === 'verified_successful').length,
    failed: records.filter((r) => r.status === 'failed').length,
    active: records.filter((r) => ['proposed', 'approved', 'in_progress'].includes(r.status)).length,
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Maintenance History" subtitle="Record interventions, verify outcomes and build operational memory.">
        <button className="btn btn-primary" onClick={() => setFormOpen((o) => !o)}>
          <Plus size={15} /> New Record
        </button>
      </PageHeader>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: 'Verified Successful', value: counts.verified, icon: CheckCircle2, color: 'var(--normal)' },
          { label: 'Failed Interventions', value: counts.failed, icon: XCircle, color: 'var(--critical)' },
          { label: 'Active Work Orders', value: counts.active, icon: Wrench, color: 'var(--warning)' },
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

      {formOpen && (
        <Card>
          <SectionTitle>New Maintenance Record</SectionTitle>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium">Equipment *</span>
              <select className="input" value={equipmentId} onChange={(e) => setEquipmentId(e.target.value)}>
                <option value="">Select equipment...</option>
                {equipment.map((eq) => <option key={eq.id} value={eq.id}>{eq.code} — {eq.name}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium">Related incident</span>
              <select className="input" value={incidentId} onChange={(e) => setIncidentId(e.target.value)}>
                <option value="">None</option>
                {incidents.map((i) => <option key={i.id} value={i.id}>{i.code} — {i.equipment?.code}</option>)}
              </select>
            </label>
            <label className="block md:col-span-2">
              <span className="mb-1.5 block text-xs font-medium">Maintenance action *</span>
              <input className="input" value={action} onChange={(e) => setAction(e.target.value)} placeholder="e.g. Condenser cleaning and coil inspection" />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium">Technician *</span>
              <input className="input" value={technician} onChange={(e) => setTechnician(e.target.value)} placeholder="e.g. Ravi Kumar" />
            </label>
            <label className="block md:col-span-2">
              <span className="mb-1.5 block text-xs font-medium">Technician notes</span>
              <textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </label>
          </div>
          <div className="mt-4 flex justify-end gap-3">
            <button className="btn btn-ghost" onClick={() => setFormOpen(false)}>Cancel</button>
            <button className="btn btn-primary" disabled={busy} onClick={submitRecord}>
              {busy && <Spinner className="!h-4 !w-4" />} Create Record
            </button>
          </div>
        </Card>
      )}

      <Card>
        <SectionTitle>All Maintenance Records</SectionTitle>
        {records.length === 0 ? (
          <p className="py-12 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
            No maintenance records yet. Create one or approve a recommendation first.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="text-left text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {['ID', 'Equipment', 'Incident', 'Action', 'Technician', 'Date', 'Status', ''].map((h) => (
                    <th key={h} className="pb-3 pr-4 font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {records.map((r) => (
                  <tr key={r.id} style={{ borderTop: '1px solid var(--border)' }}>
                    <td className="py-3 pr-4 font-medium">{r.code}</td>
                    <td className="py-3 pr-4">{r.equipment?.code}</td>
                    <td className="py-3 pr-4">{r.incidents?.code ?? '—'}</td>
                    <td className="max-w-[220px] truncate py-3 pr-4">{r.action_performed}</td>
                    <td className="py-3 pr-4">{r.technician}</td>
                    <td className="tnum py-3 pr-4" style={{ color: 'var(--text-secondary)' }}>{new Date(r.performed_at).toLocaleDateString()}</td>
                    <td className="py-3 pr-4"><StatusBadge status={r.status} /></td>
                    <td className="py-3">
                      {['completed', 'in_progress', 'approved'].includes(r.status) && (
                        <button
                          className="btn btn-ghost !px-2.5 !py-1 text-xs"
                          onClick={() => { setVerifying(r); setVOutcome('verified_successful'); }}
                        >
                          <HelpCircle size={13} /> Verify Outcome
                        </button>
                      )}
                      {r.status === 'proposed' && (
                        <button
                          className="btn btn-ghost !px-2.5 !py-1 text-xs"
                          onClick={async () => {
                            try {
                              await maintenanceApi.update(r.id, { status: 'in_progress' });
                              await load();
                              setToast({ message: `${r.code} marked in progress`, kind: 'success' });
                            } catch (e) {
                              setToast({ message: e instanceof Error ? e.message : 'Update failed', kind: 'error' });
                            }
                          }}
                        >
                          Start Work
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Verification dialog */}
      {verifying && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setVerifying(null)}>
          <div className="card w-full max-w-lg p-6" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-1 text-lg font-semibold">Verify Outcome — {verifying.code}</h3>
            <p className="mb-4 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Record fresh readings for {verifying.equipment?.code} after the intervention. A verified
              successful outcome resolves the incident and retains the experience to memory. Equipment
              must have returned to its target temperature range.
            </p>
            <div className="grid grid-cols-3 gap-3">
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium">Temperature (°C)</span>
                <input className="input" type="number" step="0.1" value={vTemp} onChange={(e) => setVTemp(e.target.value)} />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium">Vibration (mm/s)</span>
                <input className="input" type="number" step="0.1" value={vVibration} onChange={(e) => setVVibration(e.target.value)} />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium">Power (kW)</span>
                <input className="input" type="number" step="0.1" value={vPower} onChange={(e) => setVPower(e.target.value)} />
              </label>
            </div>
            <label className="mt-3 block">
              <span className="mb-1.5 block text-xs font-medium">Outcome</span>
              <select className="input" value={vOutcome} onChange={(e) => setVOutcome(e.target.value)}>
                <option value="verified_successful">Verified Successful</option>
                <option value="failed">Failed</option>
                <option value="unable_to_determine">Unable to Determine</option>
              </select>
            </label>
            <label className="mt-3 block">
              <span className="mb-1.5 block text-xs font-medium">Follow-up notes</span>
              <textarea className="input" rows={2} value={vNotes} onChange={(e) => setVNotes(e.target.value)} />
            </label>
            <div className="mt-5 flex justify-end gap-3">
              <button className="btn btn-ghost" onClick={() => setVerifying(null)}>Cancel</button>
              <button className="btn btn-primary" disabled={busy} onClick={submitVerification}>
                {busy && <Spinner className="!h-4 !w-4" />} Record Outcome
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && <Toast message={toast.message} kind={toast.kind} onDone={() => setToast(null)} />}
      <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
        Verified outcomes update the incident timeline, resolve the incident and create a memory
        retention event. Never mark unverified work as successful.
      </p>
      <Link to="/incidents" className="text-sm font-medium" style={{ color: 'var(--accent)' }}>View related incidents</Link>
    </div>
  );
}
