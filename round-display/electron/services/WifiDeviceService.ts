import * as dns from 'dns';
import * as net from 'net';
import * as os from 'os';
import {
  DeviceCompactConfig,
  DeviceInfo,
  DeviceStatus,
  ImageUploadProgressEvent,
  PageImageUploadPayload,
  ProtocolCommand,
  ProtocolMessage,
  WifiApCandidate,
  WifiDeviceStatus,
  WifiHostCandidate,
} from '../../src/shared/types';
import {
  buildProtocolMessage,
  encodeProtocolFrame,
  ProtocolStreamParser,
} from '../../src/shared/protocol';

export const DEFAULT_WIFI_PORT = 36360;
export const DEFAULT_WIFI_HOST = 'roundmacro.local';

type DeviceEvent = {
  type: 'disconnected' | 'reconnected' | 'error' | 'macro_event' | 'traffic';
  payload?: unknown;
};

type PendingCall = {
  resolve: (msg: ProtocolMessage) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
};

export class WifiDeviceService {
  private socket: net.Socket | null = null;
  private parser = new ProtocolStreamParser();
  private pending = new Map<string, PendingCall>();
  private eventListeners = new Set<(event: DeviceEvent) => void>();
  private manualDisconnect = false;

  public onEvent(listener: (event: DeviceEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  private emit(event: DeviceEvent): void {
    this.eventListeners.forEach((fn) => fn(event));
  }

  public isConnected(): boolean {
    return Boolean(this.socket && !this.socket.destroyed && this.socket.writable);
  }

  public async connect(
    host: string,
    port = DEFAULT_WIFI_PORT
  ): Promise<{ ok: boolean; info?: DeviceInfo; error?: string }> {
    await this.disconnect();

    const targetHost = host.trim();
    if (!targetHost) {
      return { ok: false, error: 'Wi-Fi IP 주소 또는 호스트명을 입력해 주세요.' };
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return { ok: false, error: '유효하지 않은 TCP 포트 번호입니다.' };
    }

    this.manualDisconnect = false;

    try {
      const sock = new net.Socket();
      sock.setNoDelay(true);
      sock.setKeepAlive(true, 10000);

      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => {
          sock.destroy();
          reject(new Error(`${targetHost}:${port} 연결 시간 초과 (3500ms)`));
        }, 3500);

        sock.once('connect', () => {
          clearTimeout(timeout);
          resolve();
        });

        sock.once('error', (err) => {
          clearTimeout(timeout);
          reject(err);
        });

        sock.connect(port, targetHost);
      });

      this.socket = sock;
      this.parser.reset();

      sock.on('data', (buf: Buffer) => {
        if (buf.byteLength > 0) {
          this.emit({ type: 'traffic', payload: { direction: 'RX', bytes: buf.byteLength } });
        }
        const frames = this.parser.pushChunk(buf.toString('utf8'));
        for (const frame of frames) {
          if (!frame.ok || !frame.message) continue;
          this.handleMessage(frame.message);
        }
      });

      sock.on('close', () => {
        const wasManual = this.manualDisconnect;
        this.rejectAllPending('Wi-Fi 연결이 종료되었습니다.');
        this.socket = null;
        if (!wasManual) {
          this.emit({ type: 'disconnected' });
        }
      });

      sock.on('error', (err) => {
        if (!this.manualDisconnect) {
          this.emit({ type: 'error', payload: err.message });
        }
      });

      await this.sendRequest(ProtocolCommand.HELLO, { client: 'RoundMacroControllerV2-WiFi' });
      const infoRes = await this.sendRequest(ProtocolCommand.GET_INFO);
      const info = infoRes.data as unknown as DeviceInfo;

      return { ok: true, info };
    } catch (err) {
      await this.disconnect();
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  public async disconnect(): Promise<void> {
    this.manualDisconnect = true;
    this.rejectAllPending('Wi-Fi 연결을 해제했습니다.');
    if (this.socket) {
      try {
        this.socket.destroy();
      } catch {
        // Ignore socket destroy error
      }
      this.socket = null;
    }
    this.parser.reset();
  }

  public async discoverDevices(port = DEFAULT_WIFI_PORT): Promise<WifiHostCandidate[]> {
    const found = new Map<string, WifiHostCandidate>();

    // 1. Try mDNS hostname resolution first
    try {
      const mdns = await new Promise<{ address: string }>((resolve, reject) => {
        dns.lookup(DEFAULT_WIFI_HOST, { family: 4 }, (err, address) => {
          if (err || !address) reject(err ?? new Error('mDNS not found'));
          else resolve({ address });
        });
      });
      const probe = await this.probeTcpDevice(mdns.address, port, 700);
      if (probe.ok) {
        found.set(mdns.address, {
          host: mdns.address,
          port,
          source: 'MDNS',
          deviceName: probe.deviceName,
          latencyMs: probe.latencyMs,
        });
      }
    } catch {
      // mDNS lookup optional
    }

    // 2. Scan local IPv4 /24 subnets for port 36360
    const prefixes = new Set<string>();
    const ifaces = os.networkInterfaces();
    for (const entries of Object.values(ifaces)) {
      if (!entries) continue;
      for (const info of entries) {
        if (info.family === 'IPv4' && !info.internal && info.address) {
          const parts = info.address.split('.');
          if (parts.length === 4 && parts[0] !== '169' && parts[0] !== '100') {
            prefixes.add(`${parts[0]}.${parts[1]}.${parts[2]}`);
          }
        }
      }
    }

    const targets: string[] = [];
    for (const prefix of prefixes) {
      for (let i = 1; i <= 254; i++) {
        const ip = `${prefix}.${i}`;
        if (!found.has(ip)) {
          targets.push(ip);
        }
      }
    }

    const batchSize = 64;
    for (let i = 0; i < targets.length; i += batchSize) {
      const batch = targets.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map(async (ip) => ({ ip, ...(await this.probeTcpDevice(ip, port, 280)) }))
      );
      for (const res of results) {
        if (res.ok) {
          found.set(res.ip, {
            host: res.ip,
            port,
            source: 'SUBNET_SCAN',
            deviceName: res.deviceName,
            latencyMs: res.latencyMs,
          });
        }
      }
    }

    return Array.from(found.values());
  }

