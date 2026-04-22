import type {
  ExtractRequest,
  ExtractResponse,
  CreateRequest,
  CreateResponse,
} from "@calendar-agent/shared-types";

const API_BASE = import.meta.env.VITE_API_BASE ?? "http://localhost:3000";

export interface Me {
  connected: boolean;
  email: string | null;
  timezone: string | null;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: "include",
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`${res.status} ${res.statusText}: ${text.slice(0, 400)}`);
  }
  return res.json() as Promise<T>;
}

export function getMe(): Promise<Me> {
  return request<Me>("/me");
}

export function googleAuthUrl(): string {
  return `${API_BASE}/auth/google/start`;
}

export function extractEvent(body: ExtractRequest): Promise<ExtractResponse> {
  return request<ExtractResponse>("/extract-event", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function createEvent(body: CreateRequest): Promise<CreateResponse> {
  return request<CreateResponse>("/create-event", {
    method: "POST",
    body: JSON.stringify(body),
  });
}
