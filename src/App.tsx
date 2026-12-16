import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from '@/layouts/AppLayout';
import { Login } from '@/pages/Login';
import { Dashboard } from '@/pages/Dashboard';
import { Monitoring } from '@/pages/Monitoring';
import { Incidents } from '@/pages/Incidents';
import { Memory } from '@/pages/Memory';
import { Recommendations } from '@/pages/Recommendations';
import { Maintenance } from '@/pages/Maintenance';
import { Settings } from '@/pages/Settings';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route element={<AppLayout />}>
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/monitoring" element={<Monitoring />} />
          <Route path="/incidents" element={<Incidents />} />
          <Route path="/memory" element={<Memory />} />
          <Route path="/recommendations" element={<Recommendations />} />
          <Route path="/maintenance" element={<Maintenance />} />
          <Route path="/settings" element={<Settings />} />
        </Route>
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
