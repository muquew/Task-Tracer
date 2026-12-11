import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useStrings } from '../i18n/ui';
import { writeLocal } from '../local-storage';
import { useUiStore } from '../store/ui';
import { AddToTodayIcon, FocusIcon, PlusIcon } from './icons';
import styles from './Onboarding.module.css';

export const ONBOARDING_KEY = 'onboarding-done';

/**
 * Three-step light intro: capture → pick for today → focus.
 * One line per step, skippable, shown once (persisted), replayable
 * from Help and Settings > Appearance.
 */
export function Onboarding() {
  const s = useStrings();
  const open = useUiStore((st) => st.onboardingOpen);
  const setOpen = useUiStore((st) => st.setOnboardingOpen);
  const [step, setStep] = useState(0);

  const steps = [
    { icon: <PlusIcon size={24} />, title: s.quickCapture, line: s.onboardingCapture },
    { icon: <AddToTodayIcon size={24} />, title: s.chooseTasks, line: s.onboardingPick },
    { icon: <FocusIcon size={24} />, title: s.startFocus, line: s.onboardingFocus },
  ];
  const current = steps[step] ?? steps[0]!;

  const finish = () => {
    writeLocal(ONBOARDING_KEY, '1');
    setOpen(false);
    setStep(0);
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) finish();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content className={styles.card} aria-describedby={undefined}>
          <div className={styles.icon}>{current.icon}</div>
          <Dialog.Title className={styles.title}>{current.title}</Dialog.Title>
          <p className={styles.line}>{current.line}</p>
          <div className={styles.dots} aria-hidden>
            {steps.map((_, i) => (
              <span key={i} className={i === step ? styles.dotOn : styles.dot} />
            ))}
          </div>
          <div className={styles.actions}>
            <button type="button" className={styles.skip} onClick={finish}>
              {s.onboardingSkip}
            </button>
            <button
              type="button"
              className={styles.next}
              onClick={() => (step < steps.length - 1 ? setStep(step + 1) : finish())}
            >
              {step < steps.length - 1 ? s.onboardingNext : s.onboardingDone}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
