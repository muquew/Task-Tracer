/**
 * Shared spring tokens (UI polish audit P2-26). Two feels only:
 * snappy for direct manipulation feedback, gentle for surfaces
 * arriving. CSS timings live in tokens.css (--motion-*).
 */
export const springSnappy = { type: 'spring', stiffness: 480, damping: 36 } as const;
export const springGentle = { type: 'spring', stiffness: 320, damping: 30 } as const;
