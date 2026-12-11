import { useLanguageStore } from '../i18n/ui';
import {
  applyUpdate,
  dismissInstall,
  dismissUpdate,
  promptInstall,
  usePwaStore,
} from './register';
import styles from './PwaPrompt.module.css';

const STRINGS = {
  'zh-CN': {
    updateReady: '新版本可用',
    updateNow: '更新',
    later: '稍后',
    unsaved: '有未保存内容，先保存或清空再更新',
    install: '安装 Task Tracer',
    installAction: '安装',
    notNow: '不用',
  },
  en: {
    updateReady: 'A new version is available',
    updateNow: 'Update',
    later: 'Later',
    unsaved: 'Unsaved changes — save or clear them first',
    install: 'Install Task Tracer',
    installAction: 'Install',
    notNow: 'Not now',
  },
} as const;

/**
 * Bottom prompt card for SW updates and PWA install. Update takes
 * precedence; install shows only when no update is pending.
 */
export function PwaPrompt() {
  const language = useLanguageStore((state) => state.language);
  const s = STRINGS[language];
  const updateReady = usePwaStore((state) => state.updateReady);
  const updateDismissed = usePwaStore((state) => state.updateDismissed);
  const blocked = usePwaStore((state) => state.updateBlockedByDraft);
  const canInstall = usePwaStore((state) => state.canInstall);
  const installDismissed = usePwaStore((state) => state.installDismissed);

  if (updateReady && !updateDismissed) {
    return (
      <div className={styles.prompt} role="status" data-pwa-update-prompt>
        <span className={styles.message}>{blocked ? s.unsaved : s.updateReady}</span>
        <span className={styles.actions}>
          <button type="button" className={styles.primary} onClick={() => applyUpdate()}>
            {s.updateNow}
          </button>
          <button type="button" className={styles.ghost} onClick={dismissUpdate}>
            {s.later}
          </button>
        </span>
      </div>
    );
  }

  if (canInstall && !installDismissed) {
    return (
      <div className={styles.prompt} role="status" data-pwa-install-prompt>
        <span className={styles.message}>{s.install}</span>
        <span className={styles.actions}>
          <button
            type="button"
            className={styles.primary}
            onClick={() => void promptInstall()}
          >
            {s.installAction}
          </button>
          <button type="button" className={styles.ghost} onClick={dismissInstall}>
            {s.notNow}
          </button>
        </span>
      </div>
    );
  }

  return null;
}
