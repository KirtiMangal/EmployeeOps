
export interface ApiErrorShape {
  error: {
    code: string;
    message: string;
    details: Array<{ field?: string; message: string }>;
    request_id: string;
  };
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details: Array<{ field?: string; message: string }>;

  constructor(
    status: number,
    code: string,
    message: string,
    details: Array<{ field?: string; message: string }> = [],
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const ACCESS_KEY = 'eo_access_token';
const REFRESH_KEY = 'eo_refresh_token';

// Production and local API base URL
const API_BASE_URL =
  'https://employeeops-api.onrender.com/api/v1';

export function getTokens() {
  return {
    accessToken: localStorage.getItem(ACCESS_KEY),
    refreshToken: localStorage.getItem(REFRESH_KEY),
  };
}

export function setTokens(accessToken: string, refreshToken: string) {
  localStorage.setItem(ACCESS_KEY, accessToken);
  localStorage.setItem(REFRESH_KEY, refreshToken);
}

export function clearTokens() {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

let refreshInFlight: Promise<boolean> | null = null;

async function tryRefresh(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    const { refreshToken } = getTokens();

    if (!refreshToken) return false;

    try {
      const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });

      if (!res.ok) {
        clearTokens();
        return false;
      }

      const data = (await res.json()) as {
        access_token: string;
        refresh_token: string;
      };

      setTokens(data.access_token, data.refresh_token);
      return true;
    } catch {
      clearTokens();
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  retryOn401 = true,
): Promise<T> {
  const { accessToken } = getTokens();
  const headers = new Headers(options.headers);

  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (accessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401 && retryOn401 && getTokens().refreshToken) {
    const refreshed = await tryRefresh();

    if (refreshed) {
      return apiFetch<T>(path, options, false);
    }
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const body = (await res.json().catch(() => null)) as unknown;

  if (!res.ok) {
    const errBody = body as ApiErrorShape | null;

    throw new ApiClientError(
      res.status,
      errBody?.error?.code ?? 'REQUEST_FAILED',
      errBody?.error?.message ?? `Request failed (${res.status})`,
      errBody?.error?.details ?? [],
    );
  }

  return body as T;
}
