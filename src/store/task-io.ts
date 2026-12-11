import type { Task } from '../data/types';
import { useLanguageStore } from '../i18n/ui';

/**
 * Browser-side IO helpers for the task store: file download, backup
 * file notes, session preferences, and the task-set diff used by
 * commit(). No store state lives here.
 */

export function downloadText(fileName: string, text: string, type = 'application/json') {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function backupNotes(
  mode: 'backup' | 'emergency-backup' | 'pre-import-backup',
): string[] {
  const zh = useLanguageStore.getState().language === 'zh-CN';
  const notes = zh
    ? [
        '备份 2.4 包含完整性校验和、导出 ID、本地截止日期、精确提醒时刻、任务、子任务、项目、标签、高级重复规则、完成日期、归档状态与今日计划。',
        '导入器读取 tasks 数组；旧导出文件仍可通过兼容规则导入。',
      ]
    : [
        'Backup 2.4 includes an integrity checksum, export ID, local due dates, exact reminder instants, tasks, subtasks, projects, tags, advanced repeat rules, completion dates, archive state, and today’s plan.',
        'The importer reads the tasks array; older export files remain importable through compatibility rules.',
      ];
  if (mode === 'emergency-backup') {
    notes.push(
      zh
        ? '此文件由存储不可用模式下的内存快照创建。请尽快恢复浏览器存储并导入。'
        : 'This file was created from an in-memory snapshot in protected storage-unavailable mode. Restore browser storage and import it as soon as practical.',
    );
  }
  return notes;
}

export function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeLocal(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* session-only preference */
  }
}

export function diffTasks(before: readonly Task[], after: readonly Task[]) {
  const beforeById = new Map(before.map((t) => [t.id, t]));
  const afterIds = new Set(after.map((t) => t.id));
  const put = after.filter((t) => {
    const prev = beforeById.get(t.id);
    return !prev || JSON.stringify(prev) !== JSON.stringify(t);
  });
  const deleteIds = before.filter((t) => !afterIds.has(t.id)).map((t) => t.id);
  return { put, deleteIds };
}

/** All task + subtask ids currently in use (id minting must avoid both). */
export function usedTaskIds(tasks: readonly Task[]): Set<number> {
  const used = new Set<number>();
  for (const task of tasks) {
    used.add(task.id);
    for (const subtask of task.subtasks) used.add(subtask.id);
  }
  return used;
}
