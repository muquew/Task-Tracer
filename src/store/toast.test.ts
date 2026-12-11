/**
 * User harm prevented: toasts stacking over each other (or over the
 * install/update prompts) and hiding actions like Undo. One toast is
 * visible; the rest queue (max 3) and surface in order.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showToast, useToastStore } from './toast';

describe('toast queue', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useToastStore.setState({ toast: null, queue: [] });
  });
  afterEach(() => vi.useRealTimers());

  it('shows one at a time, queues the rest in order', () => {
    showToast('备份已导出');
    showToast('已完成', { actionLabel: '撤销' });
    showToast('提醒');
    expect(useToastStore.getState().toast?.message).toBe('备份已导出');
    expect(useToastStore.getState().queue.map((t) => t.message)).toEqual(['已完成', '提醒']);
    vi.advanceTimersByTime(3000);
    expect(useToastStore.getState().toast?.message).toBe('已完成');
    vi.advanceTimersByTime(6500);
    expect(useToastStore.getState().toast?.message).toBe('提醒');
    vi.advanceTimersByTime(3000);
    expect(useToastStore.getState().toast).toBeNull();
  });

  it('caps the queue at 3, dropping the oldest waiting toast', () => {
    showToast('visible');
    for (const m of ['a', 'b', 'c', 'd']) showToast(m);
    expect(useToastStore.getState().queue.map((t) => t.message)).toEqual(['b', 'c', 'd']);
  });

  it('dismiss advances to the next queued toast', () => {
    showToast('one');
    showToast('two');
    useToastStore.getState().dismiss();
    expect(useToastStore.getState().toast?.message).toBe('two');
  });
});
