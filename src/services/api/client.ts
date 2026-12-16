import type { ApiResponse } from '@/types';

const BASE = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/api`;
const HEADERS = {
  Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
  'Content-Type': 'application/json',
};

export class ApiRequestError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { headers: HEADERS, ...options });
  } catch {
    throw new ApiRequestError('NETWORK_ERROR', 'Could not reach the server. Check your connection.');
  }
  let body: ApiResponse<T>;
  try {
    body = await res.json();
  } catch {
    throw new ApiRequestError('BAD_RESPONSE', `Server returned an unexpected response (${res.status}).`);
  }
  if (!body.success) {
    throw new ApiRequestError(body.error.code, body.error.message);
  }
  return body.data;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, payload?: unknown) =>
    request<T>(path, { method: 'POST', body: JSON.stringify(payload ?? {}) }),
  patch: <T>(path: string, payload: unknown) =>
    request<T>(path, { method: 'PATCH', body: JSON.stringify(payload) }),
};
