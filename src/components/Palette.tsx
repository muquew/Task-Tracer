import { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useTaskStore } from '../store/tasks';
import { isActive, isOverdue, localDateKey, projectColor, summarizeProjects } from '../store/selectors';
import { useUiStore } from '../store/ui';
import { useProjectColorStore } from '../store/project-colors';
import { nextDeadlineToday } from '../domain/planning';
import { formatNumber, formatShortDate, formatTaskCount, useLanguageStore, useStrings } from '../i18n/ui';
import {
  ArchiveIcon,
  InboxIcon,
  SlidersIcon,
  PlusIcon,
  SearchIcon,
  XIcon,
  AddToTodayIcon,
  FocusIcon,
  TodayIcon,
} from './icons';
import styles from './Palette.module.css';
import { shortcutLabel } from '../shortcuts';

interface Item {
  key: string;
  group: string;
  label: string;
  hint?: string | undefined;
  icon: React.ReactNode;
  run: () => void;
}

export function Palette() {
  const s = useStrings();
  const language = useLanguageStore((st) => st.language);
  const open = useUiStore((st) => st.paletteOpen);
  const setOpen = useUiStore((st) => st.setPaletteOpen);
  const navigate = useUiStore((st) => st.navigate);
  const openEditor = useUiStore((st) => st.openEditor);
  const tasks = useTaskStore((st) => st.tasks);
  const planMany = useTaskStore((st) => st.planMany);
  const exportBackup = useTaskStore((st) => st.exportBackup);
  const openSettings = useUiStore((st) => st.openSettings);
  const setChooseOpen = useUiStore((st) => st.setChooseOpen);
  const setFocusTask = useUiStore((st) => st.setFocusTask);
  const projectColors = useProjectColorStore((st) => st.colors);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setIndex(0);
    }
  }, [open]);

  const items = useMemo<Item[]>(() => {
    // Closed overlay: no item computation on every task change.
    if (!open) return [];
    const q = query.trim().toLowerCase();
    const match = (text: string) => !q || text.toLowerCase().includes(q);
    const close = () => setOpen(false);
    const now = new Date();
    const taskItems: Item[] = tasks
      .filter((t) => isActive(t) && match(`${t.name} ${t.project} ${t.tags.join(' ')}`))
      .sort((a, b) => {
        const over = Number(isOverdue(b, now)) - Number(isOverdue(a, now));
        if (over !== 0) return over;
        return (a.dueAt ?? '9999').localeCompare(b.dueAt ?? '9999') || a.order - b.order;
      })
      .slice(0, 5)
      .map((t) => ({
        key: `task-${t.id}`,
        group: s.paletteTasks,
        label: t.name,
        hint:
          [
            isOverdue(t, now) ? s.overdueBy : undefined,
            t.project,
            t.dueLocalDate ? formatShortDate(language, t.dueLocalDate) : undefined,
          ]
            .filter(Boolean)
            .join(' · ') || undefined,
        icon: (
          <span
            className={styles.ring}
            style={{
              borderColor: t.project
                ? projectColor(t.project, projectColors[t.project])
                : 'var(--ink3)',
            }}
          />
        ),
        run: () => {
          close();
          openEditor(t.id);
        },
      }));
    const projectItems: Item[] = summarizeProjects(tasks)
      .filter((p) => match(p.name))
      .slice(0, 4)
      .map((p) => ({
        key: `proj-${p.name}`,
        group: s.paletteProjects,
        label: p.name,
        hint: formatTaskCount(language, p.activeCount),
        icon: (
          <span className={styles.dot} style={{ background: projectColor(p.name, projectColors[p.name]) }} />
        ),
        run: () => {
          close();
          navigate({ kind: 'project', name: p.name });
        },
      }));
    const todayKey = localDateKey(now);
    const focusCandidate =
      nextDeadlineToday(tasks, todayKey, now.getTime()) ??
      tasks
        .filter((t) => isActive(t) && t.focusDate === todayKey)
        .sort((a, b) => a.order - b.order)[0];
    const firstTaskItem = taskItems[0];
    const commands: Item[] = [
      {
        key: 'cmd-new',
        hint: shortcutLabel('newToday'),
        group: s.paletteCommands,
        label: q ? `${s.cmdNewTask}「${query.trim()}」` : s.cmdNewTask,
        icon: <PlusIcon />,
        run: () => {
          close();
          openEditor('new', { focusDate: localDateKey(new Date()), ...(q ? { name: query.trim() } : {}) });
        },
      },
      {
        key: 'cmd-choose',
        group: s.paletteCommands,
        label: s.chooseTasks,
        icon: <AddToTodayIcon size={16} />,
        run: () => {
          close();
          navigate({ kind: 'today' });
          setChooseOpen(true);
        },
      },
      ...(focusCandidate
        ? [
            {
              key: 'cmd-focus',
              group: s.paletteCommands,
              label: s.cmdFocusNamed.replace('{name}', focusCandidate.name),
              hint: shortcutLabel('rowFocus'),
              icon: <FocusIcon size={16} />,
              run: () => {
                close();
                setFocusTask(focusCandidate.id);
              },
            } satisfies Item,
          ]
        : []),
      ...(firstTaskItem &&
      tasks.find((t) => t.id === Number(firstTaskItem.key.slice(5)))?.focusDate !== todayKey
        ? [
            {
              key: 'cmd-plan',
              group: s.paletteCommands,
              label: s.cmdAddNamed.replace('{name}', firstTaskItem.label),
              icon: <AddToTodayIcon size={16} />,
              run: () => {
                const first = firstTaskItem;
                close();
                if (first) void planMany([Number(first.key.slice(5))], true);
              },
            } satisfies Item,
          ]
        : []),
      {
        key: 'cmd-export',
        group: s.paletteCommands,
        label: s.cmdExportBackup,
        hint: 'JSON',
        icon: <ArchiveIcon />,
        run: () => {
          close();
          void exportBackup();
        },
      },
      {
        key: 'cmd-settings',
        hint: shortcutLabel('settings'),
        group: s.paletteCommands,
        label: s.settingsShort,
        icon: <SlidersIcon />,
        run: () => {
          close();
          openSettings();
        },
      },
      {
        key: 'cmd-today',
        hint: shortcutLabel('goToday'),
        group: s.paletteCommands,
        label: s.cmdGoToday,
        icon: <TodayIcon size={16} />,
        run: () => {
          close();
          navigate({ kind: 'today' });
        },
      },
      {
        key: 'cmd-library',
        hint: shortcutLabel('goLibrary'),
        group: s.paletteCommands,
        label: s.cmdGoLibrary,
        icon: <InboxIcon />,
        run: () => {
          close();
          navigate({ kind: 'library' });
        },
      },
    ].filter((c) => match(c.label) || (c.hint ? match(c.hint) : false) || c.key === 'cmd-new');
    return [...taskItems, ...projectItems, ...commands];
  }, [
    open,
    query,
    tasks,
    s,
    language,
    navigate,
    openEditor,
    planMany,
    exportBackup,
    openSettings,
    setOpen,
    setChooseOpen,
    setFocusTask,
    projectColors,
  ]);

  useEffect(() => {
    setIndex(0);
  }, [query]);

  const groups = useMemo(() => {
    const out: { name: string; items: { item: Item; flatIndex: number }[] }[] = [];
    items.forEach((item, flatIndex) => {
      const g = out.find((x) => x.name === item.group);
      if (g) g.items.push({ item, flatIndex });
      else out.push({ name: item.group, items: [{ item, flatIndex }] });
    });
    return out;
  }, [items]);

  const activeItem = items[index];
  const announcement =
    items.length === 0
      ? s.noMatches
      : items.length === 1
        ? s.paletteResultsOne
        : s.paletteResultsOther.replace('{count}', formatNumber(language, items.length));

  // aria-activedescendant keeps DOM focus on the input, so scroll
  // the active option into view manually as it moves.
  useEffect(() => {
    if (!open) return;
    document
      .getElementById(`palette-option-${index}`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [open, index]);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content className={styles.palette} aria-describedby={undefined}>
          <Dialog.Title className={styles.srOnly}>{s.commandPalette}</Dialog.Title>
          <div className={styles.inputRow}>
            <SearchIcon />
            <input
              /* eslint-disable-next-line jsx-a11y/no-autofocus -- command palette opened by the user; input is the point */
              autoFocus
              value={query}
              placeholder={s.palettePlaceholder}
              aria-label={s.palettePlaceholder}
              role="combobox"
              aria-expanded="true"
              aria-controls="palette-listbox"
              aria-autocomplete="list"
              aria-activedescendant={
                activeItem ? `palette-option-${index}` : undefined
              }
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setIndex((i) => Math.min(items.length - 1, i + 1));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setIndex((i) => Math.max(0, i - 1));
                } else if (e.key === 'Home') {
                  e.preventDefault();
                  setIndex(0);
                } else if (e.key === 'End') {
                  e.preventDefault();
                  setIndex(Math.max(0, items.length - 1));
                } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  items[index]?.run();
                }
              }}
            />
            <button
              type="button"
              className={styles.paletteClose}
              aria-label={s.close}
              onClick={() => setOpen(false)}
            >
              <XIcon />
            </button>
          </div>
          <div
            className={styles.list}
            ref={listRef}
            id="palette-listbox"
            role="listbox"
            aria-label={s.paletteCommands}
          >
            {groups.map((g) => (
              <div key={g.name} role="group" aria-label={g.name}>
                <div className={styles.groupLabel} aria-hidden="true">
                  {g.name}
                </div>
                {g.items.map(({ item, flatIndex }) => (
                  // Options are not focusable in the combobox pattern:
                  // focus stays on the input and aria-activedescendant
                  // points here. Mouse users still click/hover.
                  // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus -- combobox pattern above; keyboard runs through the input
                  <div
                    key={item.key}
                    id={`palette-option-${flatIndex}`}
                    role="option"
                    aria-selected={flatIndex === index}
                    className={`${styles.item} ${flatIndex === index ? styles.itemActive : ''}`}
                    onMouseEnter={() => setIndex(flatIndex)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => item.run()}
                  >
                    <span className={styles.itemIcon}>{item.icon}</span>
                    <span className={styles.itemLabel}>{item.label}</span>
                    {item.hint && <span className={styles.itemHint}>{item.hint}</span>}
                  </div>
                ))}
              </div>
            ))}
            {items.length === 0 && (
              <div className={styles.empty} role="option" aria-selected="false" aria-disabled="true">
                {s.noMatches}
              </div>
            )}
          </div>
          <div className="sr-only" role="status" aria-live="polite">
            {announcement}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
