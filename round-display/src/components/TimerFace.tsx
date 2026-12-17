import React, { useRef, useSyncExternalStore } from 'react';
import { formatRemaining, timerRevealFraction, timerStore } from '../shared/timer';
import { cropImageToDisplay } from '../modules/timerImage';

const DRAG_THRESHOLD_PX = 12;
const STEP_PX = 24; // drag distance per minute, in 360x360 display units
const SWIPE_MIN_DIST_PX = 60;
const LONG_PRESS_MS = 800;
const RADIUS = 161;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

interface TimerFaceProps {
  onExit: () => void;
}

/** 360x360 timer screen drawn over the round display preview. */
export const TimerFace: React.FC<TimerFaceProps> = ({ onExit }) => {
  const snapshot = useSyncExternalStore(timerStore.subscribe, timerStore.getSnapshot);
  const { status, minutes, remainingMs, image } = snapshot;
  const fraction = remainingMs / (minutes * 60000);
  const drag = useRef<{
    x: number;
    y: number;
    stepY: number;
    axis: 'x' | 'y' | null;
    longPressId: number;
    consumed: boolean;
  } | null>(null);

  const toDisplay = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - box.left) / box.width) * 360, y: ((e.clientY - box.top) / box.height) * 360 };
  };

  const end = () => {
    if (drag.current) window.clearTimeout(drag.current.longPressId);
    drag.current = null;
  };

  const handleDown = (e: React.PointerEvent<SVGSVGElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toDisplay(e);
    end();
    drag.current = {
      ...p,
      stepY: p.y,
      axis: null,
      consumed: false,
      longPressId: window.setTimeout(() => {
        if (drag.current && !drag.current.axis) {
          drag.current.consumed = true;
          timerStore.reset();
        }
      }, LONG_PRESS_MS),
    };
  };

  const handleMove = (e: React.PointerEvent<SVGSVGElement>) => {
    e.stopPropagation();
    const d = drag.current;
    if (!d || d.consumed) return;
    const p = toDisplay(e);
    if (!d.axis && Math.hypot(p.x - d.x, p.y - d.y) > DRAG_THRESHOLD_PX) {
      d.axis = Math.abs(p.x - d.x) > Math.abs(p.y - d.y) ? 'x' : 'y';
      window.clearTimeout(d.longPressId);
    }
    if (d.axis !== 'y') return;
    const steps = Math.trunc((d.stepY - p.y) / STEP_PX);
    if (steps !== 0) {
      d.stepY -= steps * STEP_PX;
      timerStore.adjust(steps);
    }
  };

  const handleUp = (e: React.PointerEvent<SVGSVGElement>) => {
    e.stopPropagation();
    const d = drag.current;
    end();
    if (!d || d.consumed) return;
    if (!d.axis) timerStore.tap();
    else if (d.axis === 'x' && Math.abs(toDisplay(e).x - d.x) >= SWIPE_MIN_DIST_PX) onExit();
  };

  const accent = status === 'PAUSED' ? '#fbbf24' : status === 'DONE' ? '#4ade80' : '#fb7185';
  const hint = {
    IDLE: '위아래로 밀어 시간 조절 · 탭하면 시작',
    RUNNING: '탭: 일시정지 · 길게: 초기화',
    PAUSED: '탭: 계속 · 길게: 초기화',
    DONE: '탭하면 처음으로',
  }[status];

  return (
    <svg
      viewBox="0 0 360 360"
      role="timer"
      aria-label={`타이머 ${formatRemaining(remainingMs)}`}
      tabIndex={0}
      className="absolute inset-0 z-30 h-full w-full cursor-pointer select-none rounded-full outline-none"
      style={{ touchAction: 'none' }}
      onPointerDown={handleDown}
      onPointerMove={handleMove}
      onPointerUp={handleUp}
      onPointerCancel={end}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'ArrowUp') timerStore.adjust(1);
        else if (e.key === 'ArrowDown') timerStore.adjust(-1);
        else if (e.key === ' ' || e.key === 'Enter') timerStore.tap();
        else if (e.key === 'Escape') timerStore.reset();
        else return;
        e.preventDefault();
      }}
    >
      <circle cx="180" cy="180" r="180" fill="#0b0f1a" />
      {/* With a picture: no ring, the picture is uncovered like a clock hand sweeping */}
      {image && status === 'IDLE' && <image href={image} width="360" height="360" opacity="0.25" />}
      {image && status !== 'IDLE' && (
        <>
          <mask id="timer-reveal" maskUnits="userSpaceOnUse" x="0" y="0" width="360" height="360">
            {/* A stroke as wide as its diameter turns the dash into a pie slice */}
            <circle
              cx="180"
              cy="180"
              r="90"
              fill="none"
              stroke="#fff"
              strokeWidth="180"
              strokeDasharray={`${2 * Math.PI * 90 * timerRevealFraction(snapshot)} ${2 * Math.PI * 90}`}
              transform="rotate(-90 180 180)"
            />
          </mask>
          <image href={image} width="360" height="360" mask="url(#timer-reveal)" />
        </>
      )}
      {!image && <circle cx="180" cy="180" r={RADIUS} fill="none" stroke="#1f2937" strokeWidth="18" />}
      {/* Without a picture, the remaining time is a ring that empties clockwise */}
      <g display={image ? 'none' : undefined} className={status === 'DONE' ? 'animate-pulse' : undefined}>
        <circle
          cx="180"
          cy="180"
          r={RADIUS}
          fill="none"
          stroke={accent}
          strokeWidth="18"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={status === 'DONE' ? 0 : -CIRCUMFERENCE * (1 - fraction)}
          transform="rotate(-90 180 180)"
        />
      </g>
      {status === 'IDLE' && <path d="M180 96 l16 18 h-32 z M180 264 l16 -18 h-32 z" fill="#64748b" />}
      {/* Once finished the picture is shown unobstructed */}
      <g stroke="#000" strokeOpacity="0.6" paintOrder="stroke">
        {!(status === 'DONE' && image) && (
          <text x="180" y="204" textAnchor="middle" fontSize="72" fontWeight="700" strokeWidth="6" fill="#f8fafc" fontFamily="monospace">
            {formatRemaining(remainingMs)}
          </text>
        )}
        <text x="180" y="290" textAnchor="middle" fontSize="13" strokeWidth="3" fill="#cbd5e1">
          {hint}
        </text>
      </g>
    </svg>
  );
};

/** Picture chooser shown under the display while in timer mode. */
export const TimerImagePicker: React.FC = () => {
  const { image } = useSyncExternalStore(timerStore.subscribe, timerStore.getSnapshot);
  const inputRef = useRef<HTMLInputElement>(null);
  const button = 'px-3 py-1 rounded border border-slate-300 bg-slate-200 text-slate-700 hover:bg-slate-300 cursor-pointer';

  return (
    <div className="flex items-center gap-2 mt-3 text-xs">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          try {
            timerStore.setImage(await cropImageToDisplay(file));
          } catch {
            window.alert('이미지를 열 수 없습니다.');
          }
        }}
      />
      <button type="button" className={button} onClick={() => inputRef.current?.click()}>
        {image ? '그림 바꾸기' : '그림 넣기'}
      </button>
      {image && (
        <button type="button" className={button} onClick={() => timerStore.setImage(null)}>
          그림 빼기
        </button>
      )}
      <span className="text-slate-500">기기에는 저장(동기화)할 때 전송됩니다</span>
    </div>
  );
};
