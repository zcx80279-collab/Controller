import * as fs from 'fs';
import * as path from 'path';
import { CalendarEventItem, CalendarSyncConfig } from '../../src/shared/types';

const DEFAULT_CALENDAR_CONFIG: CalendarSyncConfig = {
  icsUrl: '',
  enabled: false,
  refreshIntervalSec: 60,
  headerLabel: 'NEXT EVENT',
  accentColor: '#6EE7B7',
  backgroundColor: '#111B24',
  sameDayMode: 'REMAINING_TIME',
  showNextEvent: true,
};

export class CalendarSyncService {
  private readonly configPath: string;

  constructor(userDataDir: string) {
    this.configPath = path.join(userDataDir, 'calendar-config.json');
  }

  public loadConfig(): { ok: boolean; config: CalendarSyncConfig } {
    try {
      if (!fs.existsSync(this.configPath)) {
        return { ok: true, config: { ...DEFAULT_CALENDAR_CONFIG } };
      }
      const raw = fs.readFileSync(this.configPath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<CalendarSyncConfig>;
      return {
        ok: true,
        config: {
          icsUrl: typeof parsed.icsUrl === 'string' ? parsed.icsUrl : '',
          enabled: Boolean(parsed.enabled),
          refreshIntervalSec:
            typeof parsed.refreshIntervalSec === 'number' && parsed.refreshIntervalSec >= 15
              ? parsed.refreshIntervalSec
              : 60,
          headerLabel:
            typeof parsed.headerLabel === 'string' && parsed.headerLabel.trim()
              ? parsed.headerLabel.trim()
              : 'NEXT EVENT',
          accentColor:
            typeof parsed.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.accentColor)
              ? parsed.accentColor
              : '#6EE7B7',
          backgroundColor:
            typeof parsed.backgroundColor === 'string' &&
            /^#[0-9a-fA-F]{6}$/.test(parsed.backgroundColor)
              ? parsed.backgroundColor
              : '#111B24',
          sameDayMode: parsed.sameDayMode === 'D_DAY' ? 'D_DAY' : 'REMAINING_TIME',
          showNextEvent: parsed.showNextEvent !== false,
        },
      };
    } catch {
      return { ok: true, config: { ...DEFAULT_CALENDAR_CONFIG } };
    }
  }

  public saveConfig(config: CalendarSyncConfig): { ok: boolean; error?: string } {
    try {
      fs.mkdirSync(path.dirname(this.configPath), { recursive: true });
      fs.writeFileSync(this.configPath, JSON.stringify(config, null, 2), 'utf-8');
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  public async fetchEvents(
    rawUrl: string
  ): Promise<{ ok: boolean; events?: CalendarEventItem[]; error?: string }> {
    const cleaned = rawUrl.trim().replace(/^["']|["']$/g, '');
    const normalized = cleaned.replace(/^webcal:\/\//i, 'https://');
    if (!normalized || !/^https?:\/\//i.test(normalized)) {
      return { ok: false, error: '유효한 http(s):// 또는 webcal:// iCal(.ics) 주소를 입력해 주세요.' };
    }

    if (/calendar\.google\.com\/calendar\/(u\/\d+\/)?r\b/i.test(normalized)) {
      return {
        ok: false,
        error:
          '웹 페이지 주소가 아닌 Google 캘린더 설정 → 캘린더 통합의 "iCal 형식의 비공개 주소(.ics)"를 입력해 주세요.',
      };
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      const res = await fetch(normalized, {
        signal: controller.signal,
        redirect: 'follow',
        headers: {
          'User-Agent': 'RoundMacroController/2.2',
          Accept: 'text/calendar, text/plain, */*',
        },
      });
      clearTimeout(timer);

      if (!res.ok) {
        if (res.status === 404) {
          if (/\/public\/basic\.ics/i.test(normalized)) {
            return {
              ok: false,
              error:
                'HTTP 404: 공개 주소(/public/basic.ics)는 캘린더가 "공개"로 설정된 경우에만 열립니다. Google 캘린더 설정 → 캘린더 통합에서 "iCal 형식의 비공개 주소(private-.../basic.ics)"를 복사해 주세요.',
            };
          }
          return {
            ok: false,
            error:
              'HTTP 404: 해당 주소에서 캘린더(.ics)를 찾을 수 없습니다. 주소가 잘리거나 "iCal 형식의 비공개 주소"가 재설정되지 않았는지 확인해 주세요.',
          };
        }
        return { ok: false, error: `캘린더 다운로드 실패 (HTTP ${res.status})` };
      }

      const icsText = await res.text();
      if (!icsText.includes('BEGIN:VCALENDAR')) {
        return { ok: false, error: '올바른 iCal(.ics) 형식의 응답이 아닙니다.' };
      }

      const events = parseIcsEvents(icsText);
      return { ok: true, events };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}

function unfoldIcsLines(raw: string): string[] {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = normalized.split('\n');
  const unfolded: string[] = [];
  for (const line of rawLines) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && unfolded.length > 0) {
      unfolded[unfolded.length - 1] += line.slice(1);
    } else {
      unfolded.push(line);
    }
  }
  return unfolded;
}

function parseIcsDate(value: string, isAllDayHint: boolean): { date: Date; allDay: boolean } | null {
  const clean = value.trim();
  // YYYYMMDD (all-day)
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(clean);
  if (dateOnly) {
    const [, y, m, d] = dateOnly;
    return {
      date: new Date(Number(y), Number(m) - 1, Number(d), 0, 0, 0, 0),
      allDay: true,
    };
  }

  // YYYYMMDDTHHMMSSZ or YYYYMMDDTHHMMSS
  const dt = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/.exec(clean);
  if (dt) {
    const [, y, m, d, hh, mm, ss, z] = dt;
    const date = z
      ? new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss)))
      : new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss));
    return { date, allDay: isAllDayHint };
  }