  private probeTcpDevice(
    host: string,
    port: number,
    timeoutMs: number
  ): Promise<{ ok: boolean; deviceName?: string; latencyMs?: number }> {
    return new Promise((resolve) => {
      const started = Date.now();
      const sock = new net.Socket();
      let settled = false;

      const finish = (ok: boolean, deviceName?: string) => {
        if (settled) return;
        settled = true;
        try {
          sock.destroy();
        } catch {
          // ignore
        }
        resolve(ok ? { ok: true, deviceName, latencyMs: Date.now() - started } : { ok: false });
      };

      const timer = setTimeout(() => finish(false), timeoutMs);
      sock.once('error', () => {
        clearTimeout(timer);
        finish(false);
      });

      sock.once('connect', () => {
        const parser = new ProtocolStreamParser();
        const req = buildProtocolMessage(ProtocolCommand.GET_INFO);
        sock.write(encodeProtocolFrame(req), 'utf8');

        sock.on('data', (chunk: Buffer) => {
          const frames = parser.pushChunk(chunk.toString('utf8'));
          for (const frame of frames) {
            if (!frame.ok || !frame.message) continue;
            if (frame.message.requestId === req.requestId && frame.message.command === ProtocolCommand.ACK) {
              clearTimeout(timer);
              const info = frame.message.data as { deviceName?: string } | undefined;
              finish(true, info?.deviceName ?? 'RoundMacroController');
              return;
            }
          }
        });
      });

      sock.connect(port, host);
    });
  }

