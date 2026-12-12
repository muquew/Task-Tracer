import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useLanguageStore, useStrings } from '../i18n/ui';
import { localDateKey } from '../store/selectors';
import { CalendarIcon, CheckIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, ClockIcon } from './icons';
import styles from './Pickers.module.css';

/**
 * Apple-style custom pickers replacing native date/time/select
 * controls, whose rendering ignores the app language (a zh UI showed
 * 12/11/2026 and 10:00 AM) and the warm-paper/glass design system.
 * All three are keyboard-operable: arrows move, Enter picks, Esc
 * closes and returns focus to the trigger.
 */

type PickerVariant = 'field' | 'value' | 'pill';

/**
 * Open-panel count, consulted by surrounding Radix dialogs: their
 * Escape listener is document-capture, so it fires before any
 * handler inside the panel; the dialog must yield while a picker
 * is open and let the panel's own Esc handler close just itself.
 */
let openPanels = 0;
export function isPickerOpen(): boolean {
  return openPanels > 0;
}

function usePopover() {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    openPanels += 1;
    const onPointer = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer, true);
    return () => {
      openPanels -= 1;
      document.removeEventListener('pointerdown', onPointer, true);
    };
  }, [open ]);
  const close = (refocus = true) => {
    setOpen(false);
    if (!refocus) return;
    requestAnimationFrame(() => {
      // A delayed frame (slow WebKit paint) must not steal focus
      // back if the user has already moved on — e.g. picked a sort
      // order, then immediately focused a row grip to reorder.
      // Only restore when focus is still inside this picker or was
      // dropped to <body> by the panel unmounting.
      const active = document.activeElement;
      if (
        active &&
        active !== document.body &&
        !wrapRef.current?.contains(active)
      ) {
        return;
      }
      triggerRef.current?.focus();
    });
  };
  return { open, setOpen, wrapRef, triggerRef, close };
}

function Shell({
  label,
  valueText,
  display,
  icon,
  disabled,
  panelLabel,
  children,
  pop,
  variant = 'field',
}: {
  label: string;
  /** Visible value text; part of the accessible name (WCAG label-in-name). */
  valueText: string;
  display: ReactNode;
  icon: ReactNode;
  disabled?: boolean | undefined;
  panelLabel: string;
  children: ReactNode;
  pop: ReturnType<typeof usePopover>;
  variant?: PickerVariant | undefined;
}) {
  const panelId = useId();
  return (
    <span
      className={styles.wrap}
      ref={pop.wrapRef}
      onKeyDownCapture={(e) => {
        // Capture phase: Esc must close only this panel, never the
        // surrounding Radix dialog (its listener sits on document).
        if (e.key === 'Escape' && pop.open) {
          e.preventDefault();
          e.stopPropagation();
          pop.close();
        }
      }}
    >
      <button
        type="button"
        ref={pop.triggerRef}
        className={`${styles.trigger} ${variant === 'value' ? styles.triggerValue : ''} ${variant === 'pill' ? styles.triggerPill : ''}`}
        aria-label={valueText ? `${label} ${valueText}` : label}
        aria-haspopup="dialog"
        aria-expanded={pop.open}
        aria-controls={panelId}
        disabled={disabled}
        onClick={() => pop.setOpen(!pop.open)}
        onKeyDown={(e) => {
          if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !pop.open) {
            e.preventDefault();
            pop.setOpen(true);
          }
        }}
      >
        <span className={styles.triggerIcon}>{icon}</span>
        <span className={styles.triggerText}>{display}</span>
        <ChevronDownIcon className={styles.chevron} />
      </button>
      {pop.open && (
        <span
          id={panelId}
          role="dialog"
          aria-label={panelLabel}
          className={`${styles.panel} ${variant !== 'field' ? styles.panelRight : ''}`}
        >
          {children}
        </span>
      )}
    </span>
  );
}

/* ---------------- Select ---------------- */

interface SelectOption<T extends string | number> {
  value: T;
  label: string;
}

export function SelectField<T extends string | number>({
  label,
  value,
  options,
  disabled,
  onChange,
  variant,
}: {
  label: string;
  value: T;
  options: SelectOption<T>[];
  disabled?: boolean | undefined;
  onChange: (next: T) => void;
  variant?: PickerVariant | undefined;
}) {
  const pop = usePopover();
  const current = options.find((o) => o.value === value);
  const listRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!pop.open) return;
    const selected = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    (selected ?? listRef.current?.querySelector<HTMLElement>('[role="option"]'))?.focus();
  }, [pop.open ]);

  const move = (from: number, delta: number) => {
    const items = listRef.current?.querySelectorAll<HTMLElement>('[role="option"]');
    if (!items?.length) return;
    const next = (from + delta + items.length) % items.length;
    items[next]?.focus();
  };

  return (
    <Shell
      label={label}
      valueText={current?.label ?? ''}
      panelLabel={label}
      disabled={disabled}
      pop={pop}
      icon={null}
      display={current?.label ?? ''}
      variant={variant}
    >
      <span className={styles.optionList} role="listbox" aria-label={label} ref={listRef}>
        {options.map((option, index) => {
          const selected = option.value === value;
          return (
            <button
              key={String(option.value)}
              type="button"
              role="option"
              aria-selected={selected}
              className={`${styles.option} ${selected ? styles.optionOn : ''}`}
              onClick={() => {
                onChange(option.value);
                pop.close();
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); move(index, 1); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); move(index, -1); }
                else if (e.key === 'Home') { e.preventDefault(); move(index, -index); }
                else if (e.key === 'End') { e.preventDefault(); move(index, options.length - 1 - index); }
                else if (e.key === 'Tab') pop.close(false);
              }}
            >
              <span className={styles.optionCheck}>{selected && <CheckIcon />}</span>
              {option.label}
            </button>
          );
        })}
      </span>
    </Shell>
  );
}

