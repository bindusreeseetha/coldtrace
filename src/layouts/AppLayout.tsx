import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Snowflake } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { useTheme } from '@/hooks/useTheme';

export function AppLayout() {
  const { theme, toggle } = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [lastUpdate, setLastUpdate] = useState<string>('');

  useEffect(() => {
    const update = () => setLastUpdate(new Date().toLocaleTimeString());
    update();
    const t = setInterval(update, 60_000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="flex min-h-screen" style={{ backgroundColor: 'var(--bg)' }}>
      {/* Desktop sidebar */}
      <div className="hidden md:block">
        <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
      </div>

      {/* Mobile drawer */}
      {mobileNav && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMobileNav(false)} />
          <div className="absolute left-0 top-0">
            <Sidebar collapsed={false} onToggle={() => setMobileNav(false)} />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar theme={theme} onToggleTheme={toggle} onOpenNav={() => setMobileNav(true)} />
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 md:px-8">
          <Outlet />
        </main>
        <footer
          className="flex flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs md:px-8"
          style={{ color: 'var(--text-secondary)', borderTop: '1px solid var(--border)' }}
        >
          <span className="flex items-center gap-1.5">
            <Snowflake size={12} style={{ color: 'var(--accent)' }} />
            COLDTRACE | Cold-Storage Failure Prevention Intelligence
          </span>
          <span>
            Environment: DEMO · v1.0.0 · Last data update {lastUpdate || '—'}
          </span>
        </footer>
      </div>
    </div>
  );
}
