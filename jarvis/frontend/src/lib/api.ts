export interface GatewaySession {
  baseUrl: string; // ex: https://jarvis.maison-le-guern.com
  accessKey: string;
}

const STORAGE_KEY = "jarvis.session";

export function loadSession(): GatewaySession | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as GatewaySession) : null;
  } catch {
    return null;
  }
}

export function saveSession(session: GatewaySession) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
}

export function clearSession() {
  localStorage.removeItem(STORAGE_KEY);
}

async function request<T>(session: GatewaySession, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${session.baseUrl}/api${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${session.accessKey}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
  if (!res.ok) throw new Error(`API ${path} -> HTTP ${res.status}`);
  const contentType = res.headers.get("content-type") ?? "";
  return (contentType.includes("application/json") ? res.json() : res.text()) as Promise<T>;
}

export const api = {
  status: (s: GatewaySession) => request<{ ha: boolean; docker: boolean; ai: boolean; time: string }>(s, "/status"),

  entities: (s: GatewaySession) => request<Record<string, any>>(s, "/ha/entities"),

  callService: (s: GatewaySession, domain: string, service: string, data: Record<string, unknown> = {}) =>
    request(s, "/ha/service", { method: "POST", body: JSON.stringify({ domain, service, data }) }),

  converse: (s: GatewaySession, text: string, conversationId?: string) =>
    request<{ speech: string; conversationId: string }>(s, "/ha/converse", {
      method: "POST",
      body: JSON.stringify({ text, conversationId }),
    }),

  containers: (s: GatewaySession) => request<any[]>(s, "/docker/containers"),

  containerAction: (s: GatewaySession, id: string, action: string) =>
    request(s, `/docker/containers/${id}/action`, { method: "POST", body: JSON.stringify({ action }) }),

  containerLogs: (s: GatewaySession, id: string) => request<string>(s, `/docker/containers/${id}/logs`),
};
