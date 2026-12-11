import { useState } from 'react';
import { LayoutGroup } from 'motion/react';
import * as Dialog from '@radix-ui/react-dialog';
import { useTaskStore } from '../store/tasks';
import { isActive, isOverdue, localDateKey, projectColor } from '../store/selectors';
import { useUiStore } from '../store/ui';
import { formatShortDate, formatTaskCount, useLanguageStore, useStrings } from '../i18n/ui';
import { TaskRow } from '../components/TaskRow';
import { CaptureBar } from '../components/CaptureBar';
import { CompletionRing } from '../components/Rail';
import { PencilIcon, PlusIcon } from '../components/icons';
import sheet from '../components/Sheet.module.css';
import styles from './ProjectView.module.css';

export function ProjectView({ name }: { name: string }) {
  const s = useStrings();
  const language = useLanguageStore((st) => st.language);
  const tasks = useTaskStore((st) => st.tasks);
  const renameProject = useTaskStore((st) => st.renameProject);
  const navigate = useUiStore((st) => st.navigate);
  const openEditor = useUiStore((st) => st.openEditor);
  const [renameOpen, setRenameOpen] = useState(false);
  const [nextName, setNextName] = useState(name);
  const [renameError, setRenameError] = useState(false);

  const now = new Date();
  const todayKey = localDateKey(now);
  const mine = tasks.filter((t) => t.project === name && !t.archived);
  const active = mine
    .filter(isActive)
    .sort((a, b) => (a.dueAt ?? '9999').localeCompare(b.dueAt ?? '9999') || a.order - b.order);
  const completed = mine.filter((t) => t.completed);
  const archived = tasks.filter((t) => t.project === name && t.archived);
  const overdue = active.filter((t) => isOverdue(t, now));

  const rowWhen = (dueLocalDate: string | null, dueLocalTime: string | null) => {
    if (!dueLocalDate) return undefined;
    if (dueLocalDate === todayKey) return `${s.todayWord} ${dueLocalTime ?? ''}`.trim();
    return formatShortDate(language, dueLocalDate);
  };

  return (
    <main className={styles.scroll} id="mainContent" tabIndex={-1}>
      <div className={styles.eyebrow}>{s.projects}</div>
      <div className={styles.headRow}>
        <i className={styles.bigDot} style={{ background: projectColor(name) }} />
        <h1 className={styles.title}>{name}</h1>
        <button
          type="button"
          className={styles.renameBtn}
          aria-label={`${s.renameProject}: ${name}`}
          onClick={() => {
            setNextName(name);
            setRenameError(false);
            setRenameOpen(true);
          }}
        >
          <PencilIcon />
        </button>
      </div>

      <div className={styles.stats}>
        <CompletionRing done={completed.length} total={mine.length} size={64} />
        <div className={styles.statNums}>
          <span>
            {s.projectActive} <b>{formatTaskCount(language, active.length)}</b>
          </span>
          <span>
            {s.projectCompleted} <b>{formatTaskCount(language, completed.length)}</b>
          </span>
          <span>
            {s.plannedToday}{' '}
            <b>{formatTaskCount(language, active.filter((t) => t.focusDate === todayKey).length)}</b>
          </span>
          {overdue.length > 0 && (
            <span className={styles.over}>
              {s.projectOverdue} <b>{formatTaskCount(language, overdue.length)}</b>
            </span>
          )}
        </div>
      </div>

      <div className={styles.captureWrap}>
        <CaptureBar focusToday={false} />
      </div>

      <LayoutGroup>
        <section className={styles.section} aria-label={s.projectActive}>
          {active.map((t) => (
            <TaskRow
              key={t.id}
              task={t}
              when={rowWhen(t.dueLocalDate, t.dueLocalTime)}
              whenTone={isOverdue(t, now) ? 'over' : 'normal'}
            />
          ))}
          {active.length === 0 && (
            <div className={styles.empty}>
              <b>{s.emptyProject}</b>
              <span>{s.emptyProjectHint}</span>
            </div>
          )}
        </section>
        {completed.length > 0 && (
          <section className={styles.section} aria-label={s.projectCompleted}>
            <div className={styles.secHead}>
              <h2>{s.projectCompleted}</h2>
              <span>
                {formatTaskCount(language, completed.length)}
              </span>
            </div>
            {completed.map((t) => (
              <TaskRow key={t.id} task={t} when={rowWhen(t.dueLocalDate, t.dueLocalTime)} />
            ))}
          </section>
        )}
        {archived.length > 0 && (
          <section className={styles.section} aria-label={s.filterArchived}>
            <div className={styles.secHead}>
              <h2>{s.filterArchived}</h2>
              <span>
                {formatTaskCount(language, archived.length)}
              </span>
            </div>
            {archived.map((t) => (
              <TaskRow key={t.id} task={t} />
            ))}
          </section>
        )}
      </LayoutGroup>

      <button
        type="button"
        className={styles.newBtn}
        onClick={() => openEditor('new', { project: name })}
      >
        <PlusIcon /> {s.newTask}
      </button>

      <Dialog.Root open={renameOpen} onOpenChange={setRenameOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className={sheet.overlay} />
          <Dialog.Content className={sheet.sheet} aria-describedby={undefined}>
            <div className={sheet.grabber} aria-hidden />
            <div className={sheet.head}>
              <Dialog.Title asChild>
                <h2>{s.renameProject}</h2>
              </Dialog.Title>
            </div>
            <div className={sheet.body}>
              <input
                className={styles.dialogInput}
                value={nextName}
                aria-label={s.renameProject}
                aria-invalid={renameError}
                /* eslint-disable-next-line jsx-a11y/no-autofocus -- inline rename invoked by the user */
                autoFocus
                onChange={(e) => {
                  setNextName(e.target.value);
                  setRenameError(false);
                }}
              />
              {renameError && <p className={styles.error}>{s.projectExists}</p>}
            </div>
            <div className={sheet.foot}>
              <button type="button" className={sheet.btn} onClick={() => setRenameOpen(false)}>
                {s.cancel}
              </button>
              <button
                type="button"
                className={`${sheet.btn} ${sheet.btnPrimary}`}
                disabled={!nextName.trim()}
                onClick={async () => {
                  const next = nextName.trim().replace(/\s+/g, ' ');
                  if (next === name) {
                    setRenameOpen(false);
                    return;
                  }
                  const result = await renameProject(name, next);
                  if (result === 'exists') {
                    setRenameError(true);
                    return;
                  }
                  setRenameOpen(false);
                  if (result === 'ok') navigate({ kind: 'project', name: next });
                }}
              >
                {s.confirm}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </main>
  );
}
