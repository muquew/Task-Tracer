import { create } from 'zustand';

/**
 * One visible toast at a time (actionable ~6.5s, plain ~3s;
 * hover/focus pauses). The newest toast wins: rapid actions (capture
 * ×3, then batch-complete) each emit actionable feedback, and FIFO
 * queueing buried the latest result behind up to ~20s of stale
 * toasts — whose Undo buttons all pointed at the single latest undo
 * slot anyway. So a new toast replaces the visible one immediately,
 * except that a visible error toast is never displaced by a normal
 * one: normal toasts queue behind it (max 3, oldest dropped) and
 * surface when it dismisses. Toasts never stack on top of each
 * other or of the persistent install/update prompts —
 * NotificationStack lays them out in one column.
 */
export interface Toast {
  id: number;
  message: string;
  actionLabel?: string | undefined;
  onAction?: (() => void) | undefined;
  tone: 'normal' | 'error';
}

interface ToastState {
  toast: Toast | null;
  queue: Toast[];
  show: (message: string, options?: { actionLabel?: string; onAction?: () => void; tone?: Toast['tone'] }) => void;
  dismiss: () => void;
  pause: () => void;
  resume: () => void;
}

const MAX_QUEUED = 3;

let seq = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let deadline = 0;
let remaining = 0;

function clearTimer() {
  if (timer) clearTimeout(timer);
  timer = null;
}

export const useToastStore = create<ToastState>((set, get) => {
  const arm = (toast: Toast) => {
    remaining = toast.actionLabel ? 6500 : 3000;
    deadline = Date.now() + remaining;
    timer = setTimeout(() => get().dismiss(), remaining);
  };
  return {
    toast: null,
    queue: [],
    show: (message, options) => {
      const toast: Toast = {
        id: ++seq,
        message,
        actionLabel: options?.actionLabel,
        onAction: options?.onAction,
        tone: options?.tone ?? 'normal',
      };
      const { toast: visible, queue } = get();
      if (visible?.tone === 'error' && toast.tone !== 'error') {
        set({ queue: [...queue, toast].slice(-MAX_QUEUED) });
      } else {
        clearTimer();
        arm(toast);
        // Replacing an error with a newer error keeps the toasts
        // waiting behind it; any other replacement makes queued
        // feedback stale, so it is dropped.
        const keepQueue = visible?.tone === 'error' && toast.tone === 'error';
        set({ toast, queue: keepQueue ? queue : [] });
      }
    },
    dismiss: () => {
      clearTimer();
      const [next, ...rest] = get().queue;
      if (next) {
        arm(next);
        set({ toast: next, queue: rest });
      } else {
        set({ toast: null, queue: [] });
      }
    },
    pause: () => {
      if (!timer) return;
      clearTimer();
      remaining = Math.max(0, deadline - Date.now());
    },
    resume: () => {
      if (timer || !get().toast) return;
      deadline = Date.now() + remaining;
      timer = setTimeout(() => get().dismiss(), remaining);
    },
  };
});

export function showToast(
  message: string,
  options?: { actionLabel?: string; onAction?: () => void; tone?: Toast['tone'] },
) {
  useToastStore.getState().show(message, options);
}
