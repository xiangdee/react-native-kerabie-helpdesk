import { reportApiFailure } from './errorReporter';
const BASE = 'https://api.kerabie.com';
const TIMEOUT_MS = 20_000;

interface ApiConfig {
  widgetKey: string;
  sessionId: string;
}

let _config: ApiConfig | null = null;

/**
 * fetch() with a timeout and one automatic retry on timeout/network failure.
 * The OS can leave a backgrounded app's pooled connections dead without ever
 * telling the JS layer, so the first request after reopening the app just
 * hangs on a connection that will never respond — plain fetch() has no
 * timeout at all, so that hang was previously permanent, not just slow.
 * Confirmed live as "upload timeout" / message-send timeout right after
 * leaving and reopening the app. A request that timed out or failed before
 * any response came back never reached the server, so retrying it once is
 * safe regardless of method.
 */
async function doFetch(url: string, init: RequestInit): Promise<Response> {
  // Reports a request that failed for good (after the retry below): no answer, or a server error.
  try {
    const res = await doFetchInner(url, init);
    if (res.status >= 500) reportApiFailure(init.method ?? 'GET', url, res.status);
    return res;
  } catch (err) {
    reportApiFailure(init.method ?? 'GET', url, undefined, err);
    throw err;
  }
}

async function doFetchInner(url: string, init: RequestInit): Promise<Response> {
  const attempt = async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    return await attempt();
  } catch (err) {
    if ((err as Error)?.name === 'AbortError' || err instanceof TypeError) {
      return attempt();
    }
    throw err;
  }
}

export const ApiService = {
  init(config: ApiConfig) {
    _config = config;
  },

  /** The widget key this app was initialised with ('' before init) — used to scope remembered content per widget. */
  widgetKey(): string {
    return _config?.widgetKey ?? '';
  },

  async post<T = any>(path: string, body: unknown): Promise<T> {
    if (!_config) throw new Error('ApiService not initialized');
    const res = await doFetch(`${BASE}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-widget-key': _config.widgetKey,
        'x-session-id': _config.sessionId,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error((err as any).message ?? `HTTP ${res.status}`);
    }
    return res.json();
  },

  // multipart/form-data — used for file uploads. No Content-Type header set
  // here: RN's fetch derives the multipart boundary itself from the
  // FormData, and setting it manually breaks the boundary.
  async postForm<T = any>(path: string, form: FormData): Promise<T> {
    if (!_config) throw new Error('ApiService not initialized');
    const res = await doFetch(`${BASE}${path}`, {
      method: 'POST',
      headers: {
        'x-widget-key': _config.widgetKey,
        'x-session-id': _config.sessionId,
      },
      body: form,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error((err as any).message ?? `HTTP ${res.status}`);
    }
    return res.json();
  },

  /** Error reports from the SDK itself. Works before init (no key yet) and never throws; the server answers 204. */
  async reportClientError(body: Record<string, unknown>): Promise<void> {
    await doFetch(`${BASE}/public/client-errors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, widgetKey: _config?.widgetKey }),
    }).catch(() => {});
  },

  async delete<T = any>(path: string): Promise<T> {
    if (!_config) throw new Error('ApiService not initialized');
    const res = await doFetch(`${BASE}${path}`, {
      method: 'DELETE',
      headers: {
        'x-widget-key': _config.widgetKey,
        'x-session-id': _config.sessionId,
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  },

  async get<T = any>(path: string, params?: Record<string, string>): Promise<T> {
    if (!_config) throw new Error('ApiService not initialized');
    const url = new URL(`${BASE}${path}`);
    if (params) Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
    const res = await doFetch(url.toString(), {
      headers: {
        'x-widget-key': _config.widgetKey,
        'x-session-id': _config.sessionId,
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  },
};
