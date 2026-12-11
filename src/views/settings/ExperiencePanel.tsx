import { formatNumber } from '../../i18n/ui';
import styles from '../SettingsView.module.css';
import { Switch } from './controls';
import type { SettingsState } from './useSettingsState';

/** Settings "experience" tab markup; state lives in useSettingsState. */
export function ExperiencePanel({ ctx }: { ctx: SettingsState }) {
  const {
    s, notificationsEnabled, unavailable, toggleNotifications, reminderSound,
    store, reminderVibration, language, savedViews, renamingView,
    setRenamingView, setConfirm, tasks,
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

    <h2 className={styles.sectionTitle}>
      {s.manageSavedViews}
      <span>
        {formatNumber(language, savedViews.length)}/{formatNumber(language, 12)} {s.viewCount}
      </span>
    </h2>
    <div className={styles.group}>
      {savedViews.length === 0 && (
        <div className={styles.row}>
          <span className={styles.muted}>{s.savedViews} · 0</span>
        </div>
      )}
      {savedViews.map((view, index) => (
        <div key={view.id} className={styles.viewRow}>
          {renamingView?.id === view.id ? (
            <form
              className={styles.renameForm}
              onSubmit={(e) => {
                e.preventDefault();
                void store.getState().renameView(view.id, renamingView.name);
                setRenamingView(null);
              }}
            >
              <input
                value={renamingView.name}
                maxLength={48}
                aria-label={s.renameView}
                // eslint-disable-next-line jsx-a11y/no-autofocus -- deliberate: focus follows the user action that opened this
                autoFocus
                onChange={(e) =>
                  setRenamingView({ id: view.id, name: e.target.value })
                }
              />
              <button type="submit" className={styles.textBtn}>
                {s.save}
              </button>
              <button
                type="button"
                className={styles.textBtn}
                onClick={() => setRenamingView(null)}
              >
                {s.cancel}
              </button>
            </form>
          ) : (
            <>
              <span className={styles.viewName}>
                {view.name}
                {view.searchQuery && <small>{view.searchQuery}</small>}
              </span>
              <span className={styles.rowTools}>
                <button
                  type="button"
                  aria-label={`${s.moveUp}: ${view.name}`}
                  disabled={index === 0 || unavailable}
                  onClick={() => void store.getState().reorderView(view.id, -1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  aria-label={`${s.moveDown}: ${view.name}`}
                  disabled={index === savedViews.length - 1 || unavailable}
                  onClick={() => void store.getState().reorderView(view.id, 1)}
                >
                  ↓
                </button>
                <button
                  type="button"
                  className={styles.textBtn}
                  disabled={unavailable}
                  onClick={() => setRenamingView({ id: view.id, name: view.name })}
                >
                  {s.renameView}
                </button>
                <button
                  type="button"
                  className={`${styles.textBtn} ${styles.dangerText}`}
                  disabled={unavailable}
                  onClick={() => setConfirm({ kind: 'delete-view', view })}
                >
                  {s.delete}
                </button>
              </span>
            </>
          )}
        </div>
      ))}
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
