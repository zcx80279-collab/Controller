import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  Pause,
  Play,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { DiagnosticLogEntry, LastCommResult, LogLevel } from '../shared/types';
import { DeviceSnapshot } from '../modules/DeviceManager';
import { UsbTrafficSnapshot } from '../modules/DiagnosticsManager';

interface DiagnosticsPanelProps {
  snapshot: DeviceSnapshot;
  lastComm: LastCommResult;
  lastError: string | null;
  logs: DiagnosticLogEntry[];
  trafficSnapshot: UsbTrafficSnapshot;
  onClearLogs: () => void;
  onClearTraffic: () => void;
  onExportReport: () => void;
}

const LEVEL_COLOR: Record<LogLevel, string> = {
  [LogLevel.INFO]: 'text-slate-600',
  [LogLevel.WARN]: 'text-amber-700',
  [LogLevel.ERROR]: 'text-red-700',
  [LogLevel.TX]: 'text-blue-700',
  [LogLevel.RX]: 'text-emerald-700',
};

const ALL_SOURCES: Array<DiagnosticLogEntry['source']> = [
  'Protocol',
  'DeviceManager',
  'MacroEngine',
  'ConfigManager',
  'ProfileManager',
  'PresetManager',
  'DisplayManager',
  'FirmwareManager',
  'DiagnosticsManager',
];

export function formatBps(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return '0 bps';
  if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(2)} Mbps`;
  if (bps >= 1_000) return `${(bps / 1_000).toFixed(1)} kbps`;
  return `${Math.round(bps)} bps`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${Math.round(bytes)} B`;
}

