import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Building2, Cpu, CheckCircle2, AlertTriangle, XOctagon, Activity, BrainCircuit, ArrowRight,
} from 'lucide-react';
import {
  Area, AreaChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts';
import { overviewApi } from '@/services/api';
import type { OverviewData } from '@/types';
import { Card, ErrorState, LoadingState, SectionTitle, StatusBadge } from '@/components/common/ui';

const KPI_CARDS = [
  { key: 'facilities', label: 'Total Facilities', icon: Building2, desc: 'Configured cold-storage sites', color: 'var(--info)' },
  { key: 'totalEquipment', label: 'Total Equipment', icon: Cpu, desc: 'Monitored compressor units', color: 'var(--accent)' },
  { key: 'normal', label: 'Normal Equipment', icon: CheckCircle2, desc: 'Operating within target range', color: 'var(--normal)' },
  { key: 'warning', label: 'Warning Equipment', icon: AlertTriangle, desc: 'Abnormal readings detected', color: 'var(--warning)' },
  { key: 'critical', label: 'Critical Equipment', icon: XOctagon, desc: 'Threshold exceeded — act now', color: 'var(--critical)' },
  { key: 'activeIncidents', label: 'Active Incidents', icon: Activity, desc: 'Open, in review or maintenance', color: 'var(--critical)' },
] as const;

export function Dashboard() {
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const navigate = useNavigate();

  const load = () => {
    setLoading(true);
    setError(null);
    overviewApi.get()
      .then(setData)
      .catch(setError)
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  if (loading) return <LoadingState label="Loading operational overview..." />;
  if (error) return <ErrorState error={error} retry={load} />;
  if (!data) return null;

  const { stats, equipment, incidents, latestReadings } = data;
  const values: Record<string, number> = {
    facilities: 1,
    totalEquipment: stats.totalEquipment,
    normal: stats.normal,
    warning: stats.warning,
    critical: stats.critical,
    activeIncidents: stats.activeIncidents,
  };
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  const donutData = [
    { name: 'Normal', value: stats.normal, color: '#16A36A' },
    { name: 'Warning', value: stats.warning, color: '#F4B740' },
    { name: 'Critical', value: stats.critical, color: '#E34D59' },
  ].filter((d) => d.value > 0);

  // Build the temperature trend from the latest stored readings, oldest to newest.
  const trend = [...latestReadings]
    .reverse()
    .map((r) => ({
      time: new Date(r.recorded_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      temperature: r.temperature,
      warning: 8,
      critical: 12,
      target: 4,
    }));

  const latestInsight = incidents.find((i) => i.status !== 'resolved');
  const recent = incidents.slice(0, 5);
  const facility = equipment[0]?.facilities;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold md:text-3xl" style={{ color: 'var(--text)' }}>
          {greeting}, Operator
        </h1>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
          Monitor equipment health, understand operational risks and prevent recurring failures.
        </p>
        <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
          {facility ? `${facility.name} (${facility.code})` : 'No facility configured'} · Simulated readings · DEMO
        </p>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {KPI_CARDS.map(({ key, label, icon: Icon, desc, color }) => (
          <Card key={key} className="transition-shadow hover:shadow-md" onClick={() => navigate(key === 'facilities' || key === 'totalEquipment' ? '/monitoring' : key === 'activeIncidents' ? '/incidents' : '/monitoring')}>
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{label}</p>
                <p className="tnum mt-2 text-3xl font-bold" style={{ color }}>{values[key]}</p>
              </div>
              <Icon size={20} style={{ color }} />
            </div>
            <p className="mt-3 text-[11px]" style={{ color: 'var(--text-secondary)' }}>{desc}</p>
          </Card>
        ))}
      </div>

      {/* Charts row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card>
          <SectionTitle>Equipment Health</SectionTitle>
          {donutData.length === 0 ? (
            <p className="py-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>No equipment configured.</p>
          ) : (
            <>
              <ResponsiveContainer width="100%" height={220}>
                <PieChart>
                  <Pie data={donutData} dataKey="value" innerRadius={55} outerRadius={85} paddingAngle={3} strokeWidth={0}>
                    {donutData.map((d) => <Cell key={d.name} fill={d.color} />)}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
              <div className="mt-2 flex justify-center gap-4 text-xs" style={{ color: 'var(--text-secondary)' }}>
                {donutData.map((d) => <span key={d.name}>{d.name}: <strong className="tnum">{d.value}</strong></span>)}
              </div>
            </>
          )}
        </Card>

        <Card className="lg:col-span-2">
          <SectionTitle>Temperature Trend (all equipment)</SectionTitle>
          {trend.length === 0 ? (
            <p className="py-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
              No readings yet. Start the simulation on the Live Monitoring page.
            </p>
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart data={trend}>
                <defs>
                  <linearGradient id="tempFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#16B8D4" stopOpacity={0.3} />
                    <stop offset="100%" stopColor="#16B8D4" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="time" tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} />
                <YAxis tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} unit="°C" />
                <Tooltip
                  contentStyle={{ backgroundColor: 'var(--card-elevated)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text)' }}
                />
                <Area type="monotone" dataKey="temperature" name="Temperature" stroke="#16B8D4" fill="url(#tempFill)" strokeWidth={2} dot={false} />
                <Area type="monotone" dataKey="warning" name="Warning threshold" stroke="#F4B740" fill="none" strokeDasharray="5 5" dot={false} />
                <Area type="monotone" dataKey="critical" name="Critical threshold" stroke="#E34D59" fill="none" strokeDasharray="5 5" dot={false} />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </Card>
      </div>

      {/* Facility risk + AI insight */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <SectionTitle>Facility Risk Overview</SectionTitle>
          <div className="rounded-lg p-4" style={{ backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}>
            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium">{facility?.name ?? '—'}</p>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {equipment.length} equipment · {stats.critical} critical · {stats.activeIncidents} active incidents
                </p>
              </div>
              <StatusBadge status={stats.critical > 0 ? 'critical' : stats.warning > 0 ? 'warning' : 'normal'} />
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded-lg p-2" style={{ backgroundColor: 'var(--card)' }}>
                <p className="tnum text-lg font-semibold" style={{ color: 'var(--normal)' }}>{stats.normal}</p>
                <p style={{ color: 'var(--text-secondary)' }}>Normal</p>
              </div>
              <div className="rounded-lg p-2" style={{ backgroundColor: 'var(--card)' }}>
                <p className="tnum text-lg font-semibold" style={{ color: 'var(--warning)' }}>{stats.warning}</p>
                <p style={{ color: 'var(--text-secondary)' }}>Warning</p>
              </div>
              <div className="rounded-lg p-2" style={{ backgroundColor: 'var(--card)' }}>
                <p className="tnum text-lg font-semibold" style={{ color: 'var(--critical)' }}>{stats.critical}</p>
                <p style={{ color: 'var(--text-secondary)' }}>Critical</p>
              </div>
            </div>
          </div>
        </Card>

        <Card>
          <SectionTitle>AI Insights</SectionTitle>
          {latestInsight ? (
            <div className="rounded-lg p-4" style={{ backgroundColor: 'var(--accent-soft)', border: '1px solid var(--border)' }}>
              <div className="flex items-start gap-3">
                <BrainCircuit size={20} style={{ color: 'var(--accent)' }} className="mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm">
                    {latestInsight.equipment?.code} shows {latestInsight.anomaly_type.replace(/_/g, ' ')}.
                    A historical memory search has been initiated — review the retrieved experience in
                    AI Memory & Insights.
                  </p>
                  <Link
                    to="/memory"
                    className="mt-3 inline-flex items-center gap-1 text-sm font-medium"
                    style={{ color: 'var(--accent)' }}
                  >
                    View memory record <ArrowRight size={14} />
                  </Link>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-lg p-4 text-sm" style={{ backgroundColor: 'var(--bg)', color: 'var(--text-secondary)' }}>
              No active abnormal conditions. AI insights appear here when supported by retrieved memory
              or a live anomaly.
            </div>
          )}
        </Card>
      </div>

      {/* Recent incidents */}
      <Card>
        <SectionTitle action={<Link to="/incidents" className="text-sm font-medium" style={{ color: 'var(--accent)' }}>View all</Link>}>
          Recent Incidents
        </SectionTitle>
        {recent.length === 0 ? (
          <p className="py-8 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
            No incidents recorded. The system is operating normally.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs" style={{ color: 'var(--text-secondary)' }}>
                  <th className="pb-3 pr-4 font-medium">Incident</th>
                  <th className="pb-3 pr-4 font-medium">Equipment</th>
                  <th className="pb-3 pr-4 font-medium">Severity</th>
                  <th className="pb-3 pr-4 font-medium">Detected</th>
                  <th className="pb-3 pr-4 font-medium">Status</th>
                  <th className="pb-3 font-medium" />
                </tr>
              </thead>
              <tbody>
                {recent.map((inc) => (
                  <tr key={inc.id} style={{ borderTop: '1px solid var(--border)' }}>
                    <td className="py-3 pr-4 font-medium">{inc.code}</td>
                    <td className="py-3 pr-4">{inc.equipment?.code}</td>
                    <td className="py-3 pr-4"><StatusBadge status={inc.severity} /></td>
                    <td className="tnum py-3 pr-4" style={{ color: 'var(--text-secondary)' }}>
                      {new Date(inc.detected_at).toLocaleString()}
                    </td>
                    <td className="py-3 pr-4"><StatusBadge status={inc.status} /></td>
                    <td className="py-3">
                      <Link to="/incidents" className="text-sm font-medium" style={{ color: 'var(--accent)' }}>Details</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
