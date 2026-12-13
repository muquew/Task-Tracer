/**
 * Shared spring tokens. Micro feedback stays snappy/gentle; the
 * expressive set (playful/flight/pop) is reserved for moments that
 * carry meaning — a captured task flying to its row, landing,
 * completion payoff, counts changing. CSS timings live in
 * tokens.css (--motion-*). Everything here animates transform /
 * opacity only and is neutralized by MotionConfig
 * reducedMotion="user" plus the global CSS reduced-motion rule.
 */

/** Direct-manipulation feedback: check pop, toast, drag settle. */
export const springSnappy = { type: 'spring', stiffness: 480, damping: 36 } as const;
/** Surfaces arriving: sheets, focus card, view transitions. */
export const springGentle = { type: 'spring', stiffness: 320, damping: 30 } as const;
/**
 * Landing / payoff settle: slight overshoot so arrivals feel
 * physical, never bouncy. Damping ratio ~0.72.
 */
export const springPlayful = { type: 'spring', stiffness: 380, damping: 24 } as const;
/** Count / badge pop: fast, one clear overshoot. */
export const springPop = { type: 'spring', stiffness: 560, damping: 22 } as const;

/** Capture-flight keyframe timing (see FlightLayer). */
export const flightEase = [0.22, 0.9, 0.26, 1] as const;
export const FLIGHT_MIN_MS = 500;
export const FLIGHT_MAX_MS = 760;

/** List entrance stagger: first rows only, capped for perf. */
export const STAGGER_CAP = 12;
export const STAGGER_STEP_S = 0.045;
