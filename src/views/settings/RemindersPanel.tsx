import styles from '../SettingsView.module.css';
import { Switch } from './controls';
import type { SettingsState } from './useSettingsState';

/** Settings "reminders" tab markup; state lives in useSettingsState. */
export function RemindersPanel({ ctx }: { ctx: SettingsState }) {
  const {
    s, notificationsEnabled, unavailable, toggleNotifications, reminderSound,
    store, reminderVibration, tasks,
  } = ctx;
  // One ring switch for sound + vibration (stored as the two
  // legacy flags; either flag on reads as ring on, toggling sets
  // both). Quiet by default — both start off.
  const ring = reminderSound || reminderVibration;
  return (
  <>
    <div className={styles.group}>
      <div className={styles.row}>
        <span>{s.notifications}</span>
        <Switch
          checked={notificationsEnabled}
          disabled={unavailable}
          label={notificationsEnabled ? s.disableNotifications : s.enableNotifications}
          onChange={(next) => void toggleNotifications(next)}
        />
      </div>
      <div className={styles.row}>
        <span>
          {s.ring}
          <small>{s.ringHint}</small>
        </span>
        <Switch
          checked={ring}
          label={s.ring}
          onChange={(next) => {
            store.getState().setReminderSound(next);
            store.getState().setReminderVibration(next);
          }}
        />
      </div>
    </div>
    {tasks.length === 0 && !unavailable && (
      <div className={styles.group}>
        <button
          type="button"
          className={styles.actionRow}
          onClick={() => void store.getState().addExampleTasks()}
        >
          {s.addExampleTasks}
        </button>
      </div>
    )}
  </>
  );
}
