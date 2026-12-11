import { PwaPrompt } from '../pwa/PwaPrompt';
import { ToastHost } from './Toast';
import styles from './NotificationStack.module.css';

/**
 * Single bottom-right stack for every transient/persistent prompt:
 * toast (top, queued in the store), then update, then install —
 * fixed slots, vertical gap, never overlapping each other or the
 * capture bar. Mobile sits above the bottom nav + safe area.
 */
export function NotificationStack() {
  return (
    <div className={styles.stack} data-notification-stack>
      <ToastHost />
      <PwaPrompt />
    </div>
  );
}
