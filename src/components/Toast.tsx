import { AnimatePresence, m as motion } from 'motion/react';
import { useToastStore } from '../store/toast';
import { useLanguageStore, stringsFor } from '../i18n/ui';
import { AlertIcon, CheckIcon, XIcon } from './icons';
import { springPlayful } from '../motion-tokens';
import styles from './Toast.module.css';

export function ToastHost() {
  const toast = useToastStore((st) => st.toast);
  const dismiss = useToastStore((st) => st.dismiss);
  const pause = useToastStore((st) => st.pause);
  const resume = useToastStore((st) => st.resume);
  const language = useLanguageStore((st) => st.language);

  return (
    <AnimatePresence mode="wait">
        {toast && (
          <motion.div
            key={toast.id}
            className={`${styles.toast} ${toast.tone === 'error' ? styles.error : ''}`}
            initial={{ opacity: 0, y: 22, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.97, transition: { duration: 0.16 } }}
            transition={springPlayful}
            onMouseEnter={pause}
            onMouseLeave={resume}
            onFocus={pause}
            onBlur={resume}
          >
            <span className={styles.mark} aria-hidden>
              {toast.tone === 'error' ? <AlertIcon /> : <CheckIcon />}
            </span>
            <span className={styles.message} role="status" aria-live="polite" aria-atomic="true">{toast.message}</span>
            {toast.actionLabel && (
              <button
                type="button"
                className={styles.action}
                onClick={() => {
                  toast.onAction?.();
                  dismiss();
                }}
              >
                {toast.actionLabel}
              </button>
            )}
            <span
              className={styles.progress}
              aria-hidden
              style={{ animationDuration: toast.actionLabel ? '6.5s' : '3s' }}
            />
            <button
              type="button"
              className={styles.close}
              aria-label={stringsFor(language).close}
              onClick={dismiss}
            >
              <XIcon />
            </button>
          </motion.div>
        )}
    </AnimatePresence>
  );
}
