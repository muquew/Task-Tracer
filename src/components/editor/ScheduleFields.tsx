import type { Dispatch, SetStateAction } from 'react';
import type { RepeatType } from '../../domain/types';
import type { Draft } from '../editor-draft';
import type { UiStrings } from '../../i18n/ui';
import { DateField, SelectField, TimeField } from '../Pickers';
import styles from '../Editor.module.css';

/** Due date/time, reminder, repeat, and focus-date fields. */
export function ScheduleFields({
  s, draft, set, weekdayError, setWeekdayError,
}: {
  s: UiStrings;
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  weekdayError: boolean;
  setWeekdayError: Dispatch<SetStateAction<boolean>>;
}) {
  const reminderOptions = [-1, 0, 15, 30, 60, 1440];
  if (!reminderOptions.includes(draft.reminderOffset)) reminderOptions.push(draft.reminderOffset);
  const reminderLabel = (v: number) => {
    if (v === -1) return s.reminderOff;
    if (v === 0) return s.reminderAtDue;
    if (v < 0) return `${s.reminderAfter} ${Math.abs(v)} ${s.minutes}`;
    if (v < 60) return `${s.reminderBefore} ${v} ${s.minutes}`;
    if (v < 1440) return `${s.reminderBefore} ${v / 60} ${s.hours}`;
    return `${s.reminderBefore} ${v / 1440} ${s.days}`;
  };
  const reminderRepeatOptions = [-1, 5, 10, 15, 30, 60];
  if (!reminderRepeatOptions.includes(draft.reminderRepeat)) {
    reminderRepeatOptions.push(draft.reminderRepeat);
  }
  const reminderRepeatLabel = (v: number) =>
    v <= 0 ? s.repeatNone : `${s.reminderEvery} ${v} ${s.minutes}`;

  const repeatOptions: { value: RepeatType; label: string }[] = [
    { value: 'none', label: s.repeatNone },
    { value: 'daily', label: s.repeatDaily },
    { value: 'weekly', label: s.repeatWeekly },
    { value: 'weekly-days', label: s.repeatWeeklyDays },
    { value: 'monthly', label: s.repeatMonthly },
    { value: 'monthly-last', label: s.repeatMonthlyLast },
    { value: 'custom', label: s.repeatCustom },
  ];

  return (
    <>
    {/* Planned-for day first: the desk decision precedes due metadata. */}
    <div className={`${styles.field} ${styles.focusField}`}>
      <span>{s.focusDate}</span>
      <DateField
        label={s.focusDate}
        value={draft.focusDate}
        clearable
        onChange={(focusDate) => set({ focusDate })}
      />
    </div>
    <div className={styles.toggleRow}>
      <span>{s.dueDate}</span>
      <button
        type="button"
        role="switch"
        aria-checked={draft.hasDue}
        aria-label={s.dueDate}
        className={`${styles.switch} ${draft.hasDue ? styles.switchOn : ''}`}
        onClick={() => set({ hasDue: !draft.hasDue })}
      >
        <i />
      </button>
    </div>
    {draft.hasDue && (
      <>
        <div className={styles.grid}>
          <div className={styles.field}>
            {/* Toggle row above already labels the due date; keep
                the spacer for grid alignment only. */}
            <span className={styles.fieldLabelHidden} aria-hidden>
              {s.dueDate}
            </span>
            <DateField
              label={s.dueDate}
              value={draft.dueDate}
              onChange={(dueDate) => set({ dueDate })}
            />
          </div>
          <div className={styles.field}>
            <span>{s.dueTime}</span>
            <TimeField
              label={s.dueTime}
              value={draft.dueTime}
              onChange={(dueTime) => set({ dueTime })}
            />
          </div>
          <div className={styles.field}>
            <span>{s.reminder}</span>
            <SelectField
              label={s.reminder}
              value={draft.reminderOffset}
              options={reminderOptions.map((v) => ({ value: v, label: reminderLabel(v) }))}
              onChange={(reminderOffset) => set({ reminderOffset })}
            />
          </div>
          <div className={styles.field}>
            <span>{s.reminderRepeatLabel}</span>
            <SelectField
              label={s.reminderRepeatLabel}
              value={draft.reminderRepeat}
              disabled={draft.reminderOffset === -1}
              options={reminderRepeatOptions.map((v) => ({
                value: v,
                label: reminderRepeatLabel(v),
              }))}
              onChange={(reminderRepeat) => set({ reminderRepeat })}
            />
          </div>
          <div className={styles.field}>
            <span>{s.repeat}</span>
            <SelectField
              label={s.repeat}
              value={draft.repeatType}
              options={repeatOptions}
              onChange={(repeatType) => set({ repeatType })}
            />
          </div>
        </div>
        {/* Per-task sound/vibration opt-in (decision 5): quiet by
            default; the Settings toggles cover all tasks instead. */}
        <div className={styles.toggleRow}>
          <span>{s.taskSound}</span>
          <button
            type="button"
            role="switch"
            aria-checked={draft.reminderSound}
            aria-label={s.taskSound}
            disabled={draft.reminderOffset === -1}
            className={`${styles.switch} ${draft.reminderSound ? styles.switchOn : ''}`}
            onClick={() => set({ reminderSound: !draft.reminderSound })}
          >
            <i />
          </button>
        </div>
        <div className={styles.toggleRow}>
          <span>{s.taskVibration}</span>
          <button
            type="button"
            role="switch"
            aria-checked={draft.reminderVibration}
            aria-label={s.taskVibration}
            disabled={draft.reminderOffset === -1}
            className={`${styles.switch} ${draft.reminderVibration ? styles.switchOn : ''}`}
            onClick={() => set({ reminderVibration: !draft.reminderVibration })}
          >
            <i />
          </button>
        </div>
        <p className={styles.alertHint}>{s.taskAlertHint}</p>
        {draft.repeatType === 'weekly-days' && (
          <div className={styles.weekdays} role="group" aria-label={s.repeatWeeklyDays}>
            {[1, 2, 3, 4, 5, 6, 0].map((day) => {
              const on = draft.repeatWeekdays.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={on}
                  className={`${styles.weekday} ${on ? styles.weekdayOn : ''}`}
                  onClick={() => {
                    setWeekdayError(false);
                    set({
                      repeatWeekdays: on
                        ? draft.repeatWeekdays.filter((d) => d !== day)
                        : [...draft.repeatWeekdays, day],
                    });
                  }}
                >
                  {s.weekShort[day]}
                </button>
              );
            })}
            {weekdayError && <span className={styles.error}>{s.weekdaysRequired}</span>}
          </div>
        )}
        {draft.repeatType === 'custom' && (
          <div className={`${styles.field} ${styles.intervalField}`}>
            <span>{s.repeatCustom}</span>
            <span className={styles.stepper}>
              <button
                type="button"
                aria-label={`${s.decrease} ${s.repeatCustom}`}
                disabled={draft.repeatInterval <= 1}
                onClick={() =>
                  set({ repeatInterval: Math.max(1, draft.repeatInterval - 1) })
                }
              >
                −
              </button>
              <input
                inputMode="numeric"
                aria-label={s.repeatCustom}
                value={draft.repeatInterval}
                onChange={(e) =>
                  set({
                    repeatInterval: Math.min(
                      365,
                      Math.max(1, Number(e.target.value.replace(/[^0-9]/g, '')) || 1),
                    ),
                  })
                }
              />
              <button
                type="button"
                aria-label={`${s.increase} ${s.repeatCustom}`}
                disabled={draft.repeatInterval >= 365}
                onClick={() =>
                  set({ repeatInterval: Math.min(365, draft.repeatInterval + 1) })
                }
              >
                +
              </button>
            </span>
          </div>
        )}
        {draft.repeatType !== 'none' && (
          <div className={styles.toggleRow}>
            <span>{draft.repeatPaused ? s.repeatPaused : s.pauseRepeat}</span>
            <button
              type="button"
              role="switch"
              aria-checked={draft.repeatPaused}
              aria-label={s.pauseRepeat}
              className={`${styles.switch} ${draft.repeatPaused ? styles.switchOn : ''}`}
              onClick={() => set({ repeatPaused: !draft.repeatPaused })}
            >
              <i />
            </button>
          </div>
        )}
      </>
    )}

    </>
  );
}
