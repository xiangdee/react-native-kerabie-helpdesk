import React from 'react';
import { errorFrom, reportError } from '../services/errorReporter';

/**
 * Wraps the SDK's own screens only (never the host app's children): a crash while drawing the chat is reported and
 * the chat closes to nothing, instead of taking the whole app down with it.
 */
export class SdkErrorBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: { componentStack?: string | null }) {
    reportError({ type: 'render', ...errorFrom(error), context: { componentStack: info?.componentStack?.slice(0, 800) } });
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
