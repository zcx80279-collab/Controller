import {
  DiagnosticLogEntry,
  LastCommResult,
  LogLevel,
  ProtocolCommand,
} from '../shared/types';

const MAX_LOG_ENTRIES = 300;
const TRAFFIC_RETENTION_SECONDS = 120;

export interface UsbTrafficBucket {
  timestampSec: number;
  label: string;
  txBytes: number;
  rxBytes: number;
  txBps: number;
  rxBps: number;
  txPackets: number;
  rxPackets: number;
}

export interface UsbTrafficSummary {
  currentTxBps: number;
  currentRxBps: number;
  peakTxBps: number;
  peakRxBps: number;
  totalTxBytes: number;
  totalRxBytes: number;
  totalTxPackets: number;
  totalRxPackets: number;
  lastPacketAt: string | null;
}

export interface UsbTrafficSnapshot {
  buckets: UsbTrafficBucket[];
  summary: UsbTrafficSummary;
}

export class DiagnosticsManager {
  private logs: DiagnosticLogEntry[] = [];
  private lastComm: LastCommResult = {
    command: null,
    requestId: null,
    success: null,
    latencyMs: null,
    timestamp: null,
    summary: '아직 USB 통신 이력이 없습니다.',
  };
  private lastError: string | null = null;
  private listeners = new Set<() => void>();
  private trafficListeners = new Set<() => void>();

  private trafficBuckets = new Map<
    number,
    { txBytes: number; rxBytes: number; txPackets: number; rxPackets: number }
  >();
  private peakTxBps = 0;
  private peakRxBps = 0;
  private totalTxBytes = 0;
  private totalRxBytes = 0;
  private totalTxPackets = 0;
  private totalRxPackets = 0;
  private lastPacketAt: string | null = null;

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public subscribeTraffic(listener: () => void): () => void {
    this.trafficListeners.add(listener);
    return () => this.trafficListeners.delete(listener);
  }

  private emit(): void {
    this.listeners.forEach((fn) => fn());
  }

  private emitTraffic(): void {
    this.trafficListeners.forEach((fn) => fn());
  }

  public log(
    level: LogLevel,
    source: DiagnosticLogEntry['source'],
    message: string,
    details?: string
  ): void {
    const entry: DiagnosticLogEntry = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      level,
      source,
      message,
      details,
    };
    this.logs = [entry, ...this.logs].slice(0, MAX_LOG_ENTRIES);
    if (level === LogLevel.ERROR) {
      this.lastError = details ? `${message} (${details})` : message;
    }
    this.emit();
  }

  public recordPacketTraffic(
    direction: 'TX' | 'RX',
    bytes: number,
    _command?: string
  ): void {
    if (!Number.isFinite(bytes) || bytes <= 0) return;
    const cleanBytes = Math.round(bytes);
    const nowMs = Date.now();
    const sec = Math.floor(nowMs / 1000);

    const bucket = this.trafficBuckets.get(sec) ?? {
      txBytes: 0,
      rxBytes: 0,
      txPackets: 0,
      rxPackets: 0,
    };

    if (direction === 'TX') {
      bucket.txBytes += cleanBytes;
      bucket.txPackets += 1;
      this.totalTxBytes += cleanBytes;
      this.totalTxPackets += 1;
      const bps = bucket.txBytes * 8;
      if (bps > this.peakTxBps) this.peakTxBps = bps;
    } else {
      bucket.rxBytes += cleanBytes;
      bucket.rxPackets += 1;
      this.totalRxBytes += cleanBytes;
      this.totalRxPackets += 1;
      const bps = bucket.rxBytes * 8;
      if (bps > this.peakRxBps) this.peakRxBps = bps;
    }

    this.trafficBuckets.set(sec, bucket);
    this.lastPacketAt = new Date(nowMs).toISOString();

    // Prune buckets older than retention window
    const cutoff = sec - TRAFFIC_RETENTION_SECONDS;
    for (const key of this.trafficBuckets.keys()) {
      if (key < cutoff) {
        this.trafficBuckets.delete(key);
      }
    }

    this.emitTraffic();
  }

  public getTrafficSnapshot(windowSeconds = 60): UsbTrafficSnapshot {
    const safeWindow = Math.max(10, Math.min(120, Math.round(windowSeconds)));
    const nowSec = Math.floor(Date.now() / 1000);
    const startSec = nowSec - (safeWindow - 1);
    const buckets: UsbTrafficBucket[] = [];

    for (let s = startSec; s <= nowSec; s++) {
      const raw = this.trafficBuckets.get(s);
      const txBytes = raw?.txBytes ?? 0;
      const rxBytes = raw?.rxBytes ?? 0;
      const txPackets = raw?.txPackets ?? 0;
      const rxPackets = raw?.rxPackets ?? 0;
      buckets.push({
        timestampSec: s,
        label: new Date(s * 1000).toLocaleTimeString('ko-KR', {
          hour12: false,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
        txBytes,
        rxBytes,
        txBps: txBytes * 8,
        rxBps: rxBytes * 8,
        txPackets,
        rxPackets,
      });
    }

    const latest = buckets[buckets.length - 1];
    return {
      buckets,
      summary: {
        currentTxBps: latest?.txBps ?? 0,
        currentRxBps: latest?.rxBps ?? 0,
        peakTxBps: this.peakTxBps,
        peakRxBps: this.peakRxBps,
        totalTxBytes: this.totalTxBytes,
        totalRxBytes: this.totalRxBytes,
        totalTxPackets: this.totalTxPackets,
        totalRxPackets: this.totalRxPackets,
        lastPacketAt: this.lastPacketAt,
      },
    };
  }

  public clearTrafficStats(): void {
    this.trafficBuckets.clear();
    this.peakTxBps = 0;
    this.peakRxBps = 0;
    this.totalTxBytes = 0;
    this.totalRxBytes = 0;
    this.totalTxPackets = 0;
    this.totalRxPackets = 0;
    this.lastPacketAt = null;
    this.emitTraffic();
  }

  public recordCommResult(result: {
    command: ProtocolCommand;
    requestId: string;
    success: boolean;
    latencyMs: number;
    summary: string;
  }): void {
    this.lastComm = {
      ...result,
      timestamp: new Date().toISOString(),
    };
    if (!result.success) {
      this.lastError = result.summary;
    }
    this.emit();
  }

  public clearError(): void {
    this.lastError = null;
    this.emit();
  }

  public clearLogs(): void {
    this.logs = [];
    this.emit();
  }

  public getLogs(): DiagnosticLogEntry[] {
    return this.logs;
  }

  public getLastComm(): LastCommResult {
    return this.lastComm;
  }

  public getLastError(): string | null {
    return this.lastError;
  }

  public exportDiagnosticReport(extraContext: Record<string, unknown>): string {
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        lastComm: this.lastComm,
        lastError: this.lastError,
        usbTraffic: this.getTrafficSnapshot(60).summary,
        context: extraContext,
        logs: this.logs,
      },
      null,
      2
    );
  }
}
