import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, m as motion } from 'motion/react';
import { parseQuickAddInput } from '../domain/task-input';
import { taskInputNames } from '../domain/library';
import { dates } from '../domain/dates';
import { capturePlan } from '../domain/planning';
import { useTaskStore } from '../store/tasks';
import { localDateKey, projectColor } from '../store/selectors';
import { useProjectColorStore } from '../store/project-colors';
import { launchCaptureFlight } from './FlightLayer';
import { noteCaptureSettled, noteCaptureStart } from './motion-bits';
import { useUiStore } from '../store/ui';
import { formatShortDate, useLanguageStore, useStrings } from '../i18n/ui';
import { CalendarIcon, FolderIcon, PlusIcon, SlidersIcon } from './icons';
import { HelpLink } from './HelpLink';
import styles from './CaptureBar.module.css';

interface Props {
  /** Plan captured tasks into today (Today screen) or not (library). */
  focusToday: boolean;
  autoFocus?: boolean;
  /** Library project filter: captures land in it unless /project says otherwise. */
  defaultProject?: string | undefined;
  /** Preview opens upward when the bar is docked at the bottom. */
  previewAbove?: boolean;
  /** Capture sheet: close after a successful submit / editor save. */
  onSubmitted?: () => void;
  onCleared?: () => void;
}

