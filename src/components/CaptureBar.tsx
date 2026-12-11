import { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { parseQuickAddInput } from '../domain/task-input';
import { taskInputNames } from '../domain/library';
import { dates } from '../domain/dates';
import { localDateKey, useTaskStore } from '../store/tasks';
import { useStrings } from '../i18n/ui';
import { CalendarIcon, FolderIcon, PlusIcon } from './icons';
import styles from './CaptureBar.module.css';

interface Props {
  /** Plan captured tasks into today (Today screen) or not (library). */
  focusToday: boolean;
  autoFocus?: boolean;
}

export function CaptureBar({ focusToday, autoFocus = false }: Props) {
  const s = useStrings();
  const tasks = useTaskStore((st) => st.tasks);
  const addFromCapture = useTaskStore((st) => st.addFromCapture);
  const [value, setValue] = useState('');
  const composing = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const parsed = useMemo(() => {
    if (!value.trim()) return null;
    return parseQuickAddInput(value, { names: taskInputNames(tasks), now: new Date(), dates });
  }, [value, tasks]);

  const hasMeta = Boolean(parsed && (parsed.date || parsed.project || parsed.tags.length > 0));

  const dateLabel = (() => {
    if (!parsed?.date) return '';
    const today = localDateKey(new Date());
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const base =
      parsed.date === today
        ? s.todayWord
        : parsed.date === localDateKey(tomorrow)
          ? s.tomorrowWord
          : parsed.date.slice(5).replace('-', '/');
    return parsed.time ? `${base} ${parsed.time}` : base;
  })();

  const submit = async () => {
    if (!value.trim()) return;
    const result = await addFromCapture(value, focusToday);
    if (result) setValue('');
    inputRef.current?.focus();
  };

  return (
    <div>
      <form
        className={styles.capture}
        role="search"
        aria-label={s.quickCapture}
        onSubmit={(e) => {
          e.preventDefault();
          if (!composing.current) void submit();
        }}
      >
        <button
          type="submit"
          className={styles.capturePlus}
          aria-label={s.quickCapture}
          tabIndex={-1}
        >
          <PlusIcon />
        </button>
        <input
          ref={inputRef}
          value={value}
          autoFocus={autoFocus}
          placeholder={s.capturePlaceholder}
          aria-label={s.quickCapture}
          onChange={(e) => setValue(e.target.value)}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (composing.current || e.nativeEvent.isComposing)) {
              e.preventDefault();
            }
          }}
        />
        <span className={styles.captureHint}>
          {s.quickCapture} <kbd>⌘K</kbd>
        </span>
      </form>
      <AnimatePresence>
        {hasMeta && parsed && (
          <motion.div
            className={styles.preview}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18 }}
            aria-hidden
          >
            {parsed.date && (
              <span className={styles.chip}>
                <CalendarIcon /> {dateLabel}
              </span>
            )}
            {parsed.project && (
              <span className={styles.chip}>
                <FolderIcon /> {parsed.project}
              </span>
            )}
            {parsed.tags.map((tag) => (
              <span key={tag} className={styles.chip}>
                #{tag}
              </span>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
