import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutGroup, Reorder, useDragControls } from 'motion/react';
import * as Dialog from '@radix-ui/react-dialog';
import type { SavedViewFilter, SavedViewSort, Task } from '../domain/types';
import { filterCounts, queryLibrary } from '../domain/library';
import { dates } from '../domain/dates';
import { useTaskStore } from '../store/tasks';
import { isOverdue, localDateKey, projectColor, summarizeProjects } from '../store/selectors';
import {
  PROJECT_COLOR_COUNT,
  useProjectColorStore,
} from '../store/project-colors';
import { useUiStore } from '../store/ui';
import {
  formatDayLabel,
  formatNumber,
  formatShortDate,
  formatTaskCount,
  useLanguageStore,
  useStrings,
} from '../i18n/ui';
import { TaskRow } from '../components/TaskRow';
import { SelectField } from '../components/Pickers';
import { CaptureBar } from '../components/CaptureBar';
import { CalendarView } from './CalendarView';
import {
  ArchiveIcon,
  CalendarIcon,
  CheckIcon,
  GripIcon,
  InboxIcon,
  ListIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  AddToTodayIcon,
  TrashIcon,
  XIcon,
} from '../components/icons';
import sheet from '../components/Sheet.module.css';
import { HelpLink } from '../components/HelpLink';
import { useCountPopKey } from '../components/motion-bits';
import styles from './LibraryView.module.css';

const PAGE = 100;

/** Group count: pop waits for the capture flight to land. */
function GroupCount({ total }: { total: number }) {
  const language = useLanguageStore((st) => st.language);
  const popKey = useCountPopKey(total);
  return (
    <span key={popKey} className="tt-count-pop">
      {formatTaskCount(language, total)}
    </span>
  );
}

const FILTERS: { value: SavedViewFilter; key: string }[] = [
  { value: 'active', key: 'filterActive' },
  { value: 'all', key: 'filterAll' },
  { value: 'completed', key: 'filterCompleted' },
  { value: 'archived', key: 'filterArchived' },
  { value: 'overdue', key: 'filterOverdue' },
  { value: 'no-deadline', key: 'filterNoDeadline' },
];

const SORTS: { value: SavedViewSort; key: string }[] = [
  { value: 'smart', key: 'sortSmart' },
  { value: 'due-asc', key: 'sortDue' },
  { value: 'created-desc', key: 'sortCreated' },
  { value: 'alpha-asc', key: 'sortAlpha' },
  { value: 'manual', key: 'sortManual' },
];

function DraggableRow({
  task,
  index,
  total,
  onMove,
  children,
}: {
  task: Task;
  index: number;
  total: number;
  onMove: (task: Task, delta: -1 | 1) => void;
  children: React.ReactNode;
}) {
  const controls = useDragControls();
  const s = useStrings();
  const gripRef = useRef<HTMLButtonElement>(null);
  const refocusGrip = useRef(false);
  // Moving the row in the DOM drops focus in WebKit; after a keyboard
  // move renders at the new index, put focus back on the grip so the
  // next Arrow press keeps moving the same row.
  useEffect(() => {
    if (!refocusGrip.current) return;
    refocusGrip.current = false;
    gripRef.current?.focus({ preventScroll: true });
  }, [index]);
  return (
    <Reorder.Item
      value={task.id}
      dragListener={false}
      dragControls={controls}
      as="div"
      whileDrag={{
        scale: 1.02,
        rotate: -0.4,
        zIndex: 5,
        boxShadow: '0 22px 44px rgba(74, 60, 42, 0.24), 0 6px 16px rgba(74, 60, 42, 0.14)',
        backgroundColor: 'var(--card)',
        borderRadius: 14,
      }}
    >
      <div className={styles.dragWrap}>
        <button
          ref={gripRef}
          type="button"
          tabIndex={-1}
          className={styles.grip}
          aria-label={`${s.dragToReorder}: ${task.name} (${index + 1}/${total}). ${s.reorderKeysHint}`}
          onPointerDown={(e) => controls.start(e)}
          onKeyDown={(e) => {
            // Keyboard alternative to pointer drag-sort (same
            // pattern as Editor subtasks): Arrow Up/Down swaps
            // with the neighbour; focus stays on this grip as the
            // row moves, and LibraryView announces the new spot.
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            e.preventDefault();
            const delta = e.key === 'ArrowUp' ? -1 : 1;
            if (index + delta < 0 || index + delta >= total) return;
            refocusGrip.current = true;
            onMove(task, delta);
          }}
        >
          <GripIcon />
        </button>
        <div className={styles.dragBody}>{children}</div>
      </div>
    </Reorder.Item>
  );
}

