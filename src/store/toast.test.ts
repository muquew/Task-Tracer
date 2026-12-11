/**
 * User harm prevented: toasts stacking over each other (or over the
 * install/update prompts) and hiding actions like Undo — and the
 * opposite harm, FIFO queueing burying the latest action's feedback
 * behind seconds of stale toasts. One toast is visible; the newest
 * wins, except a visible error is never displaced by a normal toast.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showToast, useToastStore } from './toast';

describe('toast queue', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useToastStore.setState({ toast: null, queue: [] });
  });
  afterEach(() => vi.useRealTimers());

  it('newest toast replaces the visible one immediately', () => {
    showToast('已添加', { actionLabel: '撤销' });
    showToast('已添加', { actionLabel: '撤销' });
    showToast('已完成', { actionLabel: '撤销' });
    expect(useToastStore.getState().toast?.message).toBe('已完成');
    expect(useToastStore.getState().queue).toEqual([]);
    vi.advanceTimersByTime(6500);
    expect(useToastStore.getState().toast).toBeNull();
  });

  it('normal toasts queue behind a visible error, in order', () => {
    showToast('存储不可用', { tone: 'error' });
    showToast('已完成', { actionLabel: '撤销' });
    showToast('提醒');
    expect(useToastStore.getState().toast?.message).toBe('存储不可用');
    expect(useToastStore.getState().queue.map((t) => t.message)).toEqual(['已完成', '提醒']);
    vi.advanceTimersByTime(3000);
    expect(useToastStore.getState().toast?.message).toBe('已完成');
    vi.advanceTimersByTime(6500);
    expect(useToastStore.getState().toast?.message).toBe('提醒');
    vi.advanceTimersByTime(3000);
    expect(useToastStore.getState().toast).toBeNull();
  });

  it('a newer error replaces an error and keeps the queue behind it', () => {
    showToast('错误一', { tone: 'error' });
    showToast('已完成');
    showToast('错误二', { tone: 'error' });
    expect(useToastStore.getState().toast?.message).toBe('错误二');
    expect(useToastStore.getState().queue.map((t) => t.message)).toEqual(['已完成']);
  });

  it('caps the queue behind an error at 3, dropping the oldest', () => {
    showToast('错误', { tone: 'error' });
    for (const m of ['a', 'b', 'c', 'd']) showToast(m);
    expect(useToastStore.getState().queue.map((t) => t.message)).toEqual(['b', 'c', 'd']);
  });

  it('dismiss advances to the next queued toast', () => {
    showToast('错误', { tone: 'error' });
    showToast('two');
    useToastStore.getState().dismiss();
    expect(useToastStore.getState().toast?.message).toBe('two');
  });
});
