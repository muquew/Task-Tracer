import styles from '../SettingsView.module.css';
import { Switch } from './controls';
import type { SettingsState } from './useSettingsState';

/** Settings "reminders" tab markup; state lives in useSettingsState. */
export function RemindersPanel({ ctx }: { ctx: SettingsState }) {
  const {
    s, notificationsEnabled, unavailable, toggleNotifications, reminderSound,
    store, reminderVibration, tasks,
  } = ctx;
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
          {s.sound}
          <small>{s.soundHint}</small>
        </span>
        <Switch
          checked={reminderSound}
          label={s.sound}
          onChange={(next) => store.getState().setReminderSound(next)}
        />
      </div>
      <div className={styles.row}>
        <span>
          {s.vibration}
          <small>{s.vibrationHint}</small>
        </span>
        <Switch
          checked={reminderVibration}
          label={s.vibration}
          onChange={(next) => store.getState().setReminderVibration(next)}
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