export function LibraryView() {
  const s = useStrings();
  const language = useLanguageStore((st) => st.language);
  const tasks = useTaskStore((st) => st.tasks);
  const completeMany = useTaskStore((st) => st.completeMany);
  const planMany = useTaskStore((st) => st.planMany);
  const archiveMany = useTaskStore((st) => st.archiveMany);
  const deleteMany = useTaskStore((st) => st.deleteMany);
  const moveMany = useTaskStore((st) => st.moveMany);
  const reorder = useTaskStore((st) => st.reorder);
  const library = useUiStore((st) => st.library);
  const setLibrary = useUiStore((st) => st.setLibrary);
  const openEditor = useUiStore((st) => st.openEditor);
  const renameProject = useTaskStore((st) => st.renameProject);
  const projectColors = useProjectColorStore((st) => st.colors);
  const setProjectColor = useProjectColorStore((st) => st.setProjectColor);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [shown, setShown] = useState(PAGE);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveName, setMoveName] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [nextName, setNextName] = useState('');
  const [renameError, setRenameError] = useState(false);
  const [reorderAnnouncement, setReorderAnnouncement] = useState('');

  // Refresh "now" whenever task data changes so overdue bands stay honest.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const now = useMemo(() => new Date(), [tasks]);
  const todayKey = localDateKey(now);
  const results = useMemo(
    () => queryLibrary(tasks, library, dates, now, language),
    [tasks, library, now, language],
  );
  // Calendar day filter (decision 11): due that day OR planned that day.
  const dayResults = useMemo(
    () =>
      library.dayFilter
        ? results.filter(
            (t) => t.dueLocalDate === library.dayFilter || t.focusDate === library.dayFilter,
          )
        : results,
    [results, library.dayFilter],
  );
  const counts = useMemo(
    () => filterCounts(tasks, library.projectFilter, dates, now),
    [tasks, library.projectFilter, now],
  );
  const projects = useMemo(() => summarizeProjects(tasks), [tasks]);
  // A project is this library filtered to it — header carries the
  // rename + color controls, no separate project page / stats.
  const projectName =
    library.projectFilter.kind === 'project' ? library.projectFilter.name : null;
  const overdueCount = counts.overdue;

  // Prune selection to the current result set (legacy behavior).
  useEffect(() => {
    setSelected((prev) => {
      const ids = new Set(results.map((t) => t.id));
      const next = new Set([...prev].filter((id) => ids.has(id)));
      return next.size === prev.size ? prev : next;
    });
    setShown(PAGE);
  }, [results]);

  const grouped =
    library.projectFilter.kind === 'all' &&
    library.sort === 'smart' &&
    !library.searchQuery &&
    !library.dayFilter &&
    library.mode === 'list';

  const groups = useMemo(() => {
    if (!grouped) return null;
    const map = new Map<string, Task[]>();
    for (const t of dayResults) {
      const key = t.project || '';
      map.set(key, [...(map.get(key) ?? []), t]);
    }
    return [...map.entries()].sort((a, b) => {
      if (!a[0]) return 1;
      if (!b[0]) return -1;
      return b[1].length - a[1].length;
    });
  }, [grouped, dayResults]);

  const rowWhen = (t: Task) => {
    if (!t.dueLocalDate) return undefined;
    if (t.dueLocalDate === todayKey)
      return `${s.todayWord} ${t.dueLocalTime ?? ''}`.trim();
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    if (t.dueLocalDate === localDateKey(tomorrow))
      return `${s.tomorrowWord} ${t.dueLocalTime ?? ''}`.trim();
    return formatShortDate(language, t.dueLocalDate);
  };

  const manualDragRef = useRef(false);
  const moveRef = useRef<(task: Task, delta: -1 | 1) => void>(() => undefined);
  const keyboardMove = useCallback(
    (task: Task, delta: -1 | 1) => moveRef.current(task, delta),
    [],
  );
  // One tab stop for the whole list (grouped or not), not one per
  // project section: arrows/J/K walk across group boundaries.
  const renderRow = (t: Task, tabStop = false, enterIndex?: number) => (
    <TaskRow
      key={t.id}
      enterIndex={enterIndex}
      tabStop={tabStop}
      onKeyboardMove={manualDragRef.current ? keyboardMove : undefined}
      task={t}
      when={rowWhen(t)}
      whenTone={isOverdue(t, now) ? 'over' : 'normal'}
      selectMode={selectMode}
      selected={selected.has(t.id)}
      onSelectToggle={(id) =>
        setSelected((prev) => {
          const next = new Set(prev);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        })
      }
    />
  );

  const visible = dayResults.slice(0, shown);
  // Grouped view shares the same render budget: slice across groups so
  // a 1,000-task library paints the first PAGE rows, not all of them.
  const visibleGroups = useMemo(() => {
    if (!groups) return null;
    let budget = shown;
    const out: [string, Task[], number][] = [];
    for (const [project, items] of groups) {
      if (budget <= 0) break;
      out.push([project, items.slice(0, budget), items.length]);
      budget -= items.length;
    }
    return out;
  }, [groups, shown]);
  const manualDrag = library.sort === 'manual' && !selectMode && library.mode === 'list';
  manualDragRef.current = manualDrag;

  const moveByKeyboard = (task: Task, delta: -1 | 1) => {
    const ids = visible.map((x) => x.id);
    const from = ids.indexOf(task.id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= ids.length) return;
    const next = [...ids];
    next.splice(from, 1);
    next.splice(to, 0, task.id);
    void reorder(next);
    setReorderAnnouncement(
      s.reorderMoved
        .replace('{name}', task.name)
        .replace('{position}', formatNumber(language, to + 1))
        .replace('{total}', formatNumber(language, ids.length)),
    );
  };

  moveRef.current = moveByKeyboard;

  return (
    <main className={styles.scroll} id="mainContent" tabIndex={-1}>
      {projectName ? (
        <div className={styles.projectHead}>
          <i
            className={styles.bigDot}
            style={{ background: projectColor(projectName, projectColors[projectName]) }}
          />
          <h1 className={styles.title}>{projectName}</h1>
          <button
            type="button"
            className={styles.renameBtn}
            aria-label={`${s.renameProject}: ${projectName}`}
            onClick={() => {
              setNextName(projectName);
              setRenameError(false);
              setRenameOpen(true);
            }}
          >
            <PencilIcon />
          </button>
          <button
            type="button"
            className={styles.allTasksBtn}
            onClick={() => setLibrary({ projectFilter: { kind: 'all' } })}
          >
            <XIcon /> {s.allTasks}
          </button>
        </div>
      ) : (
        <h1 className={styles.title}>{s.allTasks}</h1>
      )}
      <p className={styles.brief}>
        <b>{formatTaskCount(language, counts.active)}</b> {s.filterActive}
        {overdueCount > 0 && (
          <>
            {' · '}
            <span className={styles.briefOver}>
              {library.projectFilter.kind === 'all'
                ? `${s.needsAttention} ${formatTaskCount(language, overdueCount)}`
                : `${formatTaskCount(language, overdueCount)} ${s.overdue}`}
            </span>
          </>
        )}
      </p>

      {projectName && (
        <div className={styles.colorRow} role="group" aria-label={s.projectColor}>
          <span>{s.projectColor}</span>
          <button
            type="button"
            aria-pressed={projectColors[projectName] === undefined}
            className={`${styles.colorAuto} ${
              projectColors[projectName] === undefined ? styles.colorOn : ''
            }`}
            onClick={() => setProjectColor(projectName, null)}
          >
            {s.projectColorAuto}
          </button>
          {Array.from({ length: PROJECT_COLOR_COUNT }, (_, index) => (
            <button
              key={index}
              type="button"
              aria-label={`${s.projectColor} ${formatNumber(language, index + 1)}`}
              aria-pressed={projectColors[projectName] === index}
              className={`${styles.swatch} ${
                projectColors[projectName] === index ? styles.colorOn : ''
              }`}
              style={{ background: `var(--proj-${index})` }}
              onClick={() => setProjectColor(projectName, index)}
            />
          ))}
        </div>
      )}

      <div className={styles.toolbar}>
        <label className={styles.search}>
          <SearchIcon />
          <input
            data-library-search
            value={library.searchQuery}
            placeholder={s.searchPlaceholder}
            aria-label={s.searchPlaceholder}
            onChange={(e) => setLibrary({ searchQuery: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                e.preventDefault();
                setLibrary({ searchQuery: '' });
              }
            }}
          />
          {library.searchQuery && (
            <button
              type="button"
              aria-label={s.close}
              onClick={() => setLibrary({ searchQuery: '' })}
            >
              <XIcon />
            </button>
          )}
        </label>
        {/* Roving tabindex: the tab buttons are focusable, the
            tablist container only delegates arrow keys. */}
        {/* eslint-disable-next-line jsx-a11y/interactive-supports-focus -- roving tabindex, see above */}
        <div
          className={styles.segmented}
          role="tablist"
          aria-label={s.libraryViewMode}
          onKeyDown={(e) => {
            // Roving tabindex + automatic activation, as in Settings.
            const modes = ['list', 'calendar'] as const;
            const index = modes.indexOf(library.mode);
            let next: (typeof modes)[number] | null = null;
            if (e.key === 'ArrowRight') next = modes[(index + 1) % modes.length] ?? null;
            if (e.key === 'ArrowLeft')
              next = modes[(index - 1 + modes.length) % modes.length] ?? null;
            if (e.key === 'Home') next = 'list';
            if (e.key === 'End') next = 'calendar';
            if (next) {
              e.preventDefault();
              setLibrary({ mode: next });
              window.requestAnimationFrame(() =>
                document.getElementById(`library-tab-${next}`)?.focus(),
              );
            }
          }}
        >
          <button
            type="button"
            role="tab"
            aria-label={s.list}
            id="library-tab-list"
            aria-selected={library.mode === 'list'}
            aria-controls="library-panel-list"
            tabIndex={library.mode === 'list' ? 0 : -1}
            className={library.mode === 'list' ? styles.segOn : ''}
            onClick={() => setLibrary({ mode: 'list' })}
          >
            <ListIcon /> <span className={styles.segLabel}>{s.list}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-label={s.calendar}
            id="library-tab-calendar"
            aria-selected={library.mode === 'calendar'}
            aria-controls="library-panel-calendar"
            tabIndex={library.mode === 'calendar' ? 0 : -1}
            className={library.mode === 'calendar' ? styles.segOn : ''}
            onClick={() => setLibrary({ mode: 'calendar' })}
          >
            <CalendarIcon /> <span className={styles.segLabel}>{s.calendar}</span>
          </button>
        </div>
        <HelpLink anchor="desk" label={s.helpSearch} />
      </div>

      <div className={styles.chips}>
        {FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            aria-pressed={library.filter === f.value}
            className={`${styles.chip} ${library.filter === f.value ? styles.chipOn : ''}`}
            onClick={() => setLibrary({ filter: f.value })}
          >
            {s[f.key as keyof typeof s] as string}
            <span className={styles.chipCount}>{formatNumber(language, counts[f.value])}</span>
          </button>
        ))}
        <span className={styles.spacer} />
        {library.mode === 'list' && (
        <>
        <SelectField
          label={s.sortSmart}
          variant="pill"
          value={library.sort}
          options={SORTS.map((o) => ({
            value: o.value,
            label: s[o.key as keyof typeof s] as string,
          }))}
          onChange={(next) => setLibrary({ sort: next as SavedViewSort })}
        />
        <button
          type="button"
          className={styles.toolBtn}
          aria-pressed={selectMode}
          onClick={() => {
            setSelectMode((v) => !v);
            setSelected(new Set());
          }}
        >
          <CheckIcon /> {selectMode ? s.exitSelect : s.select}
        </button>
        </>
        )}
      </div>

      {library.dayFilter && (
        <div className={styles.dayFilterBar}>
          {formatDayLabel(language, library.dayFilter)}
          <button
            type="button"
            onClick={() =>
              openEditor('new', {
                focusDate: library.dayFilter,
                dueDate: library.dayFilter,
                ...(projectName ? { project: projectName } : {}),
              })
            }
          >
            <PlusIcon /> {s.newTaskOnDay}
          </button>
          <button type="button" onClick={() => setLibrary({ dayFilter: null })}>
            <XIcon /> {s.clearFilters}
          </button>
        </div>
      )}

      {selectMode && library.mode === 'list' && (
        <div className={styles.bulkBar} role="toolbar" aria-label={s.select}>
          <b>
            {formatNumber(language, selected.size)} {s.selectedCount}
          </b>
          <button type="button" onClick={() => setSelected(new Set(results.map((t) => t.id)))}>
            {s.selectAllMatching}
          </button>
          <button type="button" onClick={() => setSelected(new Set())}>
            {s.clearSelection}
          </button>
          <span className={styles.spacer} />
          <button
            type="button"
            disabled={selected.size === 0}
            onClick={() => void completeMany([...selected], true)}
          >
            <CheckIcon /> {s.bulkComplete}
          </button>
          <button
            type="button"
            disabled={selected.size === 0}
            onClick={() => void planMany([...selected], true)}
          >
            <AddToTodayIcon size={16} /> {s.bulkPlan}
          </button>
          <button
            type="button"
            disabled={selected.size === 0}
            onClick={() => setMoveOpen(true)}
          >
            {s.bulkMove}
          </button>
          <button
            type="button"
            disabled={selected.size === 0}
            onClick={() => void archiveMany([...selected], true)}
          >
            <ArchiveIcon /> {s.bulkArchive}
          </button>
          <button
            type="button"
            className={styles.bulkDanger}
            disabled={selected.size === 0}
            onClick={() => setDeleteOpen(true)}
          >
            <TrashIcon /> {s.bulkDelete}
          </button>
        </div>
      )}

      <div
        role="tabpanel"
        id={`library-panel-${library.mode}`}
        aria-labelledby={`library-tab-${library.mode}`}
      >
      {library.mode === 'calendar' ? (
        <CalendarView tasks={results} projectName={projectName} />
      ) : dayResults.length === 0 ? (
        <div className={styles.empty}>
          <div className={styles.emptyMark} aria-hidden>
            <InboxIcon />
          </div>
          <b>{tasks.length === 0 ? s.emptyLibrary : s.noMatches}</b>
          {tasks.length === 0 ? s.emptyLibraryHint : s.noMatchesHint}
          <div>
            {library.searchQuery ||
            library.filter !== 'active' ||
            library.projectFilter.kind !== 'all' ||
            library.dayFilter ? (
              <button
                type="button"
                className={styles.clearBtn}
                onClick={() =>
                  setLibrary({
                    searchQuery: '',
                    filter: 'active',
                    projectFilter: { kind: 'all' },
                    dayFilter: null,
                  })
                }
              >
                {s.clearFilters}
              </button>
            ) : null}
          </div>
        </div>
      ) : grouped && visibleGroups ? (
        <LayoutGroup>
          <div data-task-list>
          {visibleGroups.map(([project, items, total], groupIndex) => (
            <section key={project ? `project:${project}` : 'ungrouped'} className={styles.group} aria-label={project || s.unassigned}>
              {project ? (
                <button
                  type="button"
                  className={`${styles.groupHead} ${styles.groupHeadBtn}`}
                  title={s.openProject}
                  onClick={() =>
                    setLibrary({
                      projectFilter: { kind: 'project', name: project },
                    })
                  }
                >
                  <i
                    className={styles.pdot}
                    style={{ background: projectColor(project, projectColors[project]) }}
                  />
                  <h2>{project}</h2>
                  <GroupCount total={total} />
                </button>
              ) : (
                <div className={styles.groupHead}>
                  <h2>{s.unassigned}</h2>
                  <span>{formatTaskCount(language, total)}</span>
                </div>
              )}
              {items.map((t, index) => renderRow(t, groupIndex === 0 && index === 0, groupIndex * 3 + index))}
            </section>
          ))}
          </div>
        </LayoutGroup>
      ) : manualDrag ? (
        <div data-task-list>
        <Reorder.Group
          axis="y"
          values={visible.map((t) => t.id)}
          onReorder={(ids) => void reorder(ids as number[])}
          as="div"
        >
          {visible.map((t, index) => (
            <DraggableRow
              key={t.id}
              task={t}
              index={index}
              total={visible.length}
              onMove={moveByKeyboard}
            >
              {renderRow(t, index === 0, index)}
            </DraggableRow>
          ))}
        </Reorder.Group>
        </div>
      ) : (
        <LayoutGroup>
          <div data-task-list>{visible.map((t, index) => renderRow(t, index === 0, index))}</div>
        </LayoutGroup>
      )}
      </div>
      <div className="sr-only" role="status" aria-live="polite">
        {reorderAnnouncement}
      </div>

      {library.mode === 'list' && dayResults.length > shown && (
        <button type="button" className={styles.loadMore} onClick={() => setShown((n) => n + PAGE)}>
          {s.loadMore} · {formatNumber(language, shown)}/{formatNumber(language, dayResults.length)}
        </button>
      )}

      <div className={styles.captureWrap}>
        <CaptureBar focusToday={false} defaultProject={projectName ?? undefined} previewAbove />
      </div>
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
              {renameError && <p className={styles.renameError}>{s.projectExists}</p>}
            </div>
            <div className={sheet.foot}>
              <button type="button" className={sheet.btn} onClick={() => setRenameOpen(false)}>
                {s.cancel}
              </button>
              <button
                type="button"
                className={`${sheet.btn} ${sheet.btnPrimary}`}
                disabled={!nextName.trim() || !projectName}
                onClick={async () => {
                  if (!projectName) return;
                  const next = nextName.trim().replace(/\s+/g, ' ');
                  if (next === projectName) {
                    setRenameOpen(false);
                    return;
                  }
                  const result = await renameProject(projectName, next);
                  if (result === 'exists') {
                    setRenameError(true);
                    return;
                  }
                  setRenameOpen(false);
                  if (result === 'ok') {
                    setLibrary({ projectFilter: { kind: 'project', name: next } });
                  }
                }}
              >
                {s.confirm}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={moveOpen} onOpenChange={setMoveOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className={sheet.overlay} />
          <Dialog.Content className={sheet.sheet} aria-describedby={undefined}>
            <div className={sheet.grabber} aria-hidden />
            <div className={sheet.head}>
              <Dialog.Title asChild>
                <h2>{s.moveToProject}</h2>
              </Dialog.Title>
            </div>
            <div className={sheet.body}>
              <input
                className={styles.dialogInput}
                value={moveName}
                placeholder={s.moveProjectPlaceholder}
                aria-label={s.moveToProject}
                list="move-projects"
                /* eslint-disable-next-line jsx-a11y/no-autofocus -- move-project dialog opened by the user */
                autoFocus
                onChange={(e) => setMoveName(e.target.value)}
              />
              <datalist id="move-projects">
                {projects.map((p) => (
                  <option key={p.name} value={p.name} />
                ))}
              </datalist>
            </div>
            <div className={sheet.foot}>
              <button type="button" className={sheet.btn} onClick={() => setMoveOpen(false)}>
                {s.cancel}
              </button>
              <button
                type="button"
                className={`${sheet.btn} ${sheet.btnPrimary}`}
                disabled={!moveName.trim()}
                onClick={() => {
                  void moveMany([...selected], moveName.trim().replace(/\s+/g, ' '));
                  setMoveOpen(false);
                  setMoveName('');
                }}
              >
                {s.confirm}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={deleteOpen} onOpenChange={setDeleteOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className={sheet.overlay} />
          <Dialog.Content className={sheet.sheet} aria-describedby={undefined}>
            <div className={sheet.grabber} aria-hidden />
            <div className={sheet.head}>
              <Dialog.Title asChild>
                <h2>{s.deleteConfirmTitle}</h2>
              </Dialog.Title>
            </div>
            <div className={sheet.body}>
              <p className={styles.dialogBody}>
                {formatTaskCount(language, selected.size)} · {s.deleteConfirmBody}
              </p>
            </div>
            <div className={sheet.foot}>
              {/* eslint-disable-next-line jsx-a11y/no-autofocus -- cancel is the safe default in this confirm dialog */}
              <button type="button" className={sheet.btn} autoFocus onClick={() => setDeleteOpen(false)}>
                {s.cancel}
              </button>
              <button
                type="button"
                className={`${sheet.btn} ${sheet.btnDanger}`}
                onClick={() => {
                  void deleteMany([...selected]);
                  setSelected(new Set());
                  setDeleteOpen(false);
                }}
              >
                {s.delete}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </main>
  );
}
