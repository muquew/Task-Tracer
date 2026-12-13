import { create } from 'zustand';
import { m as motion } from 'motion/react';
import { FLIGHT_MAX_MS, FLIGHT_MIN_MS, flightEase } from '../motion-tokens';
import { noteCaptureSettled } from './motion-bits';
import styles from './FlightLayer.module.css';

/**
 * Capture flight: the hero motion. When a task is captured, a clone
 * card lifts out of the capture bar and flies along an arc into its
 * destination row (shared-element identity: same name, same project
 * dot), the destination glows while it is airborne, and it lands
 * with a highlight ring as the real row reveals. If the row is not
 * on screen (future date rerouted to the library, below the fold),
 * the card flies to the Today/Library nav item and pulses it
 * instead — the user always sees where the task went.
 *
 * Transform/opacity only (width is the one exception: this is a
 * fixed overlay clone, and resizing it in the final segment is
 * what lets it land exactly in the row's slot), pointer-events
 * none, never blocks typing the next capture. Rapid captures
 * overlap up to MAX_FLIGHTS; past that the flight is dropped and
 * only the landing highlight shows. Reduced motion: no flight,
 * highlight only. Landing settles the capture (noteCaptureSettled)
 * so deferred sidebar/section count pops play at touchdown.
 */

export interface FlightRequest {
  label: string;
  meta?: string | undefined;
  /** CSS color for the identity dot (project color or accent). */
  color: string;
  /** Source rect (capture form) captured before submit. */
  from: { x: number; y: number; width: number; height: number };
  taskId: number;
  /** Nav item to fly to when the row itself is off screen. */
  destNav: 'today' | 'library';
}

interface Flight {
  id: number;
  label: string;
  meta?: string | undefined;
  color: string;
  fromX: number;
  fromY: number;
  width: number;
  dx: number;
  dy: number;
  midDy: number;
  endWidth: number;
  toNav: boolean;
  duration: number;
  /** Drop-shadow keyframes, picked per color scheme at launch. */
  shadow: string[];
  target: HTMLElement;
  row: HTMLElement | null;
}

interface FlightState {
  flights: Flight[];
  add: (flight: Flight) => void;
  remove: (id: number) => void;
}

const useFlightStore = create<FlightState>((set) => ({
  flights: [],
  add: (flight) => set((st) => ({ flights: [...st.flights, flight] })),
  remove: (id) => set((st) => ({ flights: st.flights.filter((f) => f.id !== id) })),
}));

const MAX_FLIGHTS = 3;
let seq = 0;

function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function pulse(el: HTMLElement, className: string, ms: number): void {
  el.classList.remove(className);
  // Restart the CSS animation if the same element pulses twice.
  void el.offsetWidth;
  el.classList.add(className);
  window.setTimeout(() => el.classList.remove(className), ms);
}

function land(flight: Flight): void {
  // Idempotent: animation-complete and the safety timeout race;
  // only the winner reveals the row and releases the count pop.
  if (!useFlightStore.getState().flights.some((f) => f.id === flight.id)) return;
  flight.row?.classList.remove('tt-flight-pending');
  flight.target.classList.remove('tt-flight-target');
  pulse(flight.target, flight.toNav ? 'tt-nav-pulse' : 'tt-landed', 1000);
  useFlightStore.getState().remove(flight.id);
  // Count pops deferred since capture play now, at landing.
  noteCaptureSettled();
}

function visibleNav(destNav: 'today' | 'library'): HTMLElement | null {
  const candidates = document.querySelectorAll<HTMLElement>(`[data-nav="${destNav}"]`);
  for (const el of candidates) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 && el.offsetParent !== null) return el;
  }
  return null;
}

/**
 * Launch after the store commit has rendered the new row. Waits two
 * frames so the destination rect is final (list layout, section
 * heads, next-up card all settled).
 */