/* ---------------- Date ---------------- */

function parseDateKey(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return localDateKey(d) === value ? d : null;
}

export function DateField({
  label,
  value,
  clearable,
  disabled,
  onChange,
}: {
  label: string;
  /** YYYY-MM-DD or '' when unset. */
  value: string;
  clearable?: boolean;
  disabled?: boolean | undefined;
  onChange: (next: string) => void;
}) {
  const s = useStrings();
  const language = useLanguageStore((st) => st.language);
  const pop = usePopover();
  const selected = parseDateKey(value);
  const todayKey = localDateKey(new Date());
  const [cursor, setCursor] = useState(() => {
    const base = selected ?? new Date();
    return { year: base.getFullYear(), month: base.getMonth() };
  });
  const gridRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!pop.open) return;
    const base = parseDateKey(value) ?? new Date();
    setCursor({ year: base.getFullYear(), month: base.getMonth() });
    requestAnimationFrame(() => {
      const target =
        gridRef.current?.querySelector<HTMLElement>('[data-selected="true"]') ??
        gridRef.current?.querySelector<HTMLElement>('[data-today="true"]');
      target?.focus();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pop.open ]);

  const displayText = (() => {
    if (!selected) return s.noDate;
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const relative =
      value === todayKey ? s.todayWord : value === localDateKey(tomorrow) ? s.tomorrowWord : null;
    const formatted = selected.toLocaleDateString(language, {
      ...(selected.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' as const } : {}),
      month: 'long',
      day: 'numeric',
      weekday: 'short',
    });
    return relative ? `${relative} · ${formatted}` : formatted;
  })();
  const display = selected ? displayText : <span className={styles.placeholder}>{displayText}</span>;

  const first = new Date(cursor.year, cursor.month, 1);
  const startOffset = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(cursor.year, cursor.month + 1, 0).getDate();
  const cells: { key: string; day: number; inMonth: boolean }[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(cursor.year, cursor.month, i - startOffset + 1);
    cells.push({ key: localDateKey(d), day: d.getDate(), inMonth: d.getMonth() === cursor.month });
    if (i >= startOffset + daysInMonth - 1 && i % 7 === 6) break;
  }
  const moveMonth = (delta: number) =>
    setCursor((c) => {
      const d = new Date(c.year, c.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });

  const onGridKey = (e: React.KeyboardEvent) => {
    const deltas: Record<string, number> = {
      ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7,
    };
    const delta = deltas[e.key];
    if (delta === undefined) return;
    e.preventDefault();
    const active = document.activeElement as HTMLElement | null;
    const from = active?.dataset.date ? parseDateKey(active.dataset.date) : null;
    if (!from) return;
    const next = new Date(from);
    next.setDate(next.getDate() + delta);
    const key = localDateKey(next);
    if (next.getMonth() !== cursor.month || next.getFullYear() !== cursor.year) {
      setCursor({ year: next.getFullYear(), month: next.getMonth() });
    }
    requestAnimationFrame(() => {
      gridRef.current?.querySelector<HTMLElement>(`[data-date="${key}"]`)?.focus();
    });
  };

  return (
    <Shell label={label} valueText={displayText} panelLabel={label} disabled={disabled} pop={pop} icon={<CalendarIcon />} display={display}>
      <span className={styles.calHead}>
        <b>{first.toLocaleDateString(language, { month: 'long', year: 'numeric' })}</b>
        <span className={styles.calNav}>
          <button type="button" aria-label={s.prevMonth} onClick={() => moveMonth(-1)}>
            <ChevronLeftIcon />
          </button>
          <button type="button" aria-label={s.nextMonth} onClick={() => moveMonth(1)}>
            <ChevronRightIcon />
          </button>
        </span>
      </span>
      <span className={styles.weekHeads} aria-hidden>
        {[1, 2, 3, 4, 5, 6, 0].map((d) => (
          <span key={d}>{s.weekShort[d]}</span>
        ))}
      </span>
      {/* Roving-tabindex grid: day buttons are the interactive
          elements; this handler only delegates arrow keys. */}
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- key delegation for the button grid, see above */}
      <span className={styles.dayGrid} ref={gridRef} onKeyDown={onGridKey}>
        {cells.map((cell) => {
          const isSelected = cell.key === value;
          const isToday = cell.key === todayKey;
          return (
            <button
              key={cell.key}
              type="button"
              data-date={cell.key}
              data-selected={isSelected || undefined}
              data-today={isToday || undefined}
              aria-label={cell.key}
              aria-pressed={isSelected}
              tabIndex={isSelected || (!selected && isToday) ? 0 : -1}
              className={[
                styles.day,
                cell.inMonth ? '' : styles.dayOut,
                isToday ? styles.dayToday : '',
                isSelected ? styles.dayOn : '',
              ].join(' ')}
              onClick={() => {
                onChange(cell.key);
                pop.close();
              }}
            >
              {cell.day}
            </button>
          );
        })}
      </span>
      <span className={styles.panelFoot}>
        <button
          type="button"
          className={styles.footBtn}
          onClick={() => {
            onChange(todayKey);
            pop.close();
          }}
        >
          {s.todayWord}
        </button>
        {clearable && value && (
          <button
            type="button"
            className={styles.footBtn}
            onClick={() => {
              onChange('');
              pop.close();
            }}
          >
            {s.clearDate}
          </button>
        )}
      </span>
    </Shell>
  );
}

