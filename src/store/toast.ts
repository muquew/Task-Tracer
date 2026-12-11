import { create } from 'zustand';

/**
 * Single-toast system (legacy semantics): actionable toasts ~6.5s,
 * plain ~3s; hover/focus pauses and resumes the remaining time.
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
  show: (message: string, options?: { actionLabel?: string; onAction?: () => void; tone?: Toast['tone'] }) => void;
  dismiss: () => void;
  pause: () => void;
  resume: () => void;
}

let seq = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let deadline = 0;
let remaining = 0;

function clearTimer() {
  if (timer) clearTimeout(timer);
  timer = null;
}

export const useToastStore = create<ToastState>((set, get) => ({
  toast: null,
  show: (message, options) => {
    clearTimer();
    const toast: Toast = {
      id: ++seq,
      message,
      actionLabel: options?.actionLabel,
      onAction: options?.onAction,
      tone: options?.tone ?? 'normal',
    };
    remaining = toast.actionLabel ? 6500 : 3000;
    deadline = Date.now() + remaining;
    timer = setTimeout(() => get().dismiss(), remaining);
    set({ toast });
  },
  dismiss: () => {
    clearTimer();
    set({ toast: null });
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
}));

export function showToast(
  message: string,
  options?: { actionLabel?: string; onAction?: () => void; tone?: Toast['tone'] },
) {
  useToastStore.getState().show(message, options);
}
