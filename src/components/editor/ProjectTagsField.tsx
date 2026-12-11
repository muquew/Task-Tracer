import type { Dispatch, SetStateAction } from 'react';
import type { Task } from '../../domain/types';
import type { Draft } from '../editor-draft';
import { parseTagsInput } from '../../domain/task-input';
import type { ProjectSummary } from '../../store/selectors';
import { useProjectColor } from '../../store/project-colors';
import type { UiStrings } from '../../i18n/ui';
import styles from '../Editor.module.css';

/**
 * Project + tags fields with tag suggestions. Tag-open/index state
 * stays in Editor (it persists across close/reopen there), passed in.
 */
export function ProjectTagsField({
  s, draft, set, tasks, projects, tagOpen, setTagOpen, tagIndex, setTagIndex,
}: {
  s: UiStrings;
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  tasks: Task[];
  projects: ProjectSummary[];
  tagOpen: boolean;
  setTagOpen: Dispatch<SetStateAction<boolean>>;
  tagIndex: number;
  setTagIndex: Dispatch<SetStateAction<number>>;
}) {
  const projectDot = useProjectColor(draft.project);
  const existingTags = [...new Set(tasks.flatMap((task) => task.tags))].sort((a, b) =>
    a.localeCompare(b),
  );
  const tagSegment = (() => {
    const value = draft.tagsInput;
    let start = 0;
    let quoted = false;
    for (let i = 0; i < value.length; i++) {
      if (value[i] === '"') {
        if (quoted && value[i + 1] === '"') i++;
        else quoted = !quoted;
      } else if (value[i] === ',' && !quoted) start = i + 1;
    }
    return { start, text: value.slice(start).trim().replace(/^#/, '').replace(/^"|"$/g, '') };
  })();
  const chosenTags = new Set(parseTagsInput(draft.tagsInput).map((tag) => tag.toLowerCase()));
  const tagSuggestions = existingTags.filter(
    (tag) =>
      !chosenTags.has(tag.toLowerCase()) &&
      (tagSegment.text === '' ||
        tag.toLowerCase().includes(tagSegment.text.toLowerCase())),
  );
  const insertTag = (tag: string) => {
    const before = draft.tagsInput.slice(0, tagSegment.start);
    const quoted = /[",\s]/.test(tag) ? `"${tag.replace(/"/g, '""')}"` : tag;
    set({ tagsInput: `${before}${before && !before.endsWith(' ') ? ' ' : ''}${quoted}, ` });
    setTagIndex(-1);
    setTagOpen(true);
  };

  return (
  <div className={styles.grid}>
    <label className={styles.field}>
      <span>{s.project}</span>
      <span className={styles.projectField}>
        {draft.project && (
          <i className={styles.pdot} style={{ background: projectDot }} />
        )}
        <input
          value={draft.project}
          list="editor-projects"
          placeholder={s.unassigned}
          onChange={(e) => set({ project: e.target.value })}
        />
        <datalist id="editor-projects">
          {projects.map((p) => (
            <option key={p.name} value={p.name} />
          ))}
        </datalist>
      </span>
    </label>
    <label className={`${styles.field} ${styles.tagField}`}>
      <span>{s.tags}</span>
      <input
        value={draft.tagsInput}
        placeholder={s.tagsPlaceholder}
        role="combobox"
        aria-expanded={tagOpen && tagSuggestions.length > 0}
        aria-controls="editor-tag-suggestions"
        aria-activedescendant={
          tagIndex >= 0 ? `editor-tag-option-${tagIndex}` : undefined
        }
        autoComplete="off"
        onFocus={() => setTagOpen(true)}
        onBlur={() => window.setTimeout(() => setTagOpen(false), 120)}
        onChange={(e) => {
          set({ tagsInput: e.target.value });
          setTagOpen(true);
          setTagIndex(-1);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          if (e.key === 'ArrowDown' && tagSuggestions.length > 0) {
            e.preventDefault();
            setTagOpen(true);
            setTagIndex((i) => (i + 1) % tagSuggestions.length);
          } else if (e.key === 'ArrowUp' && tagSuggestions.length > 0) {
            e.preventDefault();
            setTagOpen(true);
            setTagIndex(
              (i) => (i - 1 + tagSuggestions.length) % tagSuggestions.length,
            );
          } else if (e.key === 'Enter' && tagOpen && tagIndex >= 0) {
            e.preventDefault();
            const tag = tagSuggestions[tagIndex];
            if (tag) insertTag(tag);
          } else if (e.key === 'Escape' && tagOpen) {
            e.preventDefault();
            e.stopPropagation();
            setTagOpen(false);
            setTagIndex(-1);
          } else if (e.key === 'Tab') {
            setTagOpen(false);
            setTagIndex(-1);
          }
        }}
      />
      {tagOpen && tagSuggestions.length > 0 && (
        <span
          className={styles.tagSuggestions}
          id="editor-tag-suggestions"
          role="listbox"
          aria-label={s.tagSuggestions}
        >
          {tagSuggestions.map((tag, index) => (
            <button
              key={tag}
              type="button"
              id={`editor-tag-option-${index}`}
              role="option"
              aria-selected={index === tagIndex}
              className={index === tagIndex ? styles.tagOptionActive : ''}
              onMouseDown={(e) => {
                e.preventDefault();
                insertTag(tag);
              }}
            >
              #{tag}
            </button>
          ))}
        </span>
      )}
    </label>
  </div>
  );
}