  const fallback = new Date(clean);
  if (!Number.isNaN(fallback.getTime())) {
    return { date: fallback, allDay: isAllDayHint };
  }
  return null;
}

function unescapeIcsText(text: string): string {
  return text
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function parseIcsEvents(icsText: string): CalendarEventItem[] {
  const lines = unfoldIcsLines(icsText);
  const nowMs = Date.now();
  const parsed: CalendarEventItem[] = [];

  let inEvent = false;
  let uid = '';
  let summary = '';
  let startRaw = '';
  let startAllDay = false;
  let endRaw = '';
  let status = '';

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      inEvent = true;
      uid = '';
      summary = '';
      startRaw = '';
      startAllDay = false;
      endRaw = '';
      status = '';
      continue;
    }
    if (line === 'END:VEVENT') {
      if (inEvent && startRaw && status.toUpperCase() !== 'CANCELLED') {
        const startParsed = parseIcsDate(startRaw, startAllDay);
        const endParsed = endRaw ? parseIcsDate(endRaw, startAllDay) : null;
        if (startParsed) {
          const effectiveEndMs = endParsed
            ? endParsed.date.getTime()
            : startParsed.date.getTime() + (startParsed.allDay ? 86400000 : 3600000);
          // Keep upcoming events or currently ongoing events
          if (effectiveEndMs >= nowMs) {
            parsed.push({
              uid: uid || `${startParsed.date.toISOString()}-${summary}`,
              summary: unescapeIcsText(summary) || '(제목 없음)',
              startIso: startParsed.date.toISOString(),
              endIso: endParsed ? endParsed.date.toISOString() : undefined,
              allDay: startParsed.allDay,
            });
          }
        }
      }
      inEvent = false;
      continue;
    }

    if (!inEvent) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;
    const keyPart = line.slice(0, colonIdx).toUpperCase();
    const valPart = line.slice(colonIdx + 1);
    const keyName = keyPart.split(';')[0];

    if (keyName === 'UID') uid = valPart.trim();
    else if (keyName === 'SUMMARY') summary = valPart;
    else if (keyName === 'STATUS') status = valPart.trim();
    else if (keyName === 'DTSTART') {
      startRaw = valPart.trim();
      startAllDay = keyPart.includes('VALUE=DATE');
    } else if (keyName === 'DTEND') {
      endRaw = valPart.trim();
    }
  }

  parsed.sort((a, b) => new Date(a.startIso).getTime() - new Date(b.startIso).getTime());
  return parsed.slice(0, 10);
}
