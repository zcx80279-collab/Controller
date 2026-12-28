import { CalendarEventItem } from '../shared/types';

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function formatKoreanDateTime(date: Date, allDay: boolean): string {
  const month = date.getMonth() + 1;
  const day = date.getDate();
  if (allDay) {
    return `${month}월 ${day}일 · 종일`;
  }
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${month}월 ${day}일 · ${hh}:${mm}`;
}

function formatNextEventLine(ev: CalendarEventItem): string {
  const d = new Date(ev.startIso);
  if (ev.allDay) {
    return `${ev.summary} · ${d.getMonth() + 1}/${d.getDate()}`;
  }
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${ev.summary} · ${hh}:${mm}`;
}

function computeCountdownLabel(
  event: CalendarEventItem,
  now: Date,
  sameDayMode: 'REMAINING_TIME' | 'D_DAY' = 'REMAINING_TIME'
): { badge: string; progress: number } {
  const start = new Date(event.startIso);
  const diffMs = start.getTime() - now.getTime();

  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const eventDayStart = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime();
  const diffDays = Math.round((eventDayStart - todayStart) / 86400000);

  if (diffMs <= 0) {
    return { badge: sameDayMode === 'D_DAY' ? 'D-DAY' : '진행 중', progress: 0.92 };
  }

  if (diffDays <= 0) {
    if (sameDayMode === 'D_DAY') {
      return { badge: 'D-DAY', progress: 0.9 };
    }
    // Same-day event: show remaining time
    const totalMin = Math.max(1, Math.ceil(diffMs / 60000));
    const hrs = Math.floor(totalMin / 60);
    const mins = totalMin % 60;
    const badge =
      hrs > 0 ? `${hrs}시간 ${String(mins).padStart(2, '0')}분` : `${mins}분 후`;
    const progress = Math.max(0.15, Math.min(0.95, 1 - diffMs / (12 * 3600000)));
    return { badge, progress };
  }

  const progress = Math.max(0.12, Math.min(0.9, 1 - Math.min(diffDays, 14) / 15));
  return { badge: `D-${diffDays}`, progress };
}

export interface CalendarRenderOptions {
  headerLabel?: string;
  accentColor?: string;
  backgroundColor?: string;
  sameDayMode?: 'REMAINING_TIME' | 'D_DAY';
  showNextEvent?: boolean;
}

/**
 * Renders a crisp 360x360 round calendar dashboard matching the target circular display UI.
 */
export function renderCalendarDashboardDataUrl(
  events: CalendarEventItem[],
  options: CalendarRenderOptions = {},
  now = new Date()
): string {
  const headerLabel = (options.headerLabel || 'NEXT EVENT').trim();
  const accentColor = options.accentColor || '#6EE7B7';
  const backgroundColor = options.backgroundColor || '#111B24';
  const sameDayMode = options.sameDayMode ?? 'REMAINING_TIME';
  const showNextEvent = options.showNextEvent !== false;

  const size = 360;
  const cx = size / 2;
  const cy = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Background
  ctx.fillStyle = backgroundColor;
  ctx.fillRect(0, 0, size, size);

  // Outer ring track
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#1E2C38';
  ctx.beginPath();
  ctx.arc(cx, cy, 162, 0, Math.PI * 2);
  ctx.stroke();

  const primary = events[0];
  const secondary = events[1];

  const { badge, progress } = primary
    ? computeCountdownLabel(primary, now, sameDayMode)
    : { badge: 'FREE', progress: 0.25 };

  // Mint progress arc
  ctx.lineCap = 'round';
  ctx.lineWidth = 10;
  ctx.strokeStyle = accentColor;
  ctx.beginPath();
  ctx.arc(cx, cy, 162, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Header
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 14px "Segoe UI", "Malgun Gothic", sans-serif';
  ctx.fillText(headerLabel, cx, 66);

  if (primary) {
    // Big D-Day / remaining time
    ctx.fillStyle = accentColor;
    const isShortBadge = badge.length <= 5;
    ctx.font = isShortBadge
      ? '800 54px "Segoe UI", "Malgun Gothic", sans-serif'
      : '800 34px "Segoe UI", "Malgun Gothic", sans-serif';
    ctx.fillText(badge, cx, showNextEvent ? 122 : 140);

    // Event title
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '700 23px "Segoe UI", "Malgun Gothic", sans-serif';
    ctx.fillText(truncateText(ctx, primary.summary, 240), cx, showNextEvent ? 174 : 196);

    // Event date/time
    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 15px "Segoe UI", "Malgun Gothic", sans-serif';
    ctx.fillText(
      formatKoreanDateTime(new Date(primary.startIso), primary.allDay),
      cx,
      showNextEvent ? 206 : 230
    );
  } else {
    ctx.fillStyle = accentColor;
    ctx.font = '800 40px "Segoe UI", "Malgun Gothic", sans-serif';
    ctx.fillText('일정 없음', cx, 134);

    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 15px "Segoe UI", "Malgun Gothic", sans-serif';
    ctx.fillText('예정된 Google 일정이 없습니다', cx, 182);
  }

  if (showNextEvent) {
    // Divider line
    ctx.strokeStyle = '#2A3947';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(76, 232);
    ctx.lineTo(284, 232);
    ctx.stroke();

    // Secondary event
    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 13px "Segoe UI", "Malgun Gothic", sans-serif';
    ctx.fillText('다음 일정', cx, 254);

    ctx.fillStyle = '#E2E8F0';
    ctx.font = '700 16px "Segoe UI", "Malgun Gothic", sans-serif';
    if (secondary) {
      ctx.fillText(truncateText(ctx, formatNextEventLine(secondary), 210), cx, 280);
    } else {
      ctx.fillStyle = '#64748B';
      ctx.font = '500 14px "Segoe UI", "Malgun Gothic", sans-serif';
      ctx.fillText('추가 일정 없음', cx, 280);
    }
  }

  return canvas.toDataURL('image/png');
}
