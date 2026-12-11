import { formatNumber, type Language } from '../../i18n/ui';
import styles from '../SettingsView.module.css';

/** Small shared controls for the settings tabs. */

export function formatBytes(bytes: number | null, language: Language): string {
  if (bytes === null) return '—';
  const scaled = (value: number) =>
    formatNumber(language, value, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
  if (bytes < 1024) return `${formatNumber(language, bytes)} B`;
  if (bytes < 1024 * 1024) return `${scaled(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${scaled(bytes / 1024 / 1024)} MB`;
  return `${scaled(bytes / 1024 / 1024 / 1024)} GB`;
}

export function Switch({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`${styles.switch} ${checked ? styles.switchOn : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}
