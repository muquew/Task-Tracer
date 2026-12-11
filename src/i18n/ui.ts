import { create } from 'zustand';

/**
 * New-IA UI strings (zh + en). Legacy translation JSONs in this folder
 * cover editor/settings vocabulary and get wired in later milestones;
 * language persistence lives in the IndexedDB `language` config key
 * (as in v5.3.0) once the data layer lands.
 */
export type Language = 'zh-CN' | 'en';

const zh = {
  appTagline: '本地优先 · 离线可用',
  today: '今天',
  library: '任务库',
  projects: '项目',
  savedViews: '保存视图',
  settingsData: '设置与数据',
  settingsShort: '设置',
  darkMode: '深色模式',
  lightMode: '浅色模式',
  overdue: '逾期',
  dueThisWeek: '本周截止',
  noDeadline: '无截止日期',
  backedUp: '已备份',
  notBackedUp: '尚未备份',
  capturePlaceholder: '添加任务… 明天 10:00 开会 #标签 /项目',
  quickCapture: '快速捕获',
  morning: '上午',
  afternoon: '下午',
  evening: '晚上',
  tomorrowPreview: '明天预告',
  nextUp: '下一件',
  todayBrief: '今日简报',
  needsAttention: '需要处理',
  completed: '已完成',
  inProgress: '进行中',
  weekCompleted: '本周完成',
  tasksUnit: '件',
  emptyToday: '今天还没有安排',
  emptyTodayHint: '在上方输入，或从任务库挑选',
  loading: '载入中…',
  storageUnavailable: '存储不可用',
  seedDevData: '导入示例数据（开发）',
  weekday: ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'],
  weekShort: ['日', '一', '二', '三', '四', '五', '六'],
} as const;

export type UiStrings = {
  [K in keyof typeof zh]: (typeof zh)[K] extends readonly string[] ? readonly string[] : string;
};

const en: UiStrings = {
  appTagline: 'Local-first · Works offline',
  today: 'Today',
  library: 'Library',
  projects: 'Projects',
  savedViews: 'Saved views',
  settingsData: 'Settings & data',
  settingsShort: 'Settings',
  darkMode: 'Dark mode',
  lightMode: 'Light mode',
  overdue: 'Overdue',
  dueThisWeek: 'Due this week',
  noDeadline: 'No deadline',
  backedUp: 'Backed up',
  notBackedUp: 'Not backed up yet',
  capturePlaceholder: 'Add a task… tomorrow 10:00 meeting #tag /Project',
  quickCapture: 'Quick capture',
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  tomorrowPreview: 'Tomorrow',
  nextUp: 'Next up',
  todayBrief: "Today's brief",
  needsAttention: 'Needs attention',
  completed: 'Done',
  inProgress: 'In progress',
  weekCompleted: 'Done this week',
  tasksUnit: '',
  emptyToday: 'Nothing planned for today',
  emptyTodayHint: 'Type above, or pick from the library',
  loading: 'Loading…',
  storageUnavailable: 'Storage unavailable',
  seedDevData: 'Import sample data (dev)',
  weekday: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  weekShort: ['S', 'M', 'T', 'W', 'T', 'F', 'S'],
};

interface LanguageState {
  language: Language;
  setLanguage: (language: Language) => void;
}

export const useLanguageStore = create<LanguageState>((set) => ({
  language: navigator.language.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en',
  setLanguage: (language) => set({ language }),
}));

export function useStrings(): UiStrings {
  const language = useLanguageStore((s) => s.language);
  return language === 'zh-CN' ? zh : en;
}
