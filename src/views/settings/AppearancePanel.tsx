import type { Language } from '../../i18n/ui';
import type { ThemePreference } from '../../store/theme';
import { SelectField } from '../../components/Pickers';
import styles from '../SettingsView.module.css';
import type { SettingsState } from './useSettingsState';
import { useUiStore } from '../../store/ui';

/** Accent swatches show each accent's light-scheme color. */
const ACCENTS = [
  { value: 'pine', labelKey: 'accentPine', swatch: 'linear-gradient(180deg, #276c58, #1c5243)' },
  { value: 'amber', labelKey: 'accentAmber', swatch: 'linear-gradient(180deg, #a85408, #8a3f00)' },
  { value: 'indigo', labelKey: 'accentIndigo', swatch: 'linear-gradient(180deg, #4a56a8, #38448c)' },
  { value: 'rose', labelKey: 'accentRose', swatch: 'linear-gradient(180deg, #b23a5a, #962a47)' },
  { value: 'slate', labelKey: 'accentSlate', swatch: 'linear-gradient(180deg, #52657c, #3f5064)' },
] as const;

/** Settings "appearance" tab markup; state lives in useSettingsState. */
export function AppearancePanel({ ctx }: { ctx: SettingsState }) {
  const setOnboardingOpen = useUiStore((st) => st.setOnboardingOpen);
  const {
    s, language, unavailable, store, themePreference, setThemePreference, accent,
  } = ctx;
  return (
  <>
    <div className={styles.group}>
    <div className={styles.row}>
      <span>{s.language}</span>
      <SelectField
        label={s.language}
        variant="value"
        value={language}
        disabled={unavailable}
        options={[
          { value: 'zh-CN', label: '简体中文' },
          { value: 'en', label: 'English' },
        ]}
        onChange={(next) => void store.getState().setLanguage(next as Language)}
      />
    </div>
    </div>
    <h2 className={styles.sectionTitle}>{s.appearance}</h2>
    <div className={styles.group}>
    <div className={styles.row}>
      <span>{s.theme}</span>
      <SelectField
        label={s.theme}
        variant="value"
        value={themePreference}
        options={[
          { value: 'system', label: s.themeSystem },
          { value: 'light', label: s.themeLight },
          { value: 'dark', label: s.themeDark },
          { value: 'paper', label: s.themePaper },
          { value: 'night', label: s.themeNight },
          { value: 'contrast', label: s.themeContrast },
        ]}
        onChange={(next) => setThemePreference(next as ThemePreference)}
      />
    </div>
    <div className={styles.row}>
      <span>{s.accent}</span>
      <div className={styles.accentGroup} role="radiogroup" aria-label={s.accent}>
        {ACCENTS.map((option) => (
          <label key={option.value} className={styles.accentChoice}>
            <input
              type="radio"
              name="accent"
              value={option.value}
              checked={accent === option.value}
              onChange={() => store.getState().setAccent(option.value)}
            />
            <i aria-hidden style={{ background: option.swatch }} />
            {s[option.labelKey]}
          </label>
        ))}
      </div>
    </div>
    </div>
    <div className={styles.group}>
      <button
        type="button"
        className={styles.actionRow}
        onClick={() => setOnboardingOpen(true)}
      >
        {s.onboardingReplay}
      </button>
    </div>
  </>
  );
}