  public async testConnection(): Promise<{ ok: boolean; latencyMs?: number; error?: string }> {
    try {
      const start = Date.now();
      await this.sendRequest(ProtocolCommand.HELLO, { ping: true }, 2500);
      return { ok: true, latencyMs: Date.now() - start };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  public async getInfo(): Promise<{ ok: boolean; info?: DeviceInfo; error?: string }> {
    try {
      const msg = await this.sendRequest(ProtocolCommand.GET_INFO);
      return { ok: true, info: msg.data as unknown as DeviceInfo };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  public async getStatus(): Promise<{ ok: boolean; status?: DeviceStatus; error?: string }> {
    try {
      const msg = await this.sendRequest(ProtocolCommand.GET_STATUS);
      return { ok: true, status: msg.data as unknown as DeviceStatus };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  public async applyConfig(payload: DeviceCompactConfig): Promise<{ ok: boolean; error?: string }> {
    try {
      await this.sendRequest(ProtocolCommand.SET_CONFIG, { config: payload }, 5000);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  public async getDeviceConfig(): Promise<{ ok: boolean; config?: DeviceCompactConfig; error?: string }> {
    try {
      const msg = await this.sendRequest(ProtocolCommand.GET_CONFIG, undefined, 4000);
      return { ok: true, config: (msg.data as { config?: DeviceCompactConfig })?.config };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  public async resetDeviceConfig(): Promise<{ ok: boolean; error?: string }> {
    try {
      await this.sendRequest(ProtocolCommand.RESET_CONFIG, { confirm: true }, 4000);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  public async uploadPageImage(
    payload: PageImageUploadPayload,
    onProgress?: (evt: ImageUploadProgressEvent) => void
  ): Promise<{ ok: boolean; error?: string }> {
    const totalChunks = payload.chunks.length;
    try {
      onProgress?.({
        pageIndex: payload.pageIndex,
        sentChunks: 0,
        totalChunks,
        percent: 0,
        stage: 'PREPARING',
        message: `페이지 ${payload.pageIndex} Wi-Fi 이미지 전송 시작`,
      });

      await this.sendRequest(
        ProtocolCommand.IMAGE_UPLOAD_BEGIN,
        {
          pageIndex: payload.pageIndex,
          imageId: payload.imageId,
          totalBytes: payload.totalBytes,
          crc32: payload.crc32,
          totalChunks,
        },
        5000
      );

      for (let i = 0; i < totalChunks; i++) {
        await this.sendRequest(
          ProtocolCommand.IMAGE_UPLOAD_CHUNK,
          {
            pageIndex: payload.pageIndex,
            chunkIndex: i,
            data: payload.chunks[i],
          },
          5000
        );
        const percent = Math.round(((i + 1) / Math.max(1, totalChunks)) * 95);
        onProgress?.({
          pageIndex: payload.pageIndex,
          sentChunks: i + 1,
          totalChunks,
          percent,
          stage: 'UPLOADING',
          message: `페이지 ${payload.pageIndex} Wi-Fi 전송 중 (${i + 1}/${totalChunks})`,
        });
      }

      onProgress?.({
        pageIndex: payload.pageIndex,
        sentChunks: totalChunks,
        totalChunks,
        percent: 98,
        stage: 'VERIFYING',
        message: `페이지 ${payload.pageIndex} 무결성(CRC32) 검증 중`,
      });

      await this.sendRequest(
        ProtocolCommand.IMAGE_UPLOAD_END,
        {
          pageIndex: payload.pageIndex,
          imageId: payload.imageId,
          crc32: payload.crc32,
        },
        6000
      );

      onProgress?.({
        pageIndex: payload.pageIndex,
        sentChunks: totalChunks,
        totalChunks,
        percent: 100,
        stage: 'DONE',
        message: `페이지 ${payload.pageIndex} 이미지 적용 완료`,
      });

      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onProgress?.({
        pageIndex: payload.pageIndex,
        sentChunks: 0,
        totalChunks,
        percent: 0,
        stage: 'ERROR',
        message: `전송 실패 (기존 배경 보호됨): ${msg}`,
      });
      return { ok: false, error: msg };
    }
  }

  public async clearPageImage(pageIndex: number): Promise<{ ok: boolean; error?: string }> {
    try {
      await this.sendRequest(ProtocolCommand.IMAGE_CLEAR, { pageIndex }, 4000);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  public async wifiScan(): Promise<{ ok: boolean; networks?: WifiApCandidate[]; error?: string }> {
    try {
      const msg = await this.sendRequest(ProtocolCommand.WIFI_SCAN, undefined, 10000);
      const networks = (msg.data as { networks?: WifiApCandidate[] })?.networks ?? [];
      return { ok: true, networks };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  public async wifiGetStatus(): Promise<{ ok: boolean; wifi?: WifiDeviceStatus; error?: string }> {
    try {
      const msg = await this.sendRequest(ProtocolCommand.WIFI_GET_STATUS, undefined, 3000);
      return { ok: true, wifi: (msg.data as { wifi?: WifiDeviceStatus })?.wifi };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  public async wifiSetConfig(payload: {
    ssid: string;
    password: string;
    autoConnect: boolean;
  }): Promise<{ ok: boolean; wifi?: WifiDeviceStatus; error?: string }> {
    try {
      const msg = await this.sendRequest(ProtocolCommand.WIFI_SET_CONFIG, payload, 12000);
      return { ok: true, wifi: (msg.data as { wifi?: WifiDeviceStatus })?.wifi };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  public async wifiDisconnect(
    clearSaved = false
  ): Promise<{ ok: boolean; wifi?: WifiDeviceStatus; error?: string }> {
    try {
      const msg = await this.sendRequest(
        ProtocolCommand.WIFI_DISCONNECT,
        { clear: clearSaved },
        4000
      );
      return { ok: true, wifi: (msg.data as { wifi?: WifiDeviceStatus })?.wifi };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  private handleMessage(msg: ProtocolMessage): void {
    if (msg.command === ProtocolCommand.MACRO_EVENT) {
      this.emit({ type: 'macro_event', payload: msg.data });
      return;
    }

    const call = this.pending.get(msg.requestId);
    if (!call) return;

    clearTimeout(call.timer);
    this.pending.delete(msg.requestId);

    if (msg.command === ProtocolCommand.ERROR) {
      call.reject(new Error(msg.error?.message ?? '장치 오류 응답'));
    } else {
      call.resolve(msg);
    }
  }

  private sendRequest(
    command: ProtocolCommand,
    data?: Record<string, unknown>,
    timeoutMs = 3000
  ): Promise<ProtocolMessage> {
    if (!this.isConnected() || !this.socket) {
      return Promise.reject(new Error('연결된 Wi-Fi 기기가 없습니다.'));
    }

    const msg = buildProtocolMessage(command, data);
    const frame = encodeProtocolFrame(msg);

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(msg.requestId);
        reject(new Error(`${command} 명령 응답 시간 초과 (${timeoutMs}ms)`));
      }, timeoutMs);

      this.pending.set(msg.requestId, { resolve, reject, timer });

      const txByteLength = Buffer.byteLength(frame, 'utf8');
      this.socket!.write(frame, 'utf8', (err) => {
        if (err) {
          clearTimeout(timer);
          this.pending.delete(msg.requestId);
          reject(err);
        } else if (txByteLength > 0) {
          this.emit({
            type: 'traffic',
            payload: { direction: 'TX', bytes: txByteLength, command },
          });
        }
      });
    });
  }

  private rejectAllPending(reason: string): void {
    this.pending.forEach((p) => {
      clearTimeout(p.timer);
      p.reject(new Error(reason));
    });
    this.pending.clear();
  }
}