/* ---------------- Time ---------------- */

const QUICK_TIMES = ['09:00', '12:00', '18:00', '23:59'];

export function TimeField({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  /** HH:MM 24h. */
  value: string;
  disabled?: boolean | undefined;
  onChange: (next: string) => void;
}) {
  const s = useStrings();
  const pop = usePopover();
  const [hourRaw, minuteRaw] = value.split(':');
  const hour = Math.min(23, Math.max(0, Number(hourRaw) || 0));
  const minute = Math.min(59, Math.max(0, Number(minuteRaw) || 0));
  const pad = (n: number) => String(n).padStart(2, '0');
  const period = hour < 12 ? s.morning : hour < 18 ? s.afternoon : s.evening;
  const minuteOptions = [...new Set([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, minute])].sort(
    (a, b) => a - b,
  );
  const colsRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!pop.open) return;
    requestAnimationFrame(() => {
      colsRef.current
        ?.querySelector<HTMLElement>('[data-col="hour"][aria-selected="true"]')
        ?.focus();
      // Center selected values within their column only;
      // scrollIntoView would also scroll the editor sheet.
      colsRef.current
        ?.querySelectorAll<HTMLElement>('[aria-selected="true"]')
        .forEach((el) => {
          const col = el.parentElement;
          if (col) col.scrollTop = el.offsetTop - col.clientHeight / 2 + el.clientHeight / 2;
        });
    });
  }, [pop.open ]);

  const column = (
    col: 'hour' | 'minute',
    values: number[],
    current: number,
    pick: (n: number) => void,
  ) => (
    <span className={styles.timeCol} role="listbox" aria-label={col === 'hour' ? s.hours : s.minutes}>
      {values.map((n, index) => (
        <button
          key={n}
          type="button"
          role="option"
          data-col={col}
          aria-selected={n === current}
          tabIndex={n === current ? 0 : -1}
          className={`${styles.timeOption} ${n === current ? styles.timeOn : ''}`}
          onClick={() => pick(n)}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
            e.preventDefault();
            const items = colsRef.current?.querySelectorAll<HTMLElement>(
              `[data-col="${col}"]`,
            );
            if (!items?.length) return;
            const next = (index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
            items[next]?.focus();
          }}
        >
          {pad(n)}
        </button>
      ))}
    </span>
  );

  return (
    <Shell
      label={label}
      valueText={`${pad(hour)}:${pad(minute)}${period}`}
      panelLabel={label}
      disabled={disabled}
      pop={pop}
      icon={<ClockIcon />}
      display={
        <>
          {pad(hour)}:{pad(minute)}
          <span className={styles.period}>{period}</span>
        </>
      }
    >
      <span className={styles.timeCols} ref={colsRef}>
        {column('hour', Array.from({ length: 24 }, (_, i) => i), hour, (n) =>
          onChange(`${pad(n)}:${pad(minute)}`),
        )}
        <span className={styles.timeSep} aria-hidden>:</span>
        {column('minute', minuteOptions, minute, (n) => {
          onChange(`${pad(hour)}:${pad(n)}`);
          pop.close();
        })}
      </span>
      <span className={styles.quickTimes}>
        {QUICK_TIMES.map((t) => (
          <button
            key={t}
            type="button"
            className={`${styles.quickTime} ${t === value ? styles.quickOn : ''}`}
            onClick={() => {
              onChange(t);
              pop.close();
            }}
          >
            {t}
          </button>
        ))}
      </span>
    </Shell>
  );
}