function formatLogTimeWithMs(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

function niceBpsCeiling(rawMax: number): number {
  const floor = Math.max(1000, rawMax);
  const magnitude = Math.pow(10, Math.floor(Math.log10(floor)));
  const normalized = floor / magnitude;
  let step = 10;
  if (normalized <= 1.2) step = 1.2;
  else if (normalized <= 2) step = 2;
  else if (normalized <= 4) step = 4;
  else if (normalized <= 5) step = 5;
  else if (normalized <= 8) step = 8;
  return Math.ceil(step * magnitude);
}

export const DiagnosticsPanel: React.FC<DiagnosticsPanelProps> = ({
  snapshot,
  lastComm,
  lastError,
  logs,
  trafficSnapshot,
  onClearLogs,
  onClearTraffic,
  onExportReport,
}) => {
  const [levelFilter, setLevelFilter] = useState<'ALL' | LogLevel>('ALL');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | DiagnosticLogEntry['source']>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [windowSeconds, setWindowSeconds] = useState<30 | 60>(60);
  const [pausedTraffic, setPausedTraffic] = useState<UsbTrafficSnapshot | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const activeTraffic = pausedTraffic ?? trafficSnapshot;
  const visibleBuckets = useMemo(() => {
    const list = activeTraffic.buckets;
    return list.slice(-windowSeconds);
  }, [activeTraffic.buckets, windowSeconds]);

  const maxBps = useMemo(() => {
    const peak = visibleBuckets.reduce(
      (acc, b) => Math.max(acc, b.txBps, b.rxBps),
      0
    );
    return niceBpsCeiling(peak);
  }, [visibleBuckets]);

  const levelCounts = useMemo(() => {
    const counts: Record<'ALL' | LogLevel, number> = {
      ALL: logs.length,
      [LogLevel.INFO]: 0,
      [LogLevel.TX]: 0,
      [LogLevel.RX]: 0,
      [LogLevel.WARN]: 0,
      [LogLevel.ERROR]: 0,
    };
    for (const entry of logs) {
      counts[entry.level] = (counts[entry.level] ?? 0) + 1;
    }
    return counts;
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((entry) => {
      if (levelFilter !== 'ALL' && entry.level !== levelFilter) return false;
      if (sourceFilter !== 'ALL' && entry.source !== sourceFilter) return false;
      if (q) {
        const hay = `${entry.source} ${entry.level} ${entry.message} ${entry.details ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, levelFilter, sourceFilter, searchQuery]);

  const hasActiveFilters = levelFilter !== 'ALL' || sourceFilter !== 'ALL' || searchQuery.trim().length > 0;

  // SVG chart geometry
  const svgW = 760;
  const svgH = 176;
  const padLeft = 66;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 24;
  const plotW = svgW - padLeft - padRight;
  const plotH = svgH - padTop - padBottom;

  const chartPoints = useMemo(() => {
    const n = visibleBuckets.length;
    if (n === 0) return { txLine: '', rxLine: '', txArea: '', rxArea: '', coords: [] as Array<{ x: number; txY: number; rxY: number }> };

    const coords = visibleBuckets.map((b, idx) => {
      const x = padLeft + (n === 1 ? plotW : (idx / (n - 1)) * plotW);
      const txY = padTop + plotH - (Math.min(b.txBps, maxBps) / maxBps) * plotH;
      const rxY = padTop + plotH - (Math.min(b.rxBps, maxBps) / maxBps) * plotH;
      return { x, txY, rxY };
    });

    const txLine = coords.map((c) => `${c.x.toFixed(1)},${c.txY.toFixed(1)}`).join(' ');
    const rxLine = coords.map((c) => `${c.x.toFixed(1)},${c.rxY.toFixed(1)}`).join(' ');
    const baseY = (padTop + plotH).toFixed(1);
    const firstX = coords[0].x.toFixed(1);
    const lastX = coords[coords.length - 1].x.toFixed(1);

    const txArea = `${firstX},${baseY} ${txLine} ${lastX},${baseY}`;
    const rxArea = `${firstX},${baseY} ${rxLine} ${lastX},${baseY}`;

    return { txLine, rxLine, txArea, rxArea, coords };
  }, [visibleBuckets, maxBps, plotW, plotH]);

  const hoveredBucket =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < visibleBuckets.length
      ? visibleBuckets[hoverIdx]
      : null;
  const hoveredCoord =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < chartPoints.coords.length
      ? chartPoints.coords[hoverIdx]
      : null;

  const isTrafficActive =
    activeTraffic.summary.currentTxBps > 0 || activeTraffic.summary.currentRxBps > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">기기 진단 및 통신 로그</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            USB 연결 상태, 실시간 패킷 송수신 속도(bps), 프로토콜 V2 송수신 결과 및 로그를 확인합니다.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onExportReport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>진단 리포트 내보내기</span>
          </button>
          <button
            type="button"
            onClick={onClearLogs}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-4 h-4" />
            <span>로그 비우기</span>
          </button>
        </div>
      </div>

      {/* Telemetry summary cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 bg-white border border-slate-200 rounded-md">
          <div className="text-xs text-slate-500">USB 연결 상태 / 계층</div>
          <div className="mt-1 text-sm font-mono font-medium text-slate-900">
            {snapshot.connectionState} · {snapshot.runtimeTransport}
          </div>
        </div>
        <div className="p-4 bg-white border border-slate-200 rounded-md">
          <div className="text-xs text-slate-500">마지막 통신 결과</div>
          <div className="mt-1 text-sm text-slate-900 truncate" title={lastComm.summary}>
            {lastComm.summary}
          </div>
          {lastComm.latencyMs !== null && (
            <div className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
              명령: {lastComm.command} · {lastComm.latencyMs}ms
            </div>
          )}
        </div>
        <div className="p-4 bg-white border border-slate-200 rounded-md">
          <div className="text-xs text-slate-500">펌웨어 버전 / 실물 검증 상태</div>
          <div className="mt-1 text-sm font-mono text-slate-900">
            {snapshot.deviceInfo
              ? `${snapshot.deviceInfo.firmwareVersion} (${
                  snapshot.deviceInfo.hardwareVerified ? '검증됨' : '실물 미검증'
                })`
              : '기기 미연결'}
          </div>
        </div>
        <div className="p-4 bg-white border border-slate-200 rounded-md">
          <div className="text-xs text-slate-500">최근 오류 메시지</div>
          <div className="mt-1 text-sm text-slate-900 truncate" title={lastError ?? '없음'}>
            {lastError ? <span className="text-red-700">{lastError}</span> : '기록된 오류 없음'}
          </div>
        </div>
      </div>

      {/* Real-time USB Packet TX/RX Speed (bps) Monitoring Graph */}
      <div className="bg-white border border-slate-200 rounded-md p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Activity className="w-4 h-4 text-blue-600" />
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  실시간 USB 통신 패킷 송수신 속도 (bps)
                </h3>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono font-semibold rounded border ${
                    pausedTraffic
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : isTrafficActive
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-50 text-slate-600 border-slate-200'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      pausedTraffic
                        ? 'bg-amber-500'
                        : isTrafficActive
                          ? 'bg-emerald-500 animate-pulse'
                          : 'bg-slate-400'
                    }`}
                  />
                  {pausedTraffic ? 'PAUSED' : 'LIVE'}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                최근 {windowSeconds}초 동안의 초당 송신(TX)·수신(RX) 비트레이트 추이를 모니터링합니다.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-md border border-slate-200">
              {([30, 60] as const).map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setWindowSeconds(sec)}
                  className={`px-2 py-1 text-xs font-mono rounded transition-colors ${
                    windowSeconds === sec
                      ? 'bg-white text-slate-900 shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {sec}초
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setPausedTraffic((prev) => (prev ? null : trafficSnapshot))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
            >
              {pausedTraffic ? <Play className="w-3.5 h-3.5 text-emerald-600" /> : <Pause className="w-3.5 h-3.5" />}
              <span>{pausedTraffic ? '실시간 재개' : '일시정지'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPausedTraffic(null);
                onClearTraffic();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>통계 초기화</span>
            </button>
          </div>
        </div>

        {/* Live TX/RX Telemetry Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3 rounded-md bg-blue-50/70 border border-blue-200/80">
            <div className="flex items-center justify-between text-xs text-blue-700 font-medium">
              <span className="inline-flex items-center gap-1">
                <ArrowUpRight className="w-3.5 h-3.5" />
                송신 속도 (TX)
              </span>
              <span className="font-mono text-[10px] text-blue-600">
                최고 {formatBps(activeTraffic.summary.peakTxBps)}
              </span>
            </div>
            <div className="mt-1 text-base font-mono font-bold tabular-nums text-blue-900">
              {formatBps(activeTraffic.summary.currentTxBps)}
            </div>
          </div>

          <div className="p-3 rounded-md bg-emerald-50/70 border border-emerald-200/80">
            <div className="flex items-center justify-between text-xs text-emerald-700 font-medium">
              <span className="inline-flex items-center gap-1">
                <ArrowDownLeft className="w-3.5 h-3.5" />
                수신 속도 (RX)
              </span>
              <span className="font-mono text-[10px] text-emerald-600">
                최고 {formatBps(activeTraffic.summary.peakRxBps)}
              </span>
            </div>
            <div className="mt-1 text-base font-mono font-bold tabular-nums text-emerald-900">
              {formatBps(activeTraffic.summary.currentRxBps)}
            </div>
          </div>

          <div className="p-3 rounded-md bg-slate-50 border border-slate-200">
            <div className="text-xs text-slate-600 font-medium">누적 송신 패킷 (TX)</div>
            <div className="mt-1 text-sm font-mono font-semibold tabular-nums text-slate-900">
              {activeTraffic.summary.totalTxPackets.toLocaleString()}건 · {formatBytes(activeTraffic.summary.totalTxBytes)}
            </div>
          </div>

          <div className="p-3 rounded-md bg-slate-50 border border-slate-200">
            <div className="text-xs text-slate-600 font-medium">누적 수신 패킷 (RX)</div>
            <div className="mt-1 text-sm font-mono font-semibold tabular-nums text-slate-900">
              {activeTraffic.summary.totalRxPackets.toLocaleString()}건 · {formatBytes(activeTraffic.summary.totalRxBytes)}
            </div>
          </div>
        </div>

        {/* Interactive Dual-Series SVG Chart */}
        <div className="relative bg-slate-50/80 border border-slate-200 rounded-md p-2">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="w-full h-44 select-none overflow-visible"
            role="img"
            aria-label="실시간 USB 통신 패킷 송수신 속도(bps) 그래프"
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              if (rect.width <= 0 || visibleBuckets.length === 0) return;
              const svgX = ((e.clientX - rect.left) / rect.width) * svgW;
              const rel = (svgX - padLeft) / plotW;
              const idx = Math.round(rel * (visibleBuckets.length - 1));
              setHoverIdx(Math.max(0, Math.min(visibleBuckets.length - 1, idx)));
            }}
            onMouseLeave={() => setHoverIdx(null)}
          >
            {/* Horizontal grid lines & Y-axis labels */}
            {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
              const y = padTop + plotH * (1 - ratio);
              const val = Math.round(maxBps * ratio);
              return (
                <g key={ratio}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={svgW - padRight}
                    y2={y}
                    stroke={ratio === 0 ? '#CBD5E1' : '#E2E8F0'}
                    strokeDasharray={ratio === 0 ? undefined : '3 3'}
                    strokeWidth={1}
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-slate-500 text-[10px] font-mono"
                  >
                    {formatBps(val)}
                  </text>
                </g>
              );
            })}

            {/* X-axis time ticks */}
            {visibleBuckets.length > 1 && (
              <>
                <text
                  x={padLeft}
                  y={svgH - 5}
                  textAnchor="start"
                  className="fill-slate-400 text-[10px] font-mono"
                >
                  {visibleBuckets[0].label} (-{windowSeconds}s)
                </text>
                <text
                  x={padLeft + plotW / 2}
                  y={svgH - 5}
                  textAnchor="middle"
                  className="fill-slate-400 text-[10px] font-mono"
                >
                  {visibleBuckets[Math.floor(visibleBuckets.length / 2)].label}
                </text>
                <text
                  x={svgW - padRight}
                  y={svgH - 5}
                  textAnchor="end"
                  className="fill-slate-500 text-[10px] font-mono"
                >
                  {visibleBuckets[visibleBuckets.length - 1].label} (현재)
                </text>
              </>
            )}

            {/* Area fills */}
            {chartPoints.txArea && (
              <polygon points={chartPoints.txArea} fill="rgba(37, 99, 235, 0.12)" />
            )}
            {chartPoints.rxArea && (
              <polygon points={chartPoints.rxArea} fill="rgba(16, 185, 129, 0.12)" />
            )}

            {/* Polylines */}
            {chartPoints.txLine && (
              <polyline
                fill="none"
                stroke="#2563EB"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                points={chartPoints.txLine}
              />
            )}
            {chartPoints.rxLine && (
              <polyline
                fill="none"
                stroke="#10B981"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                points={chartPoints.rxLine}
              />
            )}

            {/* Hover crosshair & active points */}
            {hoveredCoord && (
              <g className="pointer-events-none">
                <line
                  x1={hoveredCoord.x}
                  y1={padTop}
                  x2={hoveredCoord.x}
                  y2={padTop + plotH}
                  stroke="#64748B"
                  strokeDasharray="3 3"
                  strokeWidth={1}
                />
                <circle
                  cx={hoveredCoord.x}
                  cy={hoveredCoord.txY}
                  r={3.5}
                  fill="#2563EB"
                  stroke="#FFFFFF"
                  strokeWidth={1.5}
                />
                <circle
                  cx={hoveredCoord.x}
                  cy={hoveredCoord.rxY}
                  r={3.5}
                  fill="#10B981"
                  stroke="#FFFFFF"
                  strokeWidth={1.5}
                />
              </g>
            )}
          </svg>

          {/* Legend & Hover Tooltip Bar */}
          <div className="mt-1 px-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                <span className="w-2.5 h-2.5 rounded-xs bg-blue-600 inline-block" />
                TX 송신 (PC → 기기)
              </span>
              <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" />
                RX 수신 (기기 → PC)
              </span>
            </div>

            <div className="font-mono text-[11px] text-slate-600 tabular-nums">
              {hoveredBucket ? (
                <span>
                  [{hoveredBucket.label}] TX: {formatBps(hoveredBucket.txBps)} ({hoveredBucket.txPackets}패킷/{hoveredBucket.txBytes}B) · RX: {formatBps(hoveredBucket.rxBps)} ({hoveredBucket.rxPackets}패킷/{hoveredBucket.rxBytes}B)
                </span>
              ) : (
                <span>그래프 위에 마우스를 올리면 초별 상세 패킷 통계를 확인할 수 있습니다.</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Filter bar + Log Table */}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900">모듈 및 프로토콜 로그</h3>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                표시: {filteredLogs.length} / {logs.length}건
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
              {(['ALL', LogLevel.INFO, LogLevel.TX, LogLevel.RX, LogLevel.WARN, LogLevel.ERROR] as const).map(
                (lv) => (
                  <button
                    key={lv}
                    type="button"
                    onClick={() => setLevelFilter(lv)}
                    className={`px-2.5 py-1 text-xs font-mono rounded transition-colors whitespace-nowrap shrink-0 ${
                      levelFilter === lv
                        ? 'bg-white text-slate-900 shadow-xs font-medium'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {lv === 'ALL' ? '전체' : lv} ({levelCounts[lv]})
                  </button>
                )
              )}
            </div>
          </div>

          {/* Module & Keyword Search Filters */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="로그 내용, 명령어(SET_CONFIG), requestId, 오류 검색..."
                className="w-full pl-8 pr-8 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="검색어 지우기"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as 'ALL' | DiagnosticLogEntry['source'])}
              aria-label="모듈 필터"
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-800 focus:outline-none focus:border-blue-500"
            >
              <option value="ALL">전체 모듈</option>
              {ALL_SOURCES.map((src) => (
                <option key={src} value={src}>
                  {src}
                </option>
              ))}
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setLevelFilter('ALL');
                  setSourceFilter('ALL');
                  setSearchQuery('');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" />
                <span>필터 초기화</span>
              </button>
            )}
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            {logs.length === 0
              ? '기록된 로그 항목이 없습니다.'
              : '선택한 필터 조건에 일치하는 로그 항목이 없습니다.'}
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 sticky top-0">
                <tr>
                  <th className="py-2 px-4 font-medium w-32">시각</th>
                  <th className="py-2 px-3 font-medium w-16">레벨</th>
                  <th className="py-2 px-3 font-medium w-36">모듈</th>
                  <th className="py-2 px-4 font-medium">내용</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-mono">
                {filteredLogs.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50">
                    <td className="py-2 px-4 tabular-nums text-slate-500 whitespace-nowrap">
                      {formatLogTimeWithMs(entry.timestamp)}
                    </td>
                    <td className={`py-2 px-3 font-semibold whitespace-nowrap ${LEVEL_COLOR[entry.level]}`}>
                      {entry.level}
                    </td>
                    <td className="py-2 px-3 text-slate-700 whitespace-nowrap">{entry.source}</td>
                    <td className="py-2 px-4 font-sans text-slate-800">
                      <div>{entry.message}</div>
                      {entry.details && (
                        <div className="text-slate-500 font-mono mt-0.5 break-all">{entry.details}</div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
