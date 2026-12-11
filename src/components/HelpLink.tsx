import { useStrings } from '../i18n/ui';
import { useUiStore, type HelpAnchor } from '../store/ui';
import { InfoIcon } from './icons';
import styles from './HelpLink.module.css';

/**
 * Title-side info icon (clean-page rule): a block that truly needs
 * explaining links to its Help chapter instead of carrying a
 * sentence of small print.
 */
export function HelpLink({ anchor, label }: { anchor: HelpAnchor; label: string }) {
  const s = useStrings();
  const openHelp = useUiStore((st) => st.openHelp);
  return (
    <button
      type="button"
      className={styles.link}
      aria-label={`${s.help}: ${label}`}
      title={`${s.help}: ${label}`}
      onClick={() => openHelp(anchor)}
    >
      <InfoIcon size={16} />
    </button>
  );
}
