import { useStrings } from '../i18n/ui';
import {
  applyUpdate,
  dismissInstall,
  dismissUpdate,
  promptInstall,
  usePwaStore,
} from './register';
import styles from './PwaPrompt.module.css';

/**
 * Persistent prompt cards for SW update and PWA install. Each takes
 * its own slot in NotificationStack; both may show at once, stacked
 * with a gap — never overlapping each other or toasts.
 */
export function PwaPrompt() {
  const s = useStrings();
  const updateReady = usePwaStore((state) => state.updateReady);
  const updateDismissed = usePwaStore((state) => state.updateDismissed);
  const blocked = usePwaStore((state) => state.updateBlockedByDraft);
  const canInstall = usePwaStore((state) => state.canInstall);
  const installDismissed = usePwaStore((state) => state.installDismissed);

  return (
    <>
      {updateReady && !updateDismissed && (
        <div className={styles.prompt} role="status" data-pwa-update-prompt>
          <span className={styles.message}>{blocked ? s.pwaUnsaved : s.pwaUpdateReady}</span>
          <span className={styles.actions}>
            <button type="button" className={styles.primary} onClick={() => applyUpdate()}>
              {s.pwaUpdateNow}
            </button>
            <button type="button" className={styles.ghost} onClick={dismissUpdate}>
              {s.pwaLater}
            </button>
          </span>
        </div>
      )}
      {canInstall && !installDismissed && (
        <div className={styles.prompt} role="status" data-pwa-install-prompt>
          {/* Inline mark: pwa/ must not import components (lint). */}
          <span className={styles.appIcon} aria-hidden>
            <svg viewBox="0 0 512 512">
              <rect width="512" height="512" rx="114" fill="#171B28" />
              <path
                d="M88 332 A162 162 0 0 1 412 332"
                fill="none"
                stroke="#EDE6D6"
                strokeWidth="44"
                strokeLinecap="round"
              />
              <circle cx="370.4" cy="223.6" r="46" fill="#E8A33D" />
            </svg>
          </span>
          <span className={styles.message}>{s.pwaInstall}</span>
          <span className={styles.actions}>
            <button
              type="button"
              className={styles.primary}
              onClick={() => void promptInstall()}
            >
              {s.pwaInstallAction}
            </button>
            <button type="button" className={styles.ghost} onClick={dismissInstall}>
              {s.pwaNotNow}
            </button>
          </span>
        </div>
      )}
    </>
  );
}
