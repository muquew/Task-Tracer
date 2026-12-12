import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useStrings } from '../i18n/ui';
import { writeLocal } from '../local-storage';
import { useUiStore } from '../store/ui';
import { AddToTodayIcon, FocusIcon, PlusIcon } from './icons';
import styles from './Onboarding.module.css';

export const ONBOARDING_KEY = 'onboarding-done';

interface Rect { x: number; y: number; w: number; h: number }

/**
 * Spotlight tour: capture → pick for today → focus. The page dims,
 * a rounded cutout rings the real control, and a tooltip bubble
 * explains it. Skippable, shown once (persisted), replayable from
 * Help and Settings.
 */
export function Onboarding() {
  const s = useStrings();
  const open = useUiStore((st) => st.onboardingOpen);
  const setOpen = useUiStore((st) => st.setOnboardingOpen);
  const navigate = useUiStore((st) => st.navigate);
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const [bubbleH, setBubbleH] = useState(190);

  // Focus needs a next-up task to ring; on an empty desk that step
  // would point at the wrong control, so it only joins when present.
  const hasFocus = open && !!document.querySelector('[data-tour="focus"]');
  const steps = [
    { tour: 'capture', icon: <PlusIcon size={20} />, title: s.quickCapture, line: s.onboardingCapture },
    { tour: 'choose', icon: <AddToTodayIcon size={20} />, title: s.chooseTasks, line: s.onboardingPick },
    ...(hasFocus
      ? [{ tour: 'focus', icon: <FocusIcon size={20} />, title: s.startFocus, line: s.onboardingFocus }]
      : []),
  ];
  const current = steps[step] ?? steps[0]!;

  const finish = useCallback(() => {
    writeLocal(ONBOARDING_KEY, '1');
    setOpen(false);
    setStep(0);
    setRect(null);
  }, [setOpen]);

  // Tour targets live on Today; replaying from Settings goes there.
  useEffect(() => {
    if (open) navigate({ kind: 'today' });
  }, [open, navigate]);

  const measure = useCallback(() => {
    const el = document.querySelector(`[data-tour="${current.tour}"]`) ?? document.querySelector('[data-tour="choose"]');
    if (!el) { setRect(null); return; }
    const r = el.getBoundingClientRect();
    const pad = 8;
    setRect({ x: r.left - pad, y: r.top - pad, w: r.width + pad * 2, h: r.height + pad * 2 });
  }, [current.tour]);

  useLayoutEffect(() => {
    if (!open) return;
    const el = document.querySelector(`[data-tour="${current.tour}"]`);
    if (el instanceof HTMLElement) el.style.scrollMarginTop = '16px';
    el?.scrollIntoView({ block: window.innerHeight < 560 ? 'start' : 'center', behavior: 'auto' });
    const h = bubbleRef.current?.offsetHeight; if (h) setBubbleH(h);
    const raf = requestAnimationFrame(measure);
    const onResize = () => { measure(); const h = bubbleRef.current?.offsetHeight; if (h) setBubbleH(h); };
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', measure, true);
    nextRef.current?.focus();
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, step, current.tour, measure]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish();
      if (e.key === 'Tab') {
        // Two controls only: keep focus inside the bubble.
        const focusables = document.querySelectorAll<HTMLElement>('[data-tour-bubble] button');
        const list = [...focusables];
        const idx = list.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        const next = e.shiftKey
          ? list[(idx - 1 + list.length) % list.length]
          : list[(idx + 1) % list.length];
        next?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, finish]);

  if (!open) return null;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const bubbleW = Math.min(320, vw - 32);
  let bubbleStyle: React.CSSProperties;
  if (rect) {
    const below = rect.y + rect.h + 14;
    const above = rect.y - 14 - bubbleH;
    const top = below + bubbleH <= vh - 16 ? below
      : above >= 16 ? above
      : Math.max(16, vh - bubbleH - 16);
    bubbleStyle = {
      width: bubbleW,
      left: Math.max(16, Math.min(rect.x, vw - bubbleW - 16)),
      top,
    };
  } else {
    bubbleStyle = { width: bubbleW, left: (vw - bubbleW) / 2, top: vh / 2 - 100 };
  }

  return (
    <div className={styles.root}>
      {rect ? (
        <div
          className={styles.spotlight}
          data-tour-spotlight
          style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
        />
      ) : (
        <div className={styles.dim} />
      )}
      <div
        ref={bubbleRef}
        className={styles.bubble}
        data-tour-bubble
        role="dialog"
        aria-modal="true"
        aria-label={current.title}
        style={bubbleStyle}
      >
        <div className={styles.head}>
          <span className={styles.icon}>{current.icon}</span>
          <h2 className={styles.title}>{current.title}</h2>
        </div>
        <p className={styles.line}>{current.line}</p>
        <div className={styles.footer}>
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
              ref={nextRef}
              type="button"
              className={styles.next}
              onClick={() => (step < steps.length - 1 ? setStep(step + 1) : finish())}
            >
              {step < steps.length - 1 ? s.onboardingNext : s.onboardingDone}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
