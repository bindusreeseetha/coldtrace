import { useState } from 'react';
import { Bell, Moon, Search, Sun, ChevronDown, Snowflake, Menu } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';

const TITLES: Record<string, { title: string; crumb: string }> = {
  '/dashboard': { title: 'Overview', crumb: 'Dashboard' },
  '/monitoring': { title: 'Live Equipment Monitoring', crumb: 'Monitoring' },
  '/incidents': { title: 'Incident Management', crumb: 'Incidents' },
  '/memory': { title: 'AI Memory & Insights', crumb: 'Memory' },
  '/recommendations': { title: 'AI Recommendations', crumb: 'Recommendations' },
  '/maintenance': { title: 'Maintenance History', crumb: 'Maintenance' },
  '/settings': { title: 'Settings', crumb: 'Settings' },
};

export function Topbar({
  theme, onToggleTheme, onOpenNav,
}: { theme: 'light' | 'dark'; onToggleTheme: () => void; onOpenNav: () => void }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [notifOpen, setNotifOpen] = useState(false);
  const meta = TITLES[location.pathname] ?? { title: 'COLDTRACE', crumb: 'Home' };

  return (
    <header
      className="sticky top-0 z-30 flex h-16 items-center gap-4 px-4 md:px-8"
      style={{ backgroundColor: 'var(--bg)', borderBottom: '1px solid var(--border)' }}
    >
      <button className="md:hidden" onClick={onOpenNav} aria-label="Open navigation" style={{ color: 'var(--text)' }}>
        <Menu size={20} />
      </button>

      <div className="min-w-0 flex-1">
        <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{meta.crumb}</p>
        <h1 className="truncate text-base font-semibold" style={{ color: 'var(--text)' }}>{meta.title}</h1>
      </div>

      <div className="relative hidden md:block">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--disabled)' }} />
        <input
          className="input pl-9"
          style={{ width: 220 }}
          placeholder="Search incidents..."
          onKeyDown={(e) => {
            if (e.key === 'Enter') navigate(`/incidents?search=${encodeURIComponent((e.target as HTMLInputElement).value)}`);
          }}
        />
      </div>

      <span
        className="hidden rounded-full border px-2.5 py-1 text-[11px] font-medium sm:inline-flex"
        style={{ color: 'var(--warning)', borderColor: '#F4B74055', backgroundColor: '#F4B74014' }}
      >
        DEMO SIMULATION
      </span>

      <div className="relative">
        <button
          className="rounded-lg p-2 transition-colors hover:bg-opacity-10"
          style={{ color: 'var(--text-secondary)' }}
          aria-label="Notifications"
          onClick={() => setNotifOpen((o) => !o)}
        >
          <Bell size={18} />
        </button>
        {notifOpen && (
          <div
            className="card absolute right-0 top-11 z-50 w-72 p-2 shadow-xl"
            style={{ backgroundColor: 'var(--card-elevated)' }}
          >
            <button
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors"
              onClick={() => { setNotifOpen(false); navigate('/incidents'); }}
            >
              <Bell size={15} style={{ color: 'var(--warning)' }} />
              <span>View active incidents and alerts</span>
            </button>
            <button
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors"
              onClick={() => { setNotifOpen(false); navigate('/recommendations'); }}
            >
              <Snowflake size={15} style={{ color: 'var(--info)' }} />
              <span>Pending AI recommendations</span>
            </button>
          </div>
        )}
      </div>

      <button
        className="rounded-lg p-2 transition-colors"
        style={{ color: 'var(--text-secondary)' }}
        onClick={onToggleTheme}
        aria-label="Toggle theme"
      >
        {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
      </button>

      <button
        className="hidden items-center gap-2 rounded-lg px-2 py-1.5 sm:flex"
        onClick={() => navigate('/settings')}
        style={{ color: 'var(--text)' }}
      >
        <div
          className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold"
          style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
        >
          OP
        </div>
        <ChevronDown size={14} style={{ color: 'var(--text-secondary)' }} />
      </button>
    </header>
  );
}
