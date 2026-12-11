import { useMemo, useState } from 'react';
import type { Task } from '../data/types';
import { isOverdue, localDateKey, projectColor } from '../store/selectors';
import { useUiStore } from '../store/ui';
import { useLanguageStore, useStrings } from '../i18n/ui';
import { ChevronLeftIcon, ChevronRightIcon } from '../components/icons';
import styles from './CalendarView.module.css';

/** Month grid: task chips per day, click a day to filter the list. */
export function CalendarView({ tasks }: { tasks: Task[] }) {
  const s = useStrings();
  const language = useLanguageStore((st) => st.language);
  const setLibrary = useUiStore((st) => st.setLibrary);
  const openEditor = useUiStore((st) => st.openEditor);
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });

  const todayKey = localDateKey(new Date());
  const byDay = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const t of tasks) {
      if (!t.dueLocalDate) continue;
      map.set(t.dueLocalDate, [...(map.get(t.dueLocalDate) ?? []), t]);
    }
    return map;
  }, [tasks]);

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
  const weekdayHeads = [1, 2, 3, 4, 5, 6, 0].map((d) => s.weekShort[d]);

  const move = (delta: number) =>
    setCursor((c) => {
      const d = new Date(c.year, c.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });

  return (
    <div className={styles.cal}>
      <div className={styles.calHead}>
        <h2>{monthLabel}</h2>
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
      <div className={styles.weekHeads} aria-hidden>
        {weekdayHeads.map((w, i) => (
          <span key={i}>{w}</span>
        ))}
      </div>
      <div className={styles.grid}>
        {cells.map((cell) => {
          const dayTasks = byDay.get(cell.key) ?? [];
          return (
            <div
              key={cell.key}
              className={`${styles.cell} ${cell.inMonth ? '' : styles.cellOut} ${
                cell.key === todayKey ? styles.cellToday : ''
              }`}
            >
              <button
                type="button"
                className={`${styles.dayNum} ${cell.key === todayKey ? styles.dayToday : ''}`}
                aria-label={cell.key}
                onClick={() => setLibrary({ dayFilter: cell.key, mode: 'list' })}
              >
                {cell.day}
              </button>
              <div className={styles.chips}>
                {dayTasks.slice(0, 3).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`${styles.chip} ${t.completed ? styles.chipDone : ''} ${
                      isOverdue(t, new Date()) ? styles.chipOver : ''
                    }`}
                    onClick={() => openEditor(t.id)}
                  >
                    <i
                      className={styles.pdot}
                      style={{
                        background: t.project ? projectColor(t.project) : 'var(--ink3)',
                      }}
                    />
                    {t.dueLocalTime && <time>{t.dueLocalTime}</time>}
                    <span>{t.name}</span>
                  </button>
                ))}
                {dayTasks.length > 3 && (
                  <button
                    type="button"
                    className={styles.more}
                    onClick={() => setLibrary({ dayFilter: cell.key, mode: 'list' })}
                  >
                    +{dayTasks.length - 3}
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