export function launchCaptureFlight(request: FlightRequest): void {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const row = document.querySelector<HTMLElement>(
        `[data-task-id="${request.taskId}"]`,
      );
      const rowRect = row?.getBoundingClientRect();
      const rowVisible = Boolean(
        row &&
          rowRect &&
          rowRect.width > 0 &&
          rowRect.top > -24 &&
          rowRect.top < window.innerHeight - 32 &&
          row.offsetParent !== null,
      );
      const target = rowVisible ? row : visibleNav(request.destNav);
      if (!target) {
        noteCaptureSettled();
        return;
      }

      if (reducedMotion() || useFlightStore.getState().flights.length >= MAX_FLIGHTS) {
        pulse(target, rowVisible ? 'tt-landed' : 'tt-nav-pulse', 1000);
        noteCaptureSettled();
        return;
      }

      const targetRect = target.getBoundingClientRect();
      const width = Math.min(request.from.width, 380);
      const fromX = request.from.x + Math.max(0, (request.from.width - width) / 2);
      const fromY = request.from.y + request.from.height / 2 - 22;
      const toNav = !rowVisible;
      // Land exactly in the row's slot: same width, same left edge,
      // vertically centered — the card becomes the row instead of
      // hovering wider/right-shifted over the section header.
      const endWidth = toNav
        ? Math.max(120, Math.min(width, 190))
        : targetRect.width;
      const toX = toNav
        ? targetRect.left + targetRect.width / 2 - endWidth / 2
        : targetRect.left;
      const toY = targetRect.top + targetRect.height / 2 - 22;
      const dx = toX - fromX;
      const dy = toY - fromY;
      const dist = Math.hypot(dx, dy);
      const arc = Math.min(120, Math.max(40, dist * 0.2));
      const duration =
        Math.min(FLIGHT_MAX_MS, Math.max(FLIGHT_MIN_MS, 420 + dist * 0.45)) / 1000;

      if (rowVisible && row) row.classList.add('tt-flight-pending');
      target.classList.add('tt-flight-target');

      // The warm-brown light shadow is invisible on dark surfaces;
      // dark schemes get a deep black drop shadow (the accent
      // border/glow that outlines the card lives in the CSS module,
      // keyed off data-scheme and the --accent token).
      const dark = document.documentElement.dataset.scheme === 'dark';
      const shadow = dark
        ? [
            '0 4px 14px rgba(0, 0, 0, 0.45), 0 1px 3px rgba(0, 0, 0, 0.4)',
            '0 28px 52px rgba(0, 0, 0, 0.68), 0 10px 22px rgba(0, 0, 0, 0.5)',
            '0 8px 20px rgba(0, 0, 0, 0.5), 0 1px 4px rgba(0, 0, 0, 0.42)',
            '0 2px 8px rgba(0, 0, 0, 0.35)',
          ]
        : [
            '0 4px 14px rgba(74, 60, 42, 0.14), 0 1px 3px rgba(74, 60, 42, 0.1)',
            '0 26px 48px rgba(74, 60, 42, 0.26), 0 8px 18px rgba(74, 60, 42, 0.16)',
            '0 6px 18px rgba(74, 60, 42, 0.16), 0 1px 4px rgba(74, 60, 42, 0.1)',
            '0 1px 4px rgba(74, 60, 42, 0.08)',
          ];

      const flight: Flight = {
        id: ++seq,
        label: request.label,
        meta: request.meta,
        color: request.color,
        fromX,
        fromY,
        width,
        dx,
        dy,
        midDy: dy / 2 - arc,
        endWidth,
        toNav,
        duration,
        shadow,
        target,
        row: rowVisible ? row : null,
      };
      useFlightStore.getState().add(flight);
      // Safety net: if animation completion is ever missed (tab
      // hidden mid-flight), the row must still reveal.
      window.setTimeout(() => {
        if (useFlightStore.getState().flights.some((f) => f.id === flight.id)) {
          land(flight);
        }
      }, duration * 1000 + 240);
    });
  });
}

export function FlightLayer() {
  const flights = useFlightStore((st) => st.flights);
  return (
    <div className={styles.layer} aria-hidden>
      {flights.map((flight) => (
        <motion.div
          key={flight.id}
          className={styles.card}
          style={{ left: flight.fromX, top: flight.fromY, width: flight.width }}
          initial={{ x: 0, y: 6, scale: 0.97, opacity: 0, rotate: 0 }}
          animate={{
            // Four beats: materialize in the capture bar, crouch
            // (anticipation, synced with the bar's pulse), arc,
            // land. Width only resizes in the final segment so the
            // card matches the destination slot exactly on arrival
            // instead of ballooning over the section header; the
            // last opacity dip crossfades into the revealed row.
            x: [0, 0, flight.dx * 0.55, flight.dx],
            y: [6, 11, flight.midDy, flight.dy],
            width: [
              flight.width,
              flight.width,
              flight.width + (flight.endWidth - flight.width) * 0.22,
              flight.endWidth,
            ],
            scale: flight.toNav ? [0.97, 0.94, 1.03, 0.62] : [0.97, 0.94, 1.03, 1],
            rotate: [0, 0, flight.dx >= 0 ? 1.1 : -1.1, 0],
            opacity: flight.toNav ? [0, 1, 1, 0] : [0, 1, 1, 0.86],
            boxShadow: flight.shadow,
          }}
          transition={{
            duration: flight.duration,
            times: [0, 0.15, 0.58, 1],
            ease: flightEase,
            opacity: {
              duration: flight.duration,
              times: flight.toNav ? [0, 0.15, 0.8, 1] : [0, 0.15, 0.84, 1],
              ease: 'easeOut',
            },
          }}
          onAnimationComplete={() => land(flight)}
        >
          <span className={styles.dot} style={{ background: flight.color }} />
          <span className={styles.label}>{flight.label}</span>
          {flight.meta && <span className={styles.meta}>{flight.meta}</span>}
        </motion.div>
      ))}
    </div>
  );
}
