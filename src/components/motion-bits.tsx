import { useEffect, useRef, useState, type CSSProperties } from 'react';
import styles from './motion-bits.module.css';

/**
 * Small shared motion primitives: tweened numbers (counts that
 * visibly change instead of snapping) and sparkle bursts
 * (completion payoff). Both are transform/opacity only and honor
 * prefers-reduced-motion.
 */

export function AnimatedNumber({
  value,
  format,
  snap = false,
}: {
  value: number;
  format?: (n: number) => string;
  /**
   * Settle on the final value immediately, no tween. Used when
   * another element already announces the final state in the same
   * frame (all-done celebration banner vs. progress label): a
   * lagging tween would show two contradictory counts at once.
   */
  snap?: boolean;
}) {
  const [shown, setShown] = useState(value);
  const prev = useRef(value);
  useEffect(() => {
    const from = prev.current;
    prev.current = value;
    if (snap) {
      setShown(value);
      return;
    }
    if (from === value) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(value);
      return;
    }
    const start = performance.now();
    const duration = 480;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      // easeOutBack-lite: counts land with a whisper of overshoot
      // in pace, never in value (integers stay monotonic).
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(Math.round(from + (value - from) * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, snap]);
  // Render the final value in the very frame `snap` turns on, not
  // one effect later — that frame is when the banner appears.
  const display = snap ? value : shown;
  return <>{format ? format(display) : display}</>;
}

/**
 * Capture-flight coordination for count pops (#4 timing).
 *
 * A captured task increments sidebar/section counts at store
 * commit, but the pop that celebrates the increment should play
 * when the flight card lands, not while it is still airborne.
 * The count *value* always updates immediately (correctness);
 * only the pop animation is deferred.
 *
 * Protocol: CaptureBar calls noteCaptureStart() before the store
 * write (so the flag is already up when counts re-render — the
 * flight itself only launches two frames after commit), and the
 * flight settles exactly once via noteCaptureSettled() on landing
 * (or immediately for reduced-motion / dropped / failed captures).
 * useCountPopKey returns a remount key for the tt-count-pop span:
 * it tracks the value at once when no capture is in flight, and
 * holds the old key — value text still current, just no pop —
 * until the landing event when one is.
 */
export const FLIGHT_LANDED_EVENT = 'task-tracer:flight-landed';
let capturesInFlight = 0;

export function noteCaptureStart(): void {
  capturesInFlight += 1;
}

export function noteCaptureSettled(): void {
  capturesInFlight = Math.max(0, capturesInFlight - 1);
  window.dispatchEvent(new CustomEvent(FLIGHT_LANDED_EVENT));
}

export function useCountPopKey(value: number): number {
  const [popKey, setPopKey] = useState(value);
  const prev = useRef(value);
  const latest = useRef(value);
  latest.current = value;
  useEffect(() => {
    if (value === prev.current) return;
    const increased = value > prev.current;
    prev.current = value;
    // Only capture-driven increments wait for the landing;
    // completions/deletions pop immediately as before.
    if (!increased || capturesInFlight === 0) {
      setPopKey(value);
      return;
    }
    let done = false;
    const settle = () => {
      if (done) return;
      done = true;
      window.removeEventListener(FLIGHT_LANDED_EVENT, settle);
      window.clearTimeout(timer);
      // Pop with whatever the count is by landing time, never a
      // stale captured value.
      setPopKey(latest.current);
    };
    window.addEventListener(FLIGHT_LANDED_EVENT, settle);
    // Safety: a lost landing event must not suppress pops forever.
    const timer = window.setTimeout(settle, 1600);
    return () => {
      done = true;
      window.removeEventListener(FLIGHT_LANDED_EVENT, settle);
      window.clearTimeout(timer);
    };
  }, [value]);
  return popKey;
}

/**
 * One-shot particle burst. Render with a changing `burstKey` (or
 * mount conditionally) to replay. Particles are deterministic —
 * same burst every time, no layout thrash, no random jank.
 */
export function Sparkles({
  count = 10,
  spread = 34,
  className,
}: {
  count?: number;
  /** Max travel distance in px. */
  spread?: number;
  className?: string;
}) {
  return (
    <span className={`${styles.sparkles} ${className ?? ''}`} aria-hidden>
      {Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * Math.PI * 2 + (i % 3) * 0.35;
        const dist = spread * (0.55 + ((i * 37) % 10) / 18);
        const style = {
          '--dx': `${Math.cos(angle) * dist}px`,
          '--dy': `${Math.sin(angle) * dist - spread * 0.18}px`,
          '--rot': `${(i * 67) % 180}deg`,
          '--delay': `${(i % 4) * 24}ms`,
          '--size': `${5 + ((i * 29) % 4)}px`,
        } as CSSProperties;
        return <i key={i} style={style} />;
      })}
    </span>
  );
}
