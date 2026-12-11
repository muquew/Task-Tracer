import { PwaPrompt } from '../pwa/PwaPrompt';
import { ToastHost } from './Toast';
import { useUiStore } from '../store/ui';
import styles from './NotificationStack.module.css';

/**
 * Single stack for every transient/persistent prompt: toast, then
 * update, then install — fixed slots, vertical gap, never
 * overlapping each other. While a sheet/dialog is open the stack
 * docks at the top instead of the bottom, so a toast (undo after
 * picking tasks, an error while editing) never covers the sheet
 * footer actions. In the library on mobile it sits above the
 * docked capture bar; elsewhere above the bottom nav.
 */
export function NotificationStack() {
  const sheetOpen = useUiStore(
    (st) =>
      st.editor !== null ||
      st.paletteOpen ||
      st.chooseOpen ||
      st.focusTaskId !== null ||
      st.onboardingOpen ||
      st.captureSheetOpen ||
      st.projectSheetOpen,
  );
  const inLibrary = useUiStore((st) => st.route.kind === 'library');
  return (
    <div
      className={`${styles.stack} ${sheetOpen ? styles.stackTop : ''} ${
        !sheetOpen && inLibrary ? styles.stackAboveCapture : ''
      }`}
      data-notification-stack
    >
      <ToastHost />
      {!sheetOpen && <PwaPrompt />}
    </div>
  );
}
