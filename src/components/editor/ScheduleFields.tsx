import type { Dispatch, SetStateAction } from 'react';
import type { Draft } from '../editor-draft';
import type { UiStrings } from '../../i18n/ui';
import { DateField, SelectField, TimeField } from '../Pickers';
import styles from '../Editor.module.css';

/**
 * Schedule fields, split for progressive disclosure: 'primary'
 * (planned day + due) is always visible; 'more' (reminder, ring,
 * repeat) sits behind the editor's 更多 disclosure.
 *
 * Repeat shows four choices — daily / weekly (pick days) /
 * monthly (last-day option) / custom. The stored types keep all
 * seven values: legacy 'weekly' displays as weekly with its due
 * weekday picked and only becomes 'weekly-days' if days change;
 * 'monthly-last' is the monthly last-day toggle. Pausing lives
 * in the task row menu, not here.
 *
 * Reminder knobs: offset + one ring switch (sound & vibration).
 * The stored repeat interval is preserved untouched — its cap
 * logic (10 / 24h) still applies, there is just no UI for it.
 */
export function ScheduleFields({
  s, draft, set, weekdayError, setWeekdayError, section,
}: {
  s: UiStrings;
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  weekdayError: boolean;
  setWeekdayError: Dispatch<SetStateAction<boolean>>;
  section: 'primary' | 'more';
}) {
  if (section === 'primary') {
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
                onChange={(dueTime) =>
                  set({
                    dueTime,
                    dueTimeExplicit: true,
                    // First explicit time earns the 15-minute default
                    // reminder; a reminder the user already picked
                    // (including off) is never overridden.
                    ...(draft.reminderExplicit ? {} : { reminderOffset: 15 }),
                  })
                }
              />
            </div>
          </div>
        )}
      </>
    );
  }

  if (!draft.hasDue) return null;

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

  type RepeatUi = 'none' | 'daily' | 'weekly' | 'monthly' | 'custom';
  const repeatUi: RepeatUi =
    draft.repeatType === 'weekly' || draft.repeatType === 'weekly-days'
      ? 'weekly'
      : draft.repeatType === 'monthly' || draft.repeatType === 'monthly-last'
        ? 'monthly'
        : draft.repeatType;
  const dueWeekday = (() => {
    const d = new Date(`${draft.dueDate}T00:00:00`);
    return Number.isNaN(d.getTime()) ? 1 : d.getDay();
  })();
  // Legacy 'weekly' has no stored day list: its day is the due weekday.
  const effectiveWeekdays =
    draft.repeatType === 'weekly-days' ? draft.repeatWeekdays : [dueWeekday];
  const ring = draft.reminderSound || draft.reminderVibration;

  const chooseRepeat = (next: RepeatUi) => {
    if (next === 'weekly') {
      set({
        repeatType: 'weekly-days',
        repeatWeekdays:
          draft.repeatType === 'weekly-days' && draft.repeatWeekdays.length > 0
            ? draft.repeatWeekdays
            : [dueWeekday],
      });
    } else if (next === 'monthly') {
      set({ repeatType: draft.repeatType === 'monthly-last' ? 'monthly-last' : 'monthly' });
    } else {
      set({ repeatType: next });
    }
  };

  return (
    <>
      <div className={styles.grid}>
        <div className={styles.field}>
          <span>{s.reminder}</span>
          <SelectField
            label={s.reminder}
            value={draft.reminderOffset}
            options={reminderOptions.map((v) => ({ value: v, label: reminderLabel(v) }))}
            onChange={(reminderOffset) => set({ reminderOffset, reminderExplicit: true })}
          />
        </div>
        <div className={styles.field}>
          <span>{s.repeat}</span>
          <SelectField
            label={s.repeat}
            value={repeatUi}
            options={[
              { value: 'none' as const, label: s.repeatNone },
              { value: 'daily' as const, label: s.repeatDaily },
              { value: 'weekly' as const, label: s.repeatWeekly },
              { value: 'monthly' as const, label: s.repeatMonthly },
              { value: 'custom' as const, label: s.repeatCustom },
            ]}
            onChange={chooseRepeat}
          />
        </div>
      </div>
      <div className={styles.toggleRow}>
        <span>{s.taskRing}</span>
        <button
          type="button"
          role="switch"
          aria-checked={ring}
          aria-label={s.taskRing}
          disabled={draft.reminderOffset === -1}
          className={`${styles.switch} ${ring ? styles.switchOn : ''}`}
          onClick={() => set({ reminderSound: !ring, reminderVibration: !ring })}
        >
          <i />
        </button>
      </div>
      {repeatUi === 'weekly' && (
        <div className={styles.weekdays} role="group" aria-label={s.repeatWeekly}>
          {[1, 2, 3, 4, 5, 6, 0].map((day) => {
            const on = effectiveWeekdays.includes(day);
            return (
              <button
                key={day}
                type="button"
                aria-pressed={on}
                className={`${styles.weekday} ${on ? styles.weekdayOn : ''}`}
                onClick={() => {
                  setWeekdayError(false);
                  set({
                    repeatType: 'weekly-days',
                    repeatWeekdays: on
                      ? effectiveWeekdays.filter((d) => d !== day)
                      : [...effectiveWeekdays, day],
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
      {repeatUi === 'monthly' && (
        <div className={styles.toggleRow}>
          <span>{s.repeatMonthlyLast}</span>
          <button
            type="button"
            role="switch"
            aria-checked={draft.repeatType === 'monthly-last'}
            aria-label={s.repeatMonthlyLast}
            className={`${styles.switch} ${
              draft.repeatType === 'monthly-last' ? styles.switchOn : ''
            }`}
            onClick={() =>
              set({
                repeatType: draft.repeatType === 'monthly-last' ? 'monthly' : 'monthly-last',
              })
            }
          >
            <i />
          </button>
        </div>
      )}
      {repeatUi === 'custom' && (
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
    </>
  );
}
