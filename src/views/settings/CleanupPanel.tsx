import { formatTasksCount } from '../../i18n/ui';
import styles from '../SettingsView.module.css';
import type { SettingsState } from './useSettingsState';

/** Settings "cleanup" tab markup; state lives in useSettingsState. */
export function CleanupPanel({ ctx }: { ctx: SettingsState }) {
  const {
    s, completedCount, language, unavailable, store, setConfirm, setClearWord,
  } = ctx;
  return (
  <div className={styles.group}>
    <div className={styles.row}>
      <span id="cleanup-status">
        {completedCount > 0
          ? formatTasksCount(language, completedCount)
          : s.nothingToClean}
      </span>
    </div>
    <button
      type="button"
      className={styles.actionRow}
      disabled={unavailable || completedCount === 0}
      aria-disabled={unavailable || completedCount === 0}
      aria-describedby="cleanup-status"
      onClick={() => void store.getState().archiveCompleted()}
    >
      {s.archiveCompleted}
    </button>
    <button
      type="button"
      className={`${styles.actionRow} ${styles.dangerText}`}
      disabled={unavailable || completedCount === 0}
      aria-disabled={unavailable || completedCount === 0}
      aria-describedby="cleanup-status"
      onClick={() => setConfirm({ kind: 'clear-completed' })}
    >
      {s.clearCompleted}
    </button>
    <button
      type="button"
      className={`${styles.actionRow} ${styles.dangerText}`}
      disabled={unavailable}
      onClick={() => {
        setClearWord('');
        setConfirm({ kind: 'clear-all' });
      }}
    >
      {s.clearAllData}
    </button>
  </div>
  );
}
