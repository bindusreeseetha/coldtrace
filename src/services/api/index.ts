import { api } from './client';
import type {
  Equipment, Incident, IncidentStatus, MaintenanceRecord, MemoryEvent,
  OverviewData, Recommendation, Reading, Scenario, SimulationSession,
} from '@/types';

export const overviewApi = {
  get: () => api.get<OverviewData>('/overview'),
};

export const equipmentApi = {
  list: () => api.get<Equipment[]>('/equipment'),
  get: (code: string) => api.get<Equipment>(`/equipment/${code}`),
  update: (code: string, payload: Partial<Equipment>) => api.patch<Equipment>(`/equipment/${code}`, payload),
};

export const readingsApi = {
  list: (equipment?: string, limit = 100) =>
    api.get<Reading[]>(`/readings?${new URLSearchParams({ ...(equipment ? { equipment } : {}), limit: String(limit) })}`),
};

export const simulationApi = {
  start: (scenario: Scenario) => api.post<SimulationSession>('/simulation/start', { scenario }),
  pause: () => api.post<SimulationSession | null>('/simulation/pause'),
  reset: () => api.post<{ reset: boolean }>('/simulation/reset'),
  status: () => api.get<SimulationSession | null>('/simulation/status'),
  tick: () => api.post<{ ticked: boolean; step: number; pipeline: Array<Record<string, string>> }>('/simulation/tick'),
};

export const incidentsApi = {
  list: (filters?: { status?: string; severity?: string; equipment?: string; search?: string }) => {
    const params = new URLSearchParams(Object.entries(filters ?? {}).filter(([, v]) => v) as [string, string][]);
    const qs = params.toString();
    return api.get<Incident[]>(`/incidents${qs ? `?${qs}` : ''}`);
  },
  get: (id: string) => api.get<Incident>(`/incidents/${id}`),
  updateStatus: (id: string, status: IncidentStatus) => api.patch<Incident>(`/incidents/${id}`, { status }),
};

export interface MemoryStatus {
  configured: boolean;
  status: 'connected' | 'configuration_required' | 'unavailable';
  mode: 'LIVE' | 'DEMO_MODE' | 'DISCONNECTED';
  bankId?: string;
  message?: string;
  error?: string;
  stats?: Record<string, unknown> | null;
  lastCheckedAt?: string;
}

export const memoryApi = {
  status: () => api.get<MemoryStatus>('/memory/status'),
  retain: (incidentId: string, payload: Record<string, unknown> = {}) =>
    api.post<MemoryEvent & { duplicate?: boolean }>('/memory/retain', { incident_id: incidentId, payload }),
  recall: (incidentId: string) =>
    api.post<{ memories: MemoryEvent[]; mode: string; error: string | null }>('/memory/recall', { incident_id: incidentId }),
  // Legacy alias kept for older callers; identical to recall.
  search: (incidentId: string) =>
    api.post<{ incident: Incident; memories: MemoryEvent[]; mode: string }>('/memory/search', { incident_id: incidentId }),
  reflect: (incidentId: string) =>
    api.post<{ incident: Incident; reflection: Record<string, unknown>; memories: MemoryEvent[] }>('/memory/reflect', { incident_id: incidentId }),
  history: (limit = 50) => api.get<MemoryEvent[]>(`/memory/history?limit=${limit}`),
};

export const recommendationsApi = {
  list: () => api.get<Recommendation[]>('/recommendations'),
  get: (id: string) => api.get<Recommendation>(`/recommendations/${id}`),
  generate: (incidentId: string) => api.post<Recommendation>('/recommendations/generate', { incident_id: incidentId }),
  approve: (id: string, note?: string, reviewer?: string) =>
    api.post<{ id: string; status: string }>(`/recommendations/${id}/approve`, { note, reviewer }),
  reject: (id: string, note?: string, reviewer?: string) =>
    api.post<{ id: string; status: string }>(`/recommendations/${id}/reject`, { note, reviewer }),
  update: (id: string, payload: Partial<Recommendation>) => api.patch<Recommendation>(`/recommendations/${id}`, payload),
};

export const maintenanceApi = {
  list: () => api.get<MaintenanceRecord[]>('/maintenance'),
  create: (payload: { equipment_id: string; incident_id?: string; action_performed: string; technician: string; notes?: string }) =>
    api.post<MaintenanceRecord>('/maintenance', payload),
  update: (id: string, payload: { status?: string; outcome?: string; verification_readings?: Record<string, unknown>; follow_up_notes?: string; technician?: string }) =>
    api.patch<MaintenanceRecord>(`/maintenance/${id}`, payload),
};
