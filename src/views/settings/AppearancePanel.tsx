import type { Language } from '../../i18n/ui';
import type { ThemePreference } from '../../store/theme';
import { SelectField } from '../../components/Pickers';
import styles from '../SettingsView.module.css';
import type { SettingsState } from './useSettingsState';

/** Settings "appearance" tab markup; state lives in useSettingsState. */
export function AppearancePanel({ ctx }: { ctx: SettingsState }) {
  const {
    s, language, unavailable, store, themePreference, setThemePreference, accent,
  } = ctx;
  return (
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
        ]}
        onChange={(next) => setThemePreference(next as ThemePreference)}
      />
    </div>
    <div className={styles.row}>
      <span>{s.accent}</span>
      <label className={styles.accentChoice}>
        <input
          type="radio"
          name="accent"
          value="pine"
          checked={accent === 'pine'}
          onChange={() => store.getState().setAccent('pine')}
        />
        <i aria-hidden />
        {s.accentPine}
      </label>
    </div>
  </div>
  );
}
