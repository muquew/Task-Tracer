import { useMemo, useState } from 'react';
import { calendarEntriesByDay } from '../domain/planning';
import type { Task } from '../domain/types';
import { isOverdue, localDateKey, projectColor } from '../store/selectors';
import { useProjectColorStore } from '../store/project-colors';
import { useUiStore } from '../store/ui';
import { formatDayLabel, formatNumber, useLanguageStore, useStrings } from '../i18n/ui';
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon } from '../components/icons';
import styles from './CalendarView.module.css';
import { HelpLink } from '../components/HelpLink';

/** Month grid: due chips (solid dot) and planned chips (hollow
 * ring, dashed edge) per day — decision 11. Click a day to filter
 * the list to tasks due or planned that day. */
export function CalendarView({
  tasks,
  projectName,
}: {
  tasks: Task[];
  /** Library project filter, inherited by tasks created from a day. */
  projectName?: string | null;
}) {
  const s = useStrings();
  const language = useLanguageStore((st) => st.language);
  const setLibrary = useUiStore((st) => st.setLibrary);
  const openEditor = useUiStore((st) => st.openEditor);
  const projectColors = useProjectColorStore((st) => st.colors);
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });

  const todayKey = localDateKey(new Date());
  const byDay = useMemo(() => calendarEntriesByDay(tasks), [tasks]);

  const first = new Date(cursor.year, cursor.month, 1);
  const startOffset = (first.getDay() + 6) % 7; // Monday first
  const daysInMonth = new Date(cursor.year, cursor.month + 1, 0).getDate();
  const cells: { key: string; day: number; inMonth: boolean }[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(cursor.year, cursor.month, i - startOffset + 1);
    cells.push({
      key: localDateKey(d),
      day: d.getDate(),
      inMonth: d.getMonth() === cursor.month,
    });
    if (i >= startOffset + daysInMonth - 1 && i % 7 === 6) break;
  }

  const monthLabel = first.toLocaleDateString(language, { month: 'long', year: 'numeric' });
  // Monday-first weekday heads from Intl (2024-01-01 was a Monday).
  const weekdayHeads = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(language, { weekday: 'narrow' }).format(
      new Date(2024, 0, 1 + i),
    ),
  );

  const monthHasTasks = cells.some(
    (cell) => cell.inMonth && (byDay.get(cell.key)?.length ?? 0) > 0,
  );

  const move = (delta: number) =>
    setCursor((c) => {
      const d = new Date(c.year, c.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });

  return (
    <div className={styles.cal}>
      <div className={styles.calHead}>
        <span className={styles.calTitle}>
          <h2>{monthLabel}</h2>
          <HelpLink anchor="model" label={s.helpModel} />
        </span>
        <div className={styles.calNav}>
          <button type="button" aria-label={s.prevMonth} onClick={() => move(-1)}>
            <ChevronLeftIcon />
          </button>
          <button
            type="button"
            className={styles.todayBtn}
            onClick={() => {
              const d = new Date();
              setCursor({ year: d.getFullYear(), month: d.getMonth() });
            }}
          >
            {s.todayWord}
          </button>
          <button type="button" aria-label={s.nextMonth} onClick={() => move(1)}>
            <ChevronRightIcon />
          </button>
        </div>
      </div>
      {!monthHasTasks && <p className={styles.emptyLine}>{s.calendarEmptyMonth}</p>}
      <div className={styles.weekHeads} aria-hidden>
        {weekdayHeads.map((w, i) => (
          <span key={i}>{w}</span>
        ))}
      </div>
      <div className={styles.grid}>
        {cells.map((cell) => {
          const dayEntries = byDay.get(cell.key) ?? [];
          return (
            <div
              key={cell.key}
              className={`${styles.cell} ${cell.inMonth ? '' : styles.cellOut} ${
                cell.key === todayKey ? styles.cellToday : ''
              }`}
            >
              <div className={styles.cellHead}>
                <button
                  type="button"
                  className={`${styles.dayNum} ${cell.key === todayKey ? styles.dayToday : ''}`}
                  aria-label={formatDayLabel(language, cell.key)}
                  onClick={() => setLibrary({ dayFilter: cell.key, mode: 'list' })}
                >
                  {formatNumber(language, cell.day)}
                </button>
                <button
                  type="button"
                  className={styles.addBtn}
                  aria-label={`${s.newTaskOnDay}: ${formatDayLabel(language, cell.key)}`}
                  onClick={() =>
                    openEditor('new', {
                      focusDate: cell.key,
                      dueDate: cell.key,
                      ...(projectName ? { project: projectName } : {}),
                    })
                  }
                >
                  <PlusIcon />
                </button>
              </div>
              <div className={styles.chips}>
                {dayEntries.slice(0, 3).map(({ task: t, due, planned }) => (
                  <button
                    key={t.id}
                    type="button"
                    aria-label={`${t.name} · ${[due ? s.calendarDue : null, planned ? s.calendarPlanned : null]
                      .filter(Boolean)
                      .join(' · ')}`}
                    className={`${styles.chip} ${planned ? styles.chipPlanned : ''} ${
                      t.completed ? styles.chipDone : ''
                    } ${due && isOverdue(t, new Date()) ? styles.chipOver : ''}`}
                    onClick={() => openEditor(t.id)}
                  >
                    {due && (
                      <i
                        className={styles.pdot}
                        aria-hidden
                        style={{
                          background: t.project
                            ? projectColor(t.project, projectColors[t.project])
                            : 'var(--ink3)',
                        }}
                      />
                    )}
                    {planned && <i className={styles.planRing} aria-hidden />}
                    {due && t.dueLocalTime && <time>{t.dueLocalTime}</time>}
                    <span>{t.name}</span>
                  </button>
                ))}
                {dayEntries.length > 3 && (
                  <button
                    type="button"
                    className={styles.more}
                    onClick={() => setLibrary({ dayFilter: cell.key, mode: 'list' })}
                  >
                    +{formatNumber(language, dayEntries.length - 3)}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