export function CaptureBar({
  focusToday,
  autoFocus = false,
  defaultProject,
  previewAbove = false,
  onSubmitted,
  onCleared,
}: Props) {
  const s = useStrings();
  const language = useLanguageStore((st) => st.language);
  const tasks = useTaskStore((st) => st.tasks);
  const status = useTaskStore((st) => st.status);
  const addFromCapture = useTaskStore((st) => st.addFromCapture);
  const captureRequest = useUiStore((st) => st.captureRequest);
  const openEditor = useUiStore((st) => st.openEditor);
  const [value, setValue] = useState('');
  const [shared, setShared] = useState<{ title: string; description: string } | null>(null);
  const composing = useRef(false);
  const submitting = useRef(false);
  const [submitBusy, setSubmitBusy] = useState(false);
  // Anticipation pulse on submit: purely visual, runs alongside
  // the write/flight and never delays either.
  const [anticipating, setAnticipating] = useState(false);
  const anticipationTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(anticipationTimer.current), []);
  const inputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const valueRef = useRef('');
  useEffect(() => {
    valueRef.current = value;
  }, [value]);
  const handledNonce = useRef(0);

  // URL capture / share target prefill.
  useEffect(() => {
    if (!captureRequest || captureRequest.nonce === handledNonce.current) return;
    handledNonce.current = captureRequest.nonce;
    setValue(captureRequest.value.slice(0, 300));
    setShared(
      captureRequest.description
        ? { title: captureRequest.value, description: captureRequest.description }
        : null,
    );
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [captureRequest]);

  // Editor handoff return: cancel keeps raw text, save clears it.
  useEffect(() => {
    const onClear = () => {
      setValue('');
      setShared(null);
      if (onCleared) onCleared();
      else inputRef.current?.focus();
    };
    const onFocus = () => inputRef.current?.focus();
    window.addEventListener('task-tracer:capture-clear', onClear);
    window.addEventListener('task-tracer:capture-focus', onFocus);
    return () => {
      window.removeEventListener('task-tracer:capture-clear', onClear);
      window.removeEventListener('task-tracer:capture-focus', onFocus);
    };
  }, [onCleared]);

  // Pending quick-add text guards unload; whitespace does not.
  useEffect(() => {
    if (!value.trim()) return;
    const guard = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [value]);

  // Names memo: parsing runs per keystroke; the known-name scan
  // only reruns when the task set itself changes.
  const names = useMemo(() => taskInputNames(tasks), [tasks]);
  const parsed = useMemo(() => {
    if (!value.trim()) return null;
    return parseQuickAddInput(value, { names, now: new Date(), dates });
  }, [value, names]);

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
          : formatShortDate(language, parsed.date);
    return parsed.time ? `${base} ${parsed.time}` : base;
  })();

  // Destination chip: where Enter will actually put this task.
  // A future date on Today reroutes to the library planned for
  // that day, so the chip reads e.g. 明天 · 任务库, never just 明天.
  const todayKey = localDateKey(new Date());
  const plan = capturePlan(focusToday, parsed?.date || null, todayKey);
  const plannedToday = plan.focusDate === todayKey;
  const destination = !value.trim()
    ? ''
    : plannedToday && (!parsed?.date || parsed.date === todayKey)
      ? dateLabel || s.todayWord
      : dateLabel
        ? `${dateLabel} · ${plannedToday ? s.todayWord : s.library}`
        : plannedToday
          ? s.todayWord
          : s.library;
  const projectLabel = parsed?.project || defaultProject;

  // #tag completion: typing a trailing #partial offers existing tags.
  const tagPartial = /(?:^|\s)#([^\s#]*)$/.exec(value);
  const tagSuggestions = tagPartial
    ? [...new Set(tasks.flatMap((task) => task.tags))]
        .filter(
          (tag) =>
            !(parsed?.tags ?? []).some(
              (chosen) => chosen.toLowerCase() === tag.toLowerCase(),
            ) &&
            tag.toLowerCase().includes((tagPartial[1] ?? '').toLowerCase()) &&
            tag.toLowerCase() !== (tagPartial[1] ?? '').toLowerCase(),
        )
        .slice(0, 6)
    : [];
  const applyTagSuggestion = (tag: string) => {
    setValue((current) =>
      current.replace(/(^|\s)#[^\s#]*$/, `$1#${tag} `).slice(0, 300),
    );
    inputRef.current?.focus();
  };

  const sharedDescription =
    shared && value === shared.title ? shared.description : undefined;

  const submit = async () => {
    // Double-submit guard: Enter mashing / double-tap while the
    // first capture is in flight must not create duplicates (the
    // input only clears after the write lands).
    if (!value.trim() || status !== 'ready' || submitting.current) return;
    const submitted = value;
    submitting.current = true;
    setSubmitBusy(true);
    // Anticipation: bar pulses (~260ms) while the write lands and
    // the flight card crouches in the bar before takeoff. Visual
    // only — submit/flight timing is unchanged. noteCaptureStart
    // must precede the store write so count pops know to wait for
    // the landing (see motion-bits useCountPopKey).
    setAnticipating(false);
    requestAnimationFrame(() => setAnticipating(true));
    window.clearTimeout(anticipationTimer.current);
    anticipationTimer.current = window.setTimeout(() => setAnticipating(false), 300);
    noteCaptureStart();
    let flightLaunched = false;
    // Capture-flight source + identity, measured before the write
    // so the clone lifts out of exactly where the user typed.
    const sourceRect = formRef.current?.getBoundingClientRect();
    const beforeIds = new Set(useTaskStore.getState().tasks.map((task) => task.id));
    try {
      const result = await addFromCapture(submitted, focusToday, sharedDescription, defaultProject);
      if (result && sourceRect) {
        const created = useTaskStore
          .getState()
          .tasks.find((task) => !beforeIds.has(task.id));
        if (created) {
          const planAfter = capturePlan(focusToday, result.date || null, localDateKey(new Date()));
          // The flight settles the capture on landing; if no
          // flight launches, the finally below settles it here.
          flightLaunched = true;
          launchCaptureFlight({
            label: created.name,
            meta: planAfter.reroutedToLibrary
              ? destination || s.library
              : created.project || undefined,
            color: created.project
              ? projectColor(
                  created.project,
                  useProjectColorStore.getState().colors[created.project],
                )
              : 'var(--accent2)',
            from: {
              x: sourceRect.x,
              y: sourceRect.y,
              width: sourceRect.width,
              height: sourceRect.height,
            },
            taskId: created.id,
            destNav: planAfter.reroutedToLibrary || !focusToday ? 'library' : 'today',
          });
        }
      }
      if (result) {
        // Clear only the submitted text: anything typed while the
        // write was in flight is the next capture, not this one.
        const current = valueRef.current;
        const remainder =
          current === submitted
            ? ''
            : current.startsWith(submitted)
              ? current.slice(submitted.length)
              : current;
        setValue(remainder);
        if (!remainder) setShared(null);
        if (onSubmitted && !remainder) {
          onSubmitted();
          return;
        }
      }
      inputRef.current?.focus();
    } finally {
      submitting.current = false;
      setSubmitBusy(false);
      if (!flightLaunched) noteCaptureSettled();
    }
  };

  const openDetails = () => {
    if (status !== 'ready') return;
    const project = parsed?.project || defaultProject;
    openEditor('new', {
      name: parsed?.name ?? value.trim(),
      ...(project ? { project } : {}),
      tags: parsed?.tags ?? [],
      dueDate: parsed?.date || null,
      dueTime: parsed?.time || null,
      // Same routing as submit: a future parsed date plans for
      // that day in the library, not on today's desk.
      focusDate: capturePlan(focusToday, parsed?.date || null, localDateKey(new Date()))
        .focusDate,
      fromCapture: true,
      ...(sharedDescription ? { description: sharedDescription } : {}),
    });
  };

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const onDetails = () => openDetails();
    input.addEventListener('task-tracer:capture-details', onDetails);
    return () => input.removeEventListener('task-tracer:capture-details', onDetails);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, parsed, status, focusToday, sharedDescription, defaultProject]);

  return (
    <div className={styles.wrap}>
      <form
        ref={formRef}
        className={`${styles.capture} ${status !== 'ready' ? styles.captureDisabled : ''} ${submitBusy ? styles.captureBusy : ''} ${anticipating ? styles.captureAnticipate : ''}`}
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
          disabled={status !== 'ready' || submitBusy}
        >
          <PlusIcon />
        </button>
        <input
          ref={inputRef}
          data-capture-input
          value={value}
          maxLength={300}
          /* eslint-disable-next-line jsx-a11y/no-autofocus -- opt-in prop; only set when the user invoked capture */
          autoFocus={autoFocus}
          disabled={status !== 'ready' && !value}
          readOnly={status !== 'ready' && Boolean(value)}
          placeholder={focusToday ? s.capturePlaceholderToday : s.capturePlaceholder}
          aria-label={s.quickCapture}
          onChange={(e) => setValue(e.target.value.slice(0, 300))}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (composing.current || e.nativeEvent.isComposing || e.keyCode === 229)) {
              e.preventDefault();
            }
          }}
        />
        <button
          type="button"
          className={styles.shelfToggle}
          aria-label={s.captureDetails}
          title={s.captureDetails}
          disabled={status !== 'ready'}
          onClick={openDetails}
        >
          <SlidersIcon />
        </button>
        <HelpLink anchor="capture" label={s.helpCapture} />
      </form>
      <AnimatePresence>
        {(destination || hasMeta || tagSuggestions.length > 0) && (
          <motion.div
            className={`${styles.preview} ${previewAbove ? styles.previewAbove : ''}`}
            initial={{ opacity: 0, y: previewAbove ? 8 : -8, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: previewAbove ? 5 : -5, scale: 0.99 }}
            transition={{ type: 'spring', stiffness: 420, damping: 28 }}
          >
            {destination && (
              <span className={`${styles.chip} ${styles.destination} ${styles.chipPop}`} data-capture-destination>
                <CalendarIcon /> {destination}
              </span>
            )}
            {projectLabel && value.trim() && (
              <span className={`${styles.chip} ${styles.chipPop}`} style={{ animationDelay: '45ms' }}>
                <FolderIcon /> {projectLabel}
              </span>
            )}
            {parsed?.tags.map((tag, i) => (
              <span key={tag} className={`${styles.chip} ${styles.chipPop}`} style={{ animationDelay: `${90 + i * 45}ms` }}>
                #{tag}
              </span>
            ))}
            {tagSuggestions.map((tag) => (
              <button
                key={`suggest-${tag}`}
                type="button"
                className={styles.tagSuggest}
                aria-label={`${s.tagSuggestions}: #${tag}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  applyTagSuggestion(tag);
                }}
              >
                #{tag}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
