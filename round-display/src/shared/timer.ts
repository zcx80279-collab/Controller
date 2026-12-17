/** Countdown timer (no break cycles). Mirrors firmware/include/pomodoro_timer.h. */
export type TimerStatus = 'IDLE' | 'RUNNING' | 'PAUSED' | 'DONE';

export interface TimerSnapshot {
  status: TimerStatus;
  minutes: number;
  remainingMs: number;
  /** Picture revealed as time passes (360x360 data URL). */
  image: string | null;
}

export const TIMER_DEFAULT_MINUTES = 5;
export const TIMER_MIN_MINUTES = 1;
export const TIMER_MAX_MINUTES = 99;
const STORAGE_KEY = 'rmc.timer.minutes';
const IMAGE_KEY = 'rmc.timer.image';
/** Device image slot for the timer picture (slots 1..3 are macro page backgrounds). */
export const TIMER_IMAGE_SLOT = 4;

const clampMinutes = (m: number) => Math.min(TIMER_MAX_MINUTES, Math.max(TIMER_MIN_MINUTES, Math.round(m)));

function loadMinutes(): number {
  try {
    const saved = Number(globalThis.localStorage?.getItem(STORAGE_KEY));
    return saved ? clampMinutes(saved) : TIMER_DEFAULT_MINUTES;
  } catch {
    return TIMER_DEFAULT_MINUTES;
  }
}

function loadImage(): string | null {
  try {
    return globalThis.localStorage?.getItem(IMAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

/** Share of the picture uncovered, clockwise from 12 o'clock (0 -> 1 over the countdown). */
export function timerRevealFraction({ minutes, remainingMs }: TimerSnapshot): number {
  return 1 - remainingMs / (minutes * 60000);
}

/** Lives outside React so a running countdown survives the preview being unmounted. */
export function createTimerStore(now: () => number = Date.now) {
  const listeners = new Set<() => void>();
  let status: TimerStatus = 'IDLE';
  let minutes = loadMinutes();
  let endsAt = 0;
  let pausedRemaining = 0;
  let image = loadImage();
  let interval: ReturnType<typeof setInterval> | null = null;
  let snapshot: TimerSnapshot = { status, minutes, remainingMs: minutes * 60000, image };

  const remaining = () => {
    if (status === 'IDLE') return minutes * 60000;
    if (status === 'DONE') return 0;
    if (status === 'PAUSED') return pausedRemaining;
    return Math.max(0, endsAt - now());
  };

  const publish = () => {
    if (status === 'RUNNING' && remaining() === 0) status = 'DONE';
    if (status === 'RUNNING' && interval === null) {
      interval = setInterval(publish, 200);
    } else if (status !== 'RUNNING' && interval !== null) {
      clearInterval(interval);
      interval = null;
    }
    snapshot = { status, minutes, remainingMs: remaining(), image };
    listeners.forEach((l) => l());
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    setImage(dataUrl: string | null) {
      image = dataUrl;
      try {
        if (dataUrl) globalThis.localStorage?.setItem(IMAGE_KEY, dataUrl);
        else globalThis.localStorage?.removeItem(IMAGE_KEY);
      } catch {
        /* storage unavailable: keep the picture in memory */
      }
      publish();
    },
    /** Change the set time; ignored while counting or paused. */
    adjust(delta: number) {
      if (status === 'DONE') status = 'IDLE';
      if (status !== 'IDLE') return;
      minutes = clampMinutes(minutes + delta);
      try {
        globalThis.localStorage?.setItem(STORAGE_KEY, String(minutes));
      } catch {
        /* storage unavailable: keep the value in memory */
      }
      publish();
    },
    /** IDLE -> start, RUNNING -> pause, PAUSED -> resume, DONE -> back to setup. */
    tap() {
      if (status === 'IDLE') {
        status = 'RUNNING';
        endsAt = now() + minutes * 60000;
      } else if (status === 'RUNNING') {
        pausedRemaining = remaining();
        status = 'PAUSED';
      } else if (status === 'PAUSED') {
        status = 'RUNNING';
        endsAt = now() + pausedRemaining;
      } else {
        status = 'IDLE';
      }
      publish();
    },
    reset() {
      status = 'IDLE';
      publish();
    },
  };
}

export const timerStore = createTimerStore();

export function formatRemaining(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const mm = String(Math.floor(total / 60)).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}
