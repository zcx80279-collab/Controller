import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Plug,
  PlugZap,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Unplug,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { CalendarEventItem, ConnectionState } from '../shared/types';
import { renderCalendarDashboardDataUrl } from '../modules/calendarRenderer';
import { DeviceSnapshot } from '../modules/DeviceManager';
import { FirmwareManagementSection } from './FirmwareManagementSection';

interface DevicePanelProps {
  snapshot: DeviceSnapshot;
  onScanPorts: () => Promise<void>;
  onConnect: (portPath?: string) => Promise<void>;
  onConnectWifi: (host: string, port?: number) => Promise<void>;
  onDiscoverWifi: () => Promise<void>;
  onScanWifiNetworks: () => Promise<{ ok: boolean; error?: string }>;
  onRefreshWifiStatus: () => Promise<void>;
  onSaveWifiConfig: (
    ssid: string,
    password: string,
    autoConnect: boolean
  ) => Promise<{ ok: boolean; error?: string }>;
  onDisconnectWifiOnDevice: (clearSaved?: boolean) => Promise<{ ok: boolean; error?: string }>;
  onSyncCalendarImage: (dataUrl: string) => Promise<{ ok: boolean; error?: string }>;
  pomodoroFocusMin: number;
  pomodoroBreakMin: number;
  onUpdatePomodoroDurations: (focusMin: number, breakMin: number) => Promise<void>;
  onDisconnect: () => Promise<void>;
  onTestConnection: () => Promise<{ ok: boolean; latencyMs?: number; error?: string }>;
  onToggleAutoReconnect: (enabled: boolean) => void;
  onRequestResetModal: () => void;
  onFlashingStateChange: (active: boolean) => void;
  onPostFlashReconnect: (reconnectedPortPath?: string) => Promise<void>;
  onApplyPcConfigToDevice: () => Promise<{ ok: boolean; error?: string }>;
  onLogFirmwareEvent: (level: 'INFO' | 'WARN' | 'ERROR', message: string, details?: string) => void;
}

const CONNECTION_LABELS: Record<ConnectionState, { text: string; colorClass: string }> = {
  [ConnectionState.DISCONNECTED]: { text: '미연결 (실제 기기 없음)', colorClass: 'text-slate-600' },
  [ConnectionState.SCANNING]: { text: 'USB 포트 검색 중', colorClass: 'text-blue-700' },
  [ConnectionState.CONNECTING]: { text: '핸드셰이크 연결 중', colorClass: 'text-blue-700' },
  [ConnectionState.CONNECTED]: { text: '실제 USB 기기 연결됨', colorClass: 'text-green-700' },
  [ConnectionState.RECONNECTING]: { text: 'USB 분리 감지 · 자동 재연결 대기', colorClass: 'text-amber-700' },
  [ConnectionState.ERROR]: { text: 'USB 통신 오류', colorClass: 'text-red-700' },
};

