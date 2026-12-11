import { describe, expect, it, vi } from 'vitest';
import type { ReactElement, ReactNode } from 'react';
import { ErrorBoundary } from './ErrorBoundary';
import { stringsFor } from '../i18n/ui';

/** Flatten rendered element tree to its text + button labels. */
function collectText(node: ReactNode, out: string[] = []): string[] {
  if (node === null || node === undefined || typeof node === 'boolean') return out;
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node));
    return out;
  }
  if (Array.isArray(node)) {
    for (const child of node) collectText(child, out);
    return out;
  }
  const el = node as ReactElement<{ children?: ReactNode }>;
  if (el.props) collectText(el.props.children, out);
  return out;
}

function boundaryWith(error: Error, language: 'zh-CN' | 'en') {
  const boundary = new ErrorBoundary({ language, children: 'app' });
  boundary.state = ErrorBoundary.getDerivedStateFromError(error);
  return boundary;
}

describe('ErrorBoundary', () => {
  it('renders children when nothing threw', () => {
    const boundary = new ErrorBoundary({ language: 'en', children: 'app-content' });
    expect(boundary.render()).toBe('app-content');
  });

  it('renders recovery UI with reload on a render error (en)', () => {
    const text = collectText(boundaryWith(new Error('boom'), 'en').render()).join(' ');
    const s = stringsFor('en');
    expect(text).toContain(s.crashTitle);
    expect(text).toContain(s.crashBody);
    expect(text).toContain(s.crashReload);
    expect(text).toContain(s.crashRetry);
  });

  it('renders update copy without retry on a chunk failure (zh)', () => {
    const error = new TypeError('Failed to fetch dynamically imported module: /assets/x.js');
    const text = collectText(boundaryWith(error, 'zh-CN').render()).join(' ');
    const s = stringsFor('zh-CN');
    expect(text).toContain(s.crashUpdateTitle);
    expect(text).toContain(s.crashUpdateBody);
    expect(text).toContain(s.crashReload);
    expect(text).not.toContain(s.crashRetry);
  });

  it('clears the error when resetKey changes (route navigation)', () => {
    const boundary = boundaryWith(new Error('boom'), 'en');
    Object.assign(boundary, {
      props: { language: 'en', resetKey: 'library', children: 'app' },
    });
    const setState = vi.fn((patch: { error: Error | null }) => {
      boundary.state = patch;
    });
    boundary.setState = setState as typeof boundary.setState;
    boundary.componentDidUpdate({ language: 'en', resetKey: 'today', children: 'app' });
    expect(setState).toHaveBeenCalledWith({ error: null });
    expect(boundary.render()).toBe('app');
  });
});
