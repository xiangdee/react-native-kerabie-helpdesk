import { Platform } from 'react-native';
import { ApiService } from './api.service';

// Reports errors that come from this SDK to the Kerabie API, and logs them to the device console too.
//
// The SDK lives inside someone else's app, so the app-wide JS error hook sees the HOST app's errors as well. Those are
// not ours to report: only an error whose stack points at this package is. The hook also always hands the error on to
// whatever handler was installed before, so the host app's own crash reporting keeps working.

const MAX_REPORTS_PER_SESSION = 10;
const seen = new Set<string>();
let sent = 0;
let installed = false;

const OURS = /react-native-kerabie-helpdesk|kerabie-helpdesk/i;

export interface ErrorReport {
  type: 'uncaught' | 'unhandledrejection' | 'render' | 'upload' | 'handled';
  message: string;
  stack?: string;
  context?: Record<string, unknown>;
}

export function errorFrom(err: unknown): { message: string; stack?: string } {
  if (err instanceof Error) return { message: err.message, stack: err.stack };
  if (typeof err === 'string') return { message: err };
  try { return { message: JSON.stringify(err) }; } catch { return { message: String(err) }; }
}

/** Never throws. Safe to call from inside a catch block. */
export function reportError(report: ErrorReport): void {
  try {
    console.error(`[kerabie-sdk] ${report.type}:`, report.message, report.context ?? '');

    const key = `${report.type}|${report.message}`;
    if (seen.has(key) || sent >= MAX_REPORTS_PER_SESSION) return;
    seen.add(key);
    sent++;

    ApiService.reportClientError({
      source: 'sdk',
      platform: Platform.OS,
      type: report.type,
      message: report.message,
      stack: report.stack,
      context: report.context ? JSON.stringify(report.context) : undefined,
    }).catch(() => {});
  } catch { /* reporting must never throw */ }
}

/** App-wide hooks, limited to errors from this package. Call once; later calls do nothing. */
export function installGlobalErrorHandlers(): void {
  if (installed) return;
  installed = true;
  try {
    const EU = (globalThis as any).ErrorUtils;
    const previous = EU?.getGlobalHandler?.();
    EU?.setGlobalHandler?.((error: any, isFatal?: boolean) => {
      const { message, stack } = errorFrom(error);
      if (stack && OURS.test(stack)) reportError({ type: 'uncaught', message, stack, context: { isFatal } });
      previous?.(error, isFatal);
    });
  } catch { /* best effort */ }

  // Promise rejections nobody handled. Production only: the tracker is a single slot shared with React Native, and in
  // development it is the one that warns the host app's developer. Only rejections whose stack is ours are reported.
  if (!__DEV__) {
    try {
      // Hermes has one slot for this, shared with the host app (Kerabie's own apps use the same registry): the first to
      // start installs the tracker, later ones just add a listener, so nobody overwrites anybody.
      const g = globalThis as any;
      if (!g.__kerabieRejectionListeners) {
        g.__kerabieRejectionListeners = [];
        g.HermesInternal?.enablePromiseRejectionTracker?.({
          allRejections: true,
          onUnhandled: (_id: number, error: unknown) => {
            for (const l of g.__kerabieRejectionListeners) { try { l(error); } catch { /* ignore */ } }
          },
        });
      }
      g.__kerabieRejectionListeners.push((error: unknown) => {
        const { message, stack } = errorFrom(error);
        if (stack && OURS.test(stack)) reportError({ type: 'unhandledrejection', message, stack });
      });
    } catch { /* best effort */ }
  }
}

/** A request to the Kerabie API that failed for good: no answer, or a server error. No query string, no body. */
export function reportApiFailure(method: string, url: string, status: number | undefined, err?: unknown): void {
  try {
    if (url.includes('client-errors')) return;
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
    reportError({
      type: 'handled',
      message: `${method.toUpperCase()} ${path.replace(/\d+/g, ':id')} -> ${status ?? (err as Error)?.name ?? 'no response'}`,
      context: { status },
    });
  } catch { /* reporting must never throw */ }
}
