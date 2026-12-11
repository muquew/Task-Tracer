import { Component, type ErrorInfo, type ReactNode } from 'react';
import { isChunkLoadError } from '../lazy';
import { stringsFor, type Language } from '../i18n/ui';
import styles from './ErrorBoundary.module.css';

interface Props {
  language: Language;
  /** Changing this value clears a caught error (e.g. route change). */
  resetKey?: string;
  /** 'page' fills the viewport (root); 'inline' is a compact card. */
  variant?: 'page' | 'inline';
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/**
 * Last line of defense against a white screen: render errors and failed
 * lazy chunks (stale tab after a service-worker update) land here with a
 * reload prompt instead of unmounting the whole app. Task data lives in
 * IndexedDB and is untouched by a render crash — the copy says so.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[task-tracer] render error caught by boundary', error, info.componentStack);
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  private retry = () => this.setState({ error: null });

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const s = stringsFor(this.props.language);
    const chunk = isChunkLoadError(error);
    return (
      <div
        className={this.props.variant === 'inline' ? styles.inline : styles.page}
        role="alert"
        data-error-boundary={chunk ? 'chunk' : 'render'}
      >
        <div className={styles.card}>
          <h1 className={styles.title}>{chunk ? s.crashUpdateTitle : s.crashTitle}</h1>
          <p className={styles.body}>{chunk ? s.crashUpdateBody : s.crashBody}</p>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.primary}
              /* eslint-disable-next-line jsx-a11y/no-autofocus -- recovery action in a user-facing error dialog */
              autoFocus
              onClick={() => window.location.reload()}
            >
              {s.crashReload}
            </button>
            {!chunk && (
              <button type="button" className={styles.ghost} onClick={this.retry}>
                {s.crashRetry}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
