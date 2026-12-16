import { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Activity, AlertTriangle, BrainCircuit, Sparkles, Wrench, Settings,
  ChevronLeft, Snowflake, LogOut, User,
} from 'lucide-react';

const NAV = [
  { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { to: '/monitoring', label: 'Live Monitoring', icon: Activity },
  { to: '/incidents', label: 'Incident Management', icon: AlertTriangle },
  { to: '/memory', label: 'AI Memory & Insights', icon: BrainCircuit },
  { to: '/recommendations', label: 'AI Recommendations', icon: Sparkles },
  { to: '/maintenance', label: 'Maintenance History', icon: Wrench },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const [signingOut, setSigningOut] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogout = () => {
    setSigningOut(true);
    setTimeout(() => navigate('/login'), 300);
  };

  return (
    <aside
      className="flex h-screen flex-col transition-[width] duration-200"
      style={{ width: collapsed ? 68 : 248, backgroundColor: 'var(--sidebar)', borderRight: '1px solid var(--border)' }}
    >
      <div className="flex items-center gap-3 px-4 py-5">
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
          style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
        >
          <Snowflake size={20} />
        </div>
        {!collapsed && (
          <div className="min-w-0">
            <p className="truncate text-sm font-bold tracking-wide">COLDTRACE</p>
            <p className="truncate text-[11px]" style={{ color: 'var(--text-secondary)' }}>Industrial Intelligence</p>
          </div>
        )}
      </div>

      <nav className="flex-1 space-y-1 px-2 py-2">
        {NAV.map(({ to, label, icon: Icon }) => {
          const active = location.pathname.startsWith(to);
          return (
            <NavLink
              key={to}
              to={to}
              title={collapsed ? label : undefined}
              className="relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors"
              style={{
                color: active ? 'var(--accent)' : 'var(--text-secondary)',
                backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
              }}
            >
              {active && (
                <span
                  className="absolute left-0 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full"
                  style={{ backgroundColor: 'var(--accent)' }}
                />
              )}
              <Icon size={18} className="shrink-0" />
              {!collapsed && <span className="truncate">{label}</span>}
            </NavLink>
          );
        })}
      </nav>

      <div className="space-y-2 px-2 pb-4" style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
        {!collapsed && (
          <div className="flex items-center gap-3 px-3 py-2">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-full"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <User size={16} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">Operator</p>
              <p className="truncate text-[11px]" style={{ color: 'var(--text-secondary)' }}>Facility Operator</p>
            </div>
          </div>
        )}
        <div className="flex items-center gap-1">
          <button
            onClick={handleLogout}
            className="flex flex-1 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors"
            style={{ color: 'var(--text-secondary)' }}
            title="Logout"
          >
            <LogOut size={18} />
            {!collapsed && 'Logout'}
          </button>
          <button
            onClick={onToggle}
            className="rounded-lg p-2 transition-colors"
            style={{ color: 'var(--text-secondary)' }}
            aria-label="Toggle sidebar"
          >
            <ChevronLeft size={16} className={`transition-transform duration-200 ${collapsed ? 'rotate-180' : ''}`} />
          </button>
        </div>
        {!collapsed && (
          <p className="px-3 text-[10px]" style={{ color: 'var(--disabled)' }}>v1.0.0 · DEMO</p>
        )}
      </div>
      {signingOut && <div className="absolute inset-0" style={{ backgroundColor: 'var(--bg)', opacity: 0.5 }} />}
    </aside>
  );
}