export const DevicePanel: React.FC<DevicePanelProps> = ({
  snapshot,
  onScanPorts,
  onConnect,
  onConnectWifi,
  onDiscoverWifi,
  onScanWifiNetworks,
  onRefreshWifiStatus,
  onSaveWifiConfig,
  onDisconnectWifiOnDevice,
  onSyncCalendarImage,
  pomodoroFocusMin,
  pomodoroBreakMin,
  onUpdatePomodoroDurations,
  onDisconnect,
  onTestConnection,
  onToggleAutoReconnect,
  onRequestResetModal,
  onFlashingStateChange,
  onPostFlashReconnect,
  onApplyPcConfigToDevice,
  onLogFirmwareEvent,
}) => {
  const [selectedPort, setSelectedPort] = useState<string>('');
  const [wifiHost, setWifiHost] = useState<string>(() => {
    try {
      return window.localStorage.getItem('rmc_last_wifi_host') || 'roundmacro.local';
    } catch {
      return 'roundmacro.local';
    }
  });
  const [wifiPort, setWifiPort] = useState<string>('36360');
  const [wifiSsid, setWifiSsid] = useState<string>('');
  const [wifiPassword, setWifiPassword] = useState<string>('');
  const [wifiAutoConnect, setWifiAutoConnect] = useState<boolean>(true);
  const [wifiDiscovering, setWifiDiscovering] = useState(false);
  const [wifiScanning, setWifiScanning] = useState(false);
  const [wifiSaving, setWifiSaving] = useState(false);
  const [wifiMessage, setWifiMessage] = useState<string | null>(null);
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
  const [focusMinInput, setFocusMinInput] = useState<number>(pomodoroFocusMin);
  const [breakMinInput, setBreakMinInput] = useState<number>(pomodoroBreakMin);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const isConnected = snapshot.connectionState === ConnectionState.CONNECTED;
  const isFlashing = snapshot.isFlashing;
  const statusMeta =
    isConnected && snapshot.activeTransport === 'WIFI'
      ? { text: '실제 Wi-Fi 기기 연결됨', colorClass: 'text-green-700' }
      : CONNECTION_LABELS[snapshot.connectionState];

  useEffect(() => {
    setFocusMinInput(pomodoroFocusMin);
    setBreakMinInput(pomodoroBreakMin);
  }, [pomodoroFocusMin, pomodoroBreakMin]);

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
    setCalendarPreviewUrl(
      renderCalendarDashboardDataUrl(calendarEvents, {
        headerLabel: calendarHeaderLabel,
        accentColor: calendarAccentColor,
        backgroundColor: calendarBgColor,
        sameDayMode: calendarSameDayMode,
        showNextEvent: calendarShowNextEvent,
      })
    );
  }, [
    calendarEvents,
    calendarHeaderLabel,
    calendarAccentColor,
    calendarBgColor,
    calendarSameDayMode,
    calendarShowNextEvent,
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

  const handleWifiConnectClick = async (targetHost?: string, targetPort?: number) => {
    const h = (targetHost ?? wifiHost).trim();
    const p = targetPort ?? (parseInt(wifiPort, 10) || 36360);
    if (!h) return;
    try {
      window.localStorage.setItem('rmc_last_wifi_host', h);
    } catch {
      // ignore
    }
    setWifiHost(h);
    setWifiPort(String(p));
    await onConnectWifi(h, p);
  };

  const handleDiscoverWifi = async () => {
    setWifiDiscovering(true);
    setWifiMessage(null);
    await onDiscoverWifi();
    setWifiDiscovering(false);
  };

  const handleScanWifiNetworks = async () => {
    setWifiScanning(true);
    setWifiMessage(null);
    const res = await onScanWifiNetworks();
    if (!res.ok && res.error) {
      setWifiMessage(`주변 Wi-Fi 스캔 실패: ${res.error}`);
    }
    setWifiScanning(false);
  };

  const handleSaveWifiConfig = async () => {
    if (!wifiSsid.trim()) {
      setWifiMessage('연결할 Wi-Fi SSID를 입력하거나 목록에서 선택해 주세요.');
      return;
    }
    setWifiSaving(true);
    setWifiMessage(null);
    const res = await onSaveWifiConfig(wifiSsid.trim(), wifiPassword, wifiAutoConnect);
    if (res.ok) {
      const ip = snapshot.wifiStatus?.ip;
      setWifiMessage(
        ip
          ? `보드 Wi-Fi 저장 및 연결 요청 완료 (IP: ${ip})`
          : '보드 Wi-Fi 설정이 저장되었습니다. 상태 새로고침으로 IP를 확인해 주세요.'
      );
      await onRefreshWifiStatus();
    } else {
      setWifiMessage(`Wi-Fi 설정 실패: ${res.error ?? '알 수 없는 오류'}`);
    }
    setWifiSaving(false);
  };

  const handleTest = async () => {
    setBusy(true);
    setTestResult(null);
    const res = await onTestConnection();
    setTestResult(
      res.ok
        ? `연결 테스트 성공 (HELLO 왕복 ${res.latencyMs ?? 0}ms)`
        : `연결 테스트 실패: ${res.error ?? '응답 없음'}`
    );
    setBusy(false);
  };

  return (
    <div className="space-y-6">
      {/* Header summary */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
      <div>
          <h2 className="text-lg font-semibold text-slate-900">기기 관리 (USB / Wi-Fi 연결)</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            대상 하드웨어: Guition JC3636W518C (ESP32-S3R8 · 16MB Flash · 8MB PSRAM · 360×360)
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isFlashing}
            onClick={onScanPorts}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <Search className="w-4 h-4" />
            <span>USB 장치 검색</span>
          </button>

          {isConnected ? (
            <button
              type="button"
              disabled={isFlashing}
              onClick={onDisconnect}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-red-700 bg-white border border-red-300 rounded-md hover:bg-red-50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              <Unplug className="w-4 h-4" />
              <span>연결 해제</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={isFlashing}
              onClick={() => onConnect(selectedPort || undefined)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              <Plug className="w-4 h-4" />
              <span>
                {snapshot.runtimeTransport === 'WEB_SERIAL' ? 'USB 포트 선택 및 연결' : 'USB 연결'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Pomodoro Timer Individual Settings */}
      <div className="p-4 bg-white border border-slate-200 rounded-md space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">뽀모도로 타이머 개별 설정</h3>
          <span className="text-xs text-slate-500">
            보드 설정(SET_CONFIG)과 함께 저장되어 뽀모도로 화면에 즉시 반영됩니다.
          </span>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-slate-600 space-y-1">
            <span>집중 시간 (분, 1~180)</span>
            <input
              type="number"
              min={1}
              max={180}
              value={focusMinInput}
              onChange={(e) =>
                setFocusMinInput(Math.max(1, Math.min(180, Number(e.target.value) || 25)))
              }
              className="block w-32 px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded"
            />
          </label>

          <label className="text-xs text-slate-600 space-y-1">
            <span>휴식 시간 (분, 1~60)</span>
            <input
              type="number"
              min={1}
              max={60}
              value={breakMinInput}
              onChange={(e) =>
                setBreakMinInput(Math.max(1, Math.min(60, Number(e.target.value) || 5)))
              }
              className="block w-32 px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded"
            />
          </label>

          <button
            type="button"
            disabled={isFlashing}
            onClick={() => void onUpdatePomodoroDurations(focusMinInput, breakMinInput)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium text-white bg-slate-800 rounded-md hover:bg-slate-900 disabled:opacity-40"
          >
            <span>뽀모도로 설정 저장 및 기기 적용</span>
          </button>
        </div>
      </div>

      {/* Honest runtime transport notice */}
      {snapshot.runtimeTransport !== 'ELECTRON_IPC' && (
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-md text-sm text-slate-700">
          <p className="font-medium text-slate-900">
            현재 실행 환경:{' '}
            {snapshot.runtimeTransport === 'WEB_SERIAL'
              ? '브라우저 미리보기 (Chromium Web Serial API 지원)'
              : '브라우저 미리보기 (USB 시리얼 API 비활성 환경)'}
          </p>
          <p className="mt-1 text-xs text-slate-600 leading-relaxed">
            실제 기기가 연결되지 않은 상태에서는 가상 기기를 연결됨으로 허위 표시하지 않습니다.
            Windows 데스크톱 전체 기능(COM 포트 자동 탐색, 백그라운드 재연결, PC 키 입력 자동화)은{' '}
            <span className="font-mono">electron/</span> 빌드 환경에서 실행됩니다.
          </p>
        </div>
      )}

      {/* Connection status grid (single-elevation hairline table) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 bg-white border border-slate-200 rounded-md">
          <div className="text-xs text-slate-500">연결 상태</div>
          <div className={`mt-1 text-sm font-semibold ${statusMeta.colorClass}`}>{statusMeta.text}</div>
        </div>

        <div className="p-4 bg-white border border-slate-200 rounded-md">
          <div className="text-xs text-slate-500">연결된 기기 이름</div>
          <div className="mt-1 text-sm font-semibold text-slate-900">
            {snapshot.deviceInfo ? snapshot.deviceInfo.deviceName : '연결된 기기 없음'}
          </div>
        </div>

        <div className="p-4 bg-white border border-slate-200 rounded-md">
          <div className="text-xs text-slate-500">펌웨어 / 프로토콜 버전</div>
          <div className="mt-1 text-sm font-mono tabular-nums font-medium text-slate-900">
            {snapshot.deviceInfo
              ? `${snapshot.deviceInfo.firmwareVersion} · v${snapshot.deviceInfo.protocolVersion}`
              : '-'}
          </div>
        </div>

        <div className="p-4 bg-white border border-slate-200 rounded-md">
          <div className="text-xs text-slate-500">USB 동작 모드</div>
          <div className="mt-1 text-sm font-mono font-medium text-slate-900">
            {snapshot.deviceInfo ? snapshot.deviceInfo.usbMode : '-'}
          </div>
        </div>
      </div>

      {/* Pomodoro Timer Individual Settings */}
      <div className="p-4 bg-white border border-slate-200 rounded-md space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">뽀모도로 타이머 개별 설정</h3>
          <span className="text-xs text-slate-500">
            보드 설정(SET_CONFIG)과 함께 저장되어 뽀모도로 화면에 즉시 반영됩니다.
          </span>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-slate-600 space-y-1">
            <span>집중 시간 (분, 1~180)</span>
            <input
              type="number"
              min={1}
              max={180}
              value={focusMinInput}
              onChange={(e) =>
                setFocusMinInput(Math.max(1, Math.min(180, Number(e.target.value) || 25)))
              }
              className="block w-32 px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded"
            />
          </label>

          <label className="text-xs text-slate-600 space-y-1">
            <span>휴식 시간 (분, 1~60)</span>
            <input
              type="number"
              min={1}
              max={60}
              value={breakMinInput}
              onChange={(e) =>
                setBreakMinInput(Math.max(1, Math.min(60, Number(e.target.value) || 5)))
              }
              className="block w-32 px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded"
            />
          </label>

          <button
            type="button"
            disabled={isFlashing}
            onClick={() => void onUpdatePomodoroDurations(focusMinInput, breakMinInput)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium text-white bg-slate-800 rounded-md hover:bg-slate-900 disabled:opacity-40"
          >
            <span>뽀모도로 설정 저장 및 기기 적용</span>
          </button>
        </div>
      </div>

      {/* Error banner if present */}
      {snapshot.lastError && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-md flex items-start gap-2.5 text-sm text-red-800">
          <ShieldAlert className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />
          <div>
            <span className="font-medium">통신 오류: </span>
            <span>{snapshot.lastError}</span>
          </div>
        </div>
      )}

      {/* Detected USB ports list */}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">감지된 USB 시리얼 포트</h3>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            총 {snapshot.ports.length}개 · 대상 VID 0x303A (Espressif ESP32-S3)
          </span>
        </div>

        {snapshot.ports.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500">
            감지된 USB 포트가 없습니다. Guition JC3636W518C 보드를 USB-C 케이블로 연결한 뒤
            &ldquo;USB 장치 검색&rdquo;을 눌러 주세요.
          </div>
        ) : (
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4 font-medium">선택</th>
                <th className="py-2.5 px-4 font-medium">포트 경로</th>
                <th className="py-2.5 px-4 font-medium">장치 설명</th>
                <th className="py-2.5 px-4 font-medium">VID / PID</th>
                <th className="py-2.5 px-4 font-medium text-right">지원 여부</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {snapshot.ports.map((port) => (
                <tr
                  key={port.path}
                  onClick={() => setSelectedPort(port.path)}
                  className={`cursor-pointer hover:bg-slate-50 ${
                    selectedPort === port.path ? 'bg-blue-50/60' : ''
                  }`}
                >
                  <td className="py-2.5 px-4">
                    <input
                      type="radio"
                      name="usb-port"
                      checked={selectedPort === port.path}
                      onChange={() => setSelectedPort(port.path)}
                    />
                  </td>
                  <td className="py-2.5 px-4 font-mono text-xs text-slate-900">{port.path}</td>
                  <td className="py-2.5 px-4 text-slate-700">{port.friendlyName || port.manufacturer || '-'}</td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-xs text-slate-600">
                    {port.vendorId ?? '----'}:{port.productId ?? '----'}
                  </td>
                  <td className="py-2.5 px-4 text-right text-xs font-medium">
                    {port.isSupportedTarget ? (
                      <span className="text-green-700">지원 대상</span>
                    ) : (
                      <span className="text-slate-500">일반 시리얼</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Wi-Fi Wireless Connection & Provisioning */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* PC -> Device Wi-Fi TCP Connection */}
        <div className="p-4 bg-white border border-slate-200 rounded-md space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Wifi className="w-4 h-4 text-blue-600" />
              <h3 className="text-sm font-semibold text-slate-900">Wi-Fi 무선 연결 (TCP)</h3>
            </div>
            <span className="text-xs font-mono text-slate-500">Port 36360</span>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            보드에 Wi-Fi가 설정되어 있으면 USB 케이블 없이 같은 공유기 네트워크를 통해 연결할 수
            있습니다.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={wifiHost}
              onChange={(e) => setWifiHost(e.target.value)}
              placeholder="IP 주소 또는 roundmacro.local"
              className="flex-1 min-w-[160px] px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            <input
              type="text"
              value={wifiPort}
              onChange={(e) => setWifiPort(e.target.value)}
              placeholder="36360"
              className="w-20 px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isFlashing || snapshot.runtimeTransport !== 'ELECTRON_IPC'}
              onClick={() => void handleWifiConnectClick()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Wifi className="w-4 h-4" />
              <span>Wi-Fi 연결</span>
            </button>

            <button
              type="button"
              disabled={isFlashing || wifiDiscovering || snapshot.runtimeTransport !== 'ELECTRON_IPC'}
              onClick={() => void handleDiscoverWifi()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Radio className="w-4 h-4" />
              <span>{wifiDiscovering ? '네트워크 탐색 중...' : '주변 Wi-Fi 기기 찾기'}</span>
            </button>
          </div>

          {snapshot.discoveredWifiHosts.length > 0 && (
            <div className="pt-1 space-y-1.5">
              <div className="text-xs font-medium text-slate-600">발견된 기기:</div>
              <div className="space-y-1">
                {snapshot.discoveredWifiHosts.map((item) => (
                  <button
                    key={`${item.host}:${item.port}`}
                    type="button"
                    onClick={() => void handleWifiConnectClick(item.host, item.port)}
                    className="w-full flex items-center justify-between px-3 py-1.5 text-xs bg-slate-50 hover:bg-blue-50 border border-slate-200 rounded text-left"
                  >
                    <span className="font-mono text-slate-900">
                      {item.host}:{item.port} ({item.deviceName ?? 'RoundMacro'})
                    </span>
                    <span className="text-slate-500">
                      {item.source} · {item.latencyMs ?? '-'}ms
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Device Wi-Fi Provisioning */}
        <div className="p-4 bg-white border border-slate-200 rounded-md space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">보드 Wi-Fi 설정 (ESP32-S3)</h3>
            <button
              type="button"
              disabled={!isConnected || isFlashing}
              onClick={() => void onRefreshWifiStatus()}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-40"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>상태 새로고침</span>
            </button>
          </div>

          {snapshot.wifiStatus ? (
            <div className="p-2.5 bg-slate-50 border border-slate-200 rounded text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-slate-600">보드 Wi-Fi 상태</span>
                <span
                  className={`font-semibold ${
                    snapshot.wifiStatus.connected ? 'text-green-700' : 'text-slate-700'
                  }`}
                >
                  {snapshot.wifiStatus.connected
                    ? `연결됨 (${snapshot.wifiStatus.ssid})`
                    : snapshot.wifiStatus.connecting
                      ? '연결 시도 중...'
                      : '미연결'}
                </span>
              </div>
              <div className="flex items-center justify-between font-mono text-slate-700">
                <span>IP / 호스트</span>
                <span>
                  {snapshot.wifiStatus.ip || '-'} ({snapshot.wifiStatus.hostname}:
                  {snapshot.wifiStatus.port})
                </span>
              </div>
              {snapshot.wifiStatus.savedSsid && (
                <div className="flex items-center justify-between font-mono text-slate-500">
                  <span>저장된 SSID</span>
                  <span>
                    {snapshot.wifiStatus.savedSsid} (RSSI {snapshot.wifiStatus.rssi}dBm)
                  </span>
                </div>
              )}
              {snapshot.wifiStatus.lastError && (
                <div className="text-red-600 font-medium">오류: {snapshot.wifiStatus.lastError}</div>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              먼저 USB 또는 Wi-Fi로 보드를 연결하면 보드의 Wi-Fi 상태를 조회하고 설정할 수 있습니다.
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={wifiSsid}
              onChange={(e) => setWifiSsid(e.target.value)}
              placeholder="Wi-Fi 이름 (SSID)"
              disabled={!isConnected || isFlashing}
              className="px-3 py-1.5 text-sm border border-slate-300 rounded-md disabled:bg-slate-50"
            />
            <input
              type="password"
              value={wifiPassword}
              onChange={(e) => setWifiPassword(e.target.value)}
              placeholder="Wi-Fi 비밀번호"
              disabled={!isConnected || isFlashing}
              className="px-3 py-1.5 text-sm border border-slate-300 rounded-md disabled:bg-slate-50"
            />
          </div>

          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>부팅 시 저장된 Wi-Fi 자동 연결</span>
            <input
              type="checkbox"
              checked={wifiAutoConnect}
              onChange={(e) => setWifiAutoConnect(e.target.checked)}
              className="rounded border-slate-300 text-blue-600"
            />
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!isConnected || wifiScanning || isFlashing}
              onClick={() => void handleScanWifiNetworks()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40"
            >
              <Search className="w-3.5 h-3.5" />
              <span>{wifiScanning ? '스캔 중...' : '주변 Wi-Fi 검색'}</span>
            </button>

            <button
              type="button"
              disabled={!isConnected || wifiSaving || isFlashing}
              onClick={() => void handleSaveWifiConfig()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-40"
            >
              <Wifi className="w-3.5 h-3.5" />
              <span>{wifiSaving ? '연결 중...' : 'Wi-Fi 연결 및 저장'}</span>
            </button>

            <button
              type="button"
              disabled={!isConnected || isFlashing}
              onClick={() => void onDisconnectWifiOnDevice(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-300 rounded-md hover:bg-red-50 disabled:opacity-40"
            >
              <WifiOff className="w-3.5 h-3.5" />
              <span>Wi-Fi 초기화</span>
            </button>
          </div>

          {snapshot.wifiNetworks.length > 0 && (
            <div className="max-h-28 overflow-y-auto border border-slate-200 rounded divide-y divide-slate-100">
              {snapshot.wifiNetworks.map((ap) => (
                <button
                  key={ap.ssid}
                  type="button"
                  onClick={() => setWifiSsid(ap.ssid)}
                  className="w-full px-3 py-1.5 text-xs flex items-center justify-between hover:bg-blue-50 text-left"
                >
                  <span className="font-medium text-slate-800">{ap.ssid}</span>
                  <span className="font-mono text-slate-500">
                    {ap.rssi}dBm · {ap.secure ? '암호화' : '개방'}
                  </span>
                </button>
              ))}
            </div>
          )}

          {wifiMessage && <p className="text-xs text-slate-700 font-medium">{wifiMessage}</p>}
        </div>
      </div>

      {/* Pomodoro Timer Individual Settings */}
      <div className="p-4 bg-white border border-slate-200 rounded-md space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">뽀모도로 타이머 개별 설정</h3>
          <span className="text-xs text-slate-500">
            보드 설정(SET_CONFIG)과 함께 저장되어 뽀모도로 화면에 즉시 반영됩니다.
          </span>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-slate-600 space-y-1">
            <span>집중 시간 (분, 1~180)</span>
            <input
              type="number"
              min={1}
              max={180}
              value={focusMinInput}
              onChange={(e) =>
                setFocusMinInput(Math.max(1, Math.min(180, Number(e.target.value) || 25)))
              }
              className="block w-32 px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded"
            />
          </label>

          <label className="text-xs text-slate-600 space-y-1">
            <span>휴식 시간 (분, 1~60)</span>
            <input
              type="number"
              min={1}
              max={60}
              value={breakMinInput}
              onChange={(e) =>
                setBreakMinInput(Math.max(1, Math.min(60, Number(e.target.value) || 5)))
              }
              className="block w-32 px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded"
            />
          </label>

          <button
            type="button"
            disabled={isFlashing}
            onClick={() => void onUpdatePomodoroDurations(focusMinInput, breakMinInput)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium text-white bg-slate-800 rounded-md hover:bg-slate-900 disabled:opacity-40"
          >
            <span>뽀모도로 설정 저장 및 기기 적용</span>
          </button>
        </div>
      </div>

      {/* Google Calendar (.ics) Circular Dashboard Sync */}
      <div className="p-4 bg-white border border-slate-200 rounded-md space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-emerald-600" />
            <h3 className="text-sm font-semibold text-slate-900">
              구글 캘린더 일정 연동 (뽀모도로 → 좌/우 스와이프)
            </h3>
          </div>
          <span className="text-xs text-slate-500">
            위/아래 끝 스와이프: 매크로 ↔ 뽀모도로 · 좌/우 스와이프: 뽀모도로 ↔ 캘린더
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[1fr_144px] gap-4 items-center">
          <div className="space-y-3">
            <p className="text-xs text-slate-600 leading-relaxed">
              Google 캘린더 설정 → <strong>iCal 형식의 비공개 주소(.ics)</strong>를 붙여넣으면
              가장 가까운 일정(D-Day / 당일 남은 시간)과 다음 일정을 360×360 원형 화면으로 렌더링해
              보드에 전송합니다.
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

      {/* Pomodoro Timer Individual Settings */}
      <div className="p-4 bg-white border border-slate-200 rounded-md space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">뽀모도로 타이머 개별 설정</h3>
          <span className="text-xs text-slate-500">
            보드 설정(SET_CONFIG)과 함께 저장되어 뽀모도로 화면에 즉시 반영됩니다.
          </span>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-slate-600 space-y-1">
            <span>집중 시간 (분, 1~180)</span>
            <input
              type="number"
              min={1}
              max={180}
              value={focusMinInput}
              onChange={(e) =>
                setFocusMinInput(Math.max(1, Math.min(180, Number(e.target.value) || 25)))
              }
              className="block w-32 px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded"
            />
          </label>

          <label className="text-xs text-slate-600 space-y-1">
            <span>휴식 시간 (분, 1~60)</span>
            <input
              type="number"
              min={1}
              max={60}
              value={breakMinInput}
              onChange={(e) =>
                setBreakMinInput(Math.max(1, Math.min(60, Number(e.target.value) || 5)))
              }
              className="block w-32 px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded"
            />
          </label>

          <button
            type="button"
            disabled={isFlashing}
            onClick={() => void onUpdatePomodoroDurations(focusMinInput, breakMinInput)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium text-white bg-slate-800 rounded-md hover:bg-slate-900 disabled:opacity-40"
          >
            <span>뽀모도로 설정 저장 및 기기 적용</span>
          </button>
        </div>
      </div>

      {/* Controls: Auto-reconnect, Test Connection, Device Reset */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-4 bg-white border border-slate-200 rounded-md space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">연결 유지 및 통신 테스트</h3>

          <label className="flex items-center justify-between text-sm text-slate-700 cursor-pointer">
            <span>USB 분리 후 자동 재연결 시도 (3초 주기)</span>
            <input
              type="checkbox"
              checked={snapshot.autoReconnect}
              onChange={(e) => onToggleAutoReconnect(e.target.checked)}
              className="rounded border-slate-300 text-blue-600"
            />
          </label>

          <div className="pt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!isConnected || busy || isFlashing}
              onClick={handleTest}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              <PlugZap className="w-4 h-4" />
              <span>연결 테스트 (HELLO)</span>
            </button>

            <button
              type="button"
              disabled={busy || isFlashing || !snapshot.selectedPortPath}
              onClick={() => onConnect(snapshot.selectedPortPath || undefined)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-4 h-4" />
              <span>재연결</span>
            </button>
          </div>

          {testResult && (
            <p className="text-xs font-mono text-slate-700 pt-1">{testResult}</p>
          )}
        </div>

        <div className="p-4 bg-white border border-slate-200 rounded-md space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">기기 설정 초기화 및 복구</h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            기기에 적용된 설정에 문제가 발생하면 기기 내부 설정 데이터만 삭제하고 PC 원본 설정을 다시
            전송할 수 있습니다. 펌웨어 및 PC 원본 설정은 유지됩니다.
          </p>
          <div className="pt-1">
            <button
              type="button"
              disabled={!isConnected || isFlashing}
              onClick={onRequestResetModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-red-700 bg-white border border-red-300 rounded-md hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-4 h-4" />
              <span>기기 설정 초기화</span>
            </button>
          </div>
        </div>
      </div>

      {/* Pomodoro Timer Individual Settings */}
      <div className="p-4 bg-white border border-slate-200 rounded-md space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">뽀모도로 타이머 개별 설정</h3>
          <span className="text-xs text-slate-500">
            보드 설정(SET_CONFIG)과 함께 저장되어 뽀모도로 화면에 즉시 반영됩니다.
          </span>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-slate-600 space-y-1">
            <span>집중 시간 (분, 1~180)</span>
            <input
              type="number"
              min={1}
              max={180}
              value={focusMinInput}
              onChange={(e) =>
                setFocusMinInput(Math.max(1, Math.min(180, Number(e.target.value) || 25)))
              }
              className="block w-32 px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded"
            />
          </label>

          <label className="text-xs text-slate-600 space-y-1">
            <span>휴식 시간 (분, 1~60)</span>
            <input
              type="number"
              min={1}
              max={60}
              value={breakMinInput}
              onChange={(e) =>
                setBreakMinInput(Math.max(1, Math.min(60, Number(e.target.value) || 5)))
              }
              className="block w-32 px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded"
            />
          </label>

          <button
            type="button"
            disabled={isFlashing}
            onClick={() => void onUpdatePomodoroDurations(focusMinInput, breakMinInput)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium text-white bg-slate-800 rounded-md hover:bg-slate-900 disabled:opacity-40"
          >
            <span>뽀모도로 설정 저장 및 기기 적용</span>
          </button>
        </div>
      </div>

      {/* Firmware Management (ESP32-S3 Initial Install & Update) */}
      <FirmwareManagementSection
        snapshot={snapshot}
        selectedPortFromDevicePanel={selectedPort}
        onSelectPortFromFirmware={(port) => setSelectedPort(port)}
        onScanPorts={onScanPorts}
        onFlashingStateChange={onFlashingStateChange}
        onPostFlashReconnect={onPostFlashReconnect}
        onApplyPcConfigToDevice={onApplyPcConfigToDevice}
        onLogFirmwareEvent={onLogFirmwareEvent}
      />

      {/* Connected Hardware Details */}
      {snapshot.deviceInfo && (
        <div className="p-4 bg-white border border-slate-200 rounded-md">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">연결된 기기 상세 정보</h3>
          <dl className="grid grid-cols-2 md:grid-cols-4 gap-y-3 gap-x-6 text-xs">
            <div>
              <dt className="text-slate-500">보드 모델</dt>
              <dd className="mt-0.5 font-mono text-slate-900">{snapshot.deviceInfo.boardModel}</dd>
            </div>
            <div>
              <dt className="text-slate-500">MCU</dt>
              <dd className="mt-0.5 font-mono text-slate-900">{snapshot.deviceInfo.mcu}</dd>
            </div>
            <div>
              <dt className="text-slate-500">디스플레이</dt>
              <dd className="mt-0.5 font-mono text-slate-900">{snapshot.deviceInfo.displayResolution}</dd>
            </div>
            <div>
              <dt className="text-slate-500">USB HID 지원</dt>
              <dd className="mt-0.5 font-medium text-slate-900">
                {snapshot.deviceInfo.hidSupported ? '활성화됨' : '미활성 (PC 실행 모드 사용)'}
              </dd>
            </div>
            {snapshot.deviceStatus && (
              <>
                <div>
                  <dt className="text-slate-500">디스플레이 / 터치 상태</dt>
                  <dd className="mt-0.5 font-mono text-slate-900">
                    DISP:{snapshot.deviceStatus.displayReady ? 'OK' : 'UNVERIFIED'} / TOUCH:
                    {snapshot.deviceStatus.touchReady ? 'OK' : 'UNVERIFIED'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">가용 Heap / PSRAM</dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-slate-900">
                    {Math.round(snapshot.deviceStatus.freeHeapBytes / 1024)}KB /{' '}
                    {Math.round(snapshot.deviceStatus.freePsramBytes / 1024)}KB
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">기기 저장 설정</dt>
                  <dd className="mt-0.5 font-mono text-slate-900">
                    {snapshot.deviceStatus.hasStoredConfig
                      ? `${snapshot.deviceStatus.activeProfileId} (v${snapshot.deviceStatus.configSchemaVersion})`
                      : '저장된 설정 없음'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">가동 시간</dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-slate-900">
                    {Math.floor(snapshot.deviceStatus.uptimeMs / 1000)}초
                  </dd>
                </div>
              </>
            )}
          </dl>
        </div>
      )}
    </div>
  );
};
