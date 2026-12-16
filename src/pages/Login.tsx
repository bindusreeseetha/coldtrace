import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Snowflake, Lock, User } from 'lucide-react';

export function Login() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [role, setRole] = useState('Facility Operator');

  const handleEnter = (e: React.FormEvent) => {
    e.preventDefault();
    sessionStorage.setItem('coldtrace-user', JSON.stringify({ name: name || 'Operator', role }));
    navigate('/dashboard');
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-4" style={{ backgroundColor: 'var(--bg)' }}>
      <div className="card w-full max-w-md p-8">
        <div className="mb-8 flex flex-col items-center text-center">
          <div
            className="mb-4 flex h-14 w-14 items-center justify-center rounded-xl"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <Snowflake size={28} />
          </div>
          <h1 className="text-2xl font-bold tracking-wide">COLDTRACE</h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
            Remembering Failures. Preventing the Next.
          </p>
        </div>

        <div
          className="mb-6 rounded-lg border px-4 py-3 text-xs"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--accent-soft)', color: 'var(--text-secondary)' }}
        >
          Demo access mode: this environment is a demonstration without a production authentication
          service. No private records or secrets are exposed. Enter a display name and role to continue.
        </div>

        <form onSubmit={handleEnter} className="space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">Display name</span>
            <div className="relative">
              <User size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--disabled)' }} />
              <input
                className="input pl-9"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Priya Sharma"
              />
            </div>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">Role</span>
            <select className="input" value={role} onChange={(e) => setRole(e.target.value)}>
              <option>Administrator</option>
              <option>Facility Operator</option>
              <option>Maintenance Technician</option>
              <option>Viewer</option>
            </select>
          </label>

          <button type="submit" className="btn btn-primary w-full">
            <Lock size={15} />
            Enter COLDTRACE
          </button>
        </form>
      </div>
    </div>
  );
}
