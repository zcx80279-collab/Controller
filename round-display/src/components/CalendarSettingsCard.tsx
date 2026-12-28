import React, { useEffect, useState } from 'react';
import { Calendar, RefreshCw } from 'lucide-react';
import { CalendarEventItem, ConnectionState } from '../shared/types';
import { renderCalendarDashboardDataUrl } from '../modules/calendarRenderer';

interface CalendarSettingsCardProps {
  connectionState: ConnectionState;
  isFlashing: boolean;
  onSyncCalendarImage: (dataUrl: string) => Promise<{ ok: boolean; error?: string }>;
  onPreviewUrlChange?: (dataUrl: string) => void;
}

export const CalendarSettingsCard: React.FC<CalendarSettingsCardProps> = ({
  connectionState,
  isFlashing,
  onSyncCalendarImage,
  onPreviewUrlChange,
}) => {
  const [calendarIcsUrl, setCalendarIcsUrl] = useState<string>('');
  const [calendarAutoSync, setCalendarAutoSync] = useState<boolean>(false);
  const [calendarIntervalSec, setCalendarIntervalSec] = useState<number>(60);
  const [calendarHeaderLabel, setCalendarHeaderLabel] = useState<string>('NEXT EVENT');
  const [calendarAccentColor, setCalendarAccentColor] = useState<string>('#6EE7B7');
  const [calendarBgColor, setCalendarBgColor] = useState<string>('#111B24');
  const [calendarSameDayMode, setCalendarSameDayMode] = useState<'REMAINING_TIME' | 'D_DAY'>(
    'REMAINING_TIME'
  );
  const [calendarShowNextEvent, setCalendarShowNextEvent] = useState<boolean>(true);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEventItem[]>([]);
  const [calendarPreviewUrl, setCalendarPreviewUrl] = useState<string>(() =>
    renderCalendarDashboardDataUrl([])
  );
  const [calendarBusy, setCalendarBusy] = useState<boolean>(false);
  const [calendarMessage, setCalendarMessage] = useState<string | null>(null);

  const isConnected = connectionState === ConnectionState.CONNECTED;

  useEffect(() => {
    const calApi = window.roundMacroAPI?.calendar;
    if (!calApi) return;
    void calApi.getConfig().then((res) => {
      if (res.ok && res.config) {
        setCalendarIcsUrl(res.config.icsUrl);
        setCalendarAutoSync(res.config.enabled);
        setCalendarIntervalSec(res.config.refreshIntervalSec || 60);
        setCalendarHeaderLabel(res.config.headerLabel || 'NEXT EVENT');
        setCalendarAccentColor(res.config.accentColor || '#6EE7B7');
        setCalendarBgColor(res.config.backgroundColor || '#111B24');
        setCalendarSameDayMode(res.config.sameDayMode ?? 'REMAINING_TIME');
        setCalendarShowNextEvent(res.config.showNextEvent !== false);
      }
    });
  }, []);

  useEffect(() => {
    const url = renderCalendarDashboardDataUrl(calendarEvents, {
      headerLabel: calendarHeaderLabel,
      accentColor: calendarAccentColor,
      backgroundColor: calendarBgColor,
      sameDayMode: calendarSameDayMode,
      showNextEvent: calendarShowNextEvent,
    });
    setCalendarPreviewUrl(url);
    onPreviewUrlChange?.(url);
  }, [
    calendarEvents,
    calendarHeaderLabel,
    calendarAccentColor,
    calendarBgColor,
    calendarSameDayMode,
    calendarShowNextEvent,
    onPreviewUrlChange,
  ]);

  const buildCalendarConfigPayload = (
    override?: Partial<{ icsUrl: string; enabled: boolean }>
  ) => ({
    icsUrl: (override?.icsUrl ?? calendarIcsUrl).trim(),
    enabled: override?.enabled ?? calendarAutoSync,
    refreshIntervalSec: Math.max(15, Number(calendarIntervalSec) || 60),
    headerLabel: calendarHeaderLabel.trim() || 'NEXT EVENT',
    accentColor: calendarAccentColor,
    backgroundColor: calendarBgColor,
    sameDayMode: calendarSameDayMode,
    showNextEvent: calendarShowNextEvent,
  });

  const syncCalendarNow = async (
    targetUrl = calendarIcsUrl,
    autoEnabled = calendarAutoSync,
    uploadToDevice = true
  ) => {
    const calApi = window.roundMacroAPI?.calendar;
    if (!calApi) {
      setCalendarMessage('Google 캘린더 연동은 Electron 앱에서 지원됩니다.');
      return;
    }
    if (!targetUrl.trim()) {
      setCalendarMessage('Google 캘린더 비공개 iCal(.ics) 주소를 입력해 주세요.');
      return;
    }
    setCalendarBusy(true);
    setCalendarMessage(null);
    await calApi.saveConfig(buildCalendarConfigPayload({ icsUrl: targetUrl, enabled: autoEnabled }));
    const fetchRes = await calApi.fetchEvents(targetUrl.trim());
    if (!fetchRes.ok || !fetchRes.events) {
      setCalendarMessage(`캘린더 불러오기 실패: ${fetchRes.error ?? '알 수 없는 오류'}`);
      setCalendarBusy(false);
      return;
    }
    setCalendarEvents(fetchRes.events);
    const dataUrl = renderCalendarDashboardDataUrl(fetchRes.events, {
      headerLabel: calendarHeaderLabel,
      accentColor: calendarAccentColor,
      backgroundColor: calendarBgColor,
      sameDayMode: calendarSameDayMode,
      showNextEvent: calendarShowNextEvent,
    });
    setCalendarPreviewUrl(dataUrl);
    onPreviewUrlChange?.(dataUrl);

    if (uploadToDevice && isConnected && !isFlashing) {
      const upRes = await onSyncCalendarImage(dataUrl);
      if (upRes.ok) {
        setCalendarMessage(
          `일정 ${fetchRes.events.length}건 불러오기 및 보드 전송 완료 (${new Date().toLocaleTimeString()})`
        );
      } else {
        setCalendarMessage(`일정은 불러왔으나 보드 전송 실패: ${upRes.error ?? '오류'}`);
      }
    } else {
      setCalendarMessage(
        `일정 ${fetchRes.events.length}건을 불러왔습니다. (기기 연결 시 보드로 전송됩니다)`
      );
    }
    setCalendarBusy(false);
  };

  useEffect(() => {
    if (!calendarAutoSync || !calendarIcsUrl.trim() || !isConnected || isFlashing) return;
    const ms = Math.max(15, Number(calendarIntervalSec) || 60) * 1000;
    const timer = setInterval(() => {
      void syncCalendarNow(calendarIcsUrl, calendarAutoSync, true);
    }, ms);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    calendarAutoSync,
    calendarIcsUrl,
    calendarIntervalSec,
    calendarHeaderLabel,
    calendarAccentColor,
    calendarBgColor,
    calendarSameDayMode,
    calendarShowNextEvent,
    isConnected,
    isFlashing,
  ]);

  return (
    <div className="p-4 bg-white border border-slate-200 rounded-md space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Calendar className="w-4 h-4 text-emerald-600" />
          <h3 className="text-sm font-semibold text-slate-900">
            구글 캘린더 화면 설정 (타이머 ↔ 좌/우 스와이프)
          </h3>
        </div>
        <span className="text-xs text-slate-500">
          맨 위/아래 끝 스와이프: 매크로 ↔ 타이머 · 좌/우 스와이프: 타이머 ↔ 캘린더
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[1fr_144px] gap-4 items-center">
        <div className="space-y-3">
          <p className="text-xs text-slate-600 leading-relaxed">
            Google 캘린더 설정 → <strong>iCal 형식의 비공개 주소(.ics)</strong>를 입력하면
            원형 화면에 맞춰 렌더링해 보드(슬롯 5)로 전송합니다.
          </p>

          <input
            type="url"
            value={calendarIcsUrl}
            onChange={(e) => setCalendarIcsUrl(e.target.value)}
            placeholder="https://calendar.google.com/calendar/ical/.../basic.ics"
            className="w-full px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-emerald-500"
          />

          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>자동 갱신 활성화</span>
            <input
              type="checkbox"
              checked={calendarAutoSync}
              onChange={(e) => {
                const next = e.target.checked;
                setCalendarAutoSync(next);
                void window.roundMacroAPI?.calendar?.saveConfig(
                  buildCalendarConfigPayload({ enabled: next })
                );
              }}
              className="rounded border-slate-300 text-emerald-600"
            />
          </label>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
            <label className="text-xs text-slate-600 space-y-1">
              <span>갱신 주기 (초)</span>
              <input
                type="number"
                min={15}
                max={3600}
                value={calendarIntervalSec}
                onChange={(e) => setCalendarIntervalSec(Number(e.target.value) || 60)}
                className="w-full px-2.5 py-1 text-xs font-mono border border-slate-300 rounded"
              />
            </label>

            <label className="text-xs text-slate-600 space-y-1">
              <span>상단 문구</span>
              <input
                type="text"
                value={calendarHeaderLabel}
                onChange={(e) => setCalendarHeaderLabel(e.target.value)}
                className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded"
              />
            </label>

            <label className="text-xs text-slate-600 space-y-1">
              <span>당일 일정 표시</span>
              <select
                value={calendarSameDayMode}
                onChange={(e) =>
                  setCalendarSameDayMode(
                    e.target.value === 'D_DAY' ? 'D_DAY' : 'REMAINING_TIME'
                  )
                }
                className="w-full px-2 py-1 text-xs border border-slate-300 rounded bg-white"
              >
                <option value="REMAINING_TIME">남은 시간</option>
                <option value="D_DAY">D-DAY</option>
              </select>
            </label>

            <label className="text-xs text-slate-600 flex items-center justify-between border border-slate-200 rounded px-2.5 py-1">
              <span>배경색</span>
              <input
                type="color"
                value={calendarBgColor}
                onChange={(e) => setCalendarBgColor(e.target.value)}
                className="w-6 h-5 border-0 bg-transparent cursor-pointer"
              />
            </label>

            <label className="text-xs text-slate-600 flex items-center justify-between border border-slate-200 rounded px-2.5 py-1">
              <span>강조색</span>
              <input
                type="color"
                value={calendarAccentColor}
                onChange={(e) => setCalendarAccentColor(e.target.value)}
                className="w-6 h-5 border-0 bg-transparent cursor-pointer"
              />
            </label>

            <label className="text-xs text-slate-600 flex items-center justify-between border border-slate-200 rounded px-2.5 py-1 cursor-pointer">
              <span>다음 일정</span>
              <input
                type="checkbox"
                checked={calendarShowNextEvent}
                onChange={(e) => setCalendarShowNextEvent(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={calendarBusy || isFlashing}
              onClick={() => void syncCalendarNow(calendarIcsUrl, calendarAutoSync, true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-white bg-emerald-600 rounded-md hover:bg-emerald-700 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-4 h-4 ${calendarBusy ? 'animate-spin' : ''}`} />
              <span>{calendarBusy ? '동기화 중...' : '일정 불러오기 & 보드 전송'}</span>
            </button>
            <span className="text-xs text-slate-500">
              현재 불러온 예정 일정: {calendarEvents.length}건
            </span>
          </div>

          {calendarMessage && (
            <p className="text-xs font-medium text-slate-700">{calendarMessage}</p>
          )}
        </div>

        <div className="flex flex-col items-center gap-1.5">
          <img
            src={calendarPreviewUrl}
            alt="원형 캘린더 미리보기"
            className="w-32 h-32 rounded-full border border-slate-300 shadow-sm object-cover"
          />
          <span className="text-[11px] text-slate-500">원형 화면 미리보기</span>
        </div>
      </div>
    </div>
  );
};
