import {
  DeviceCompactConfig,
  DeviceInfo,
  DeviceStatus,
  DeviceTransportKind,
  ImageUploadProgressEvent,
  PageImageUploadPayload,
  UsbPortCandidate,
  WifiApCandidate,
  WifiDeviceStatus,
  WifiHostCandidate,
} from '../../src/shared/types';
import { SerialDeviceService } from './SerialDeviceService';
import { DEFAULT_WIFI_PORT, WifiDeviceService } from './WifiDeviceService';

type DeviceEvent = {
  type: 'disconnected' | 'reconnected' | 'error' | 'macro_event' | 'traffic';
  payload?: unknown;
};

/**
 * Unified facade routing Protocol V2 calls to either USB Serial or Wi-Fi TCP.
 */
export class DeviceTransportService {
  private activeTransport: DeviceTransportKind | null = null;
  private eventListeners = new Set<(event: DeviceEvent) => void>();

  constructor(
    public readonly serial: SerialDeviceService,
    public readonly wifi: WifiDeviceService
  ) {
    this.serial.onEvent((evt) => {
      if (this.activeTransport === 'USB') {
        if (evt.type === 'disconnected') {
          this.activeTransport = null;
        }
        this.emit(evt);
      }
    });

    this.wifi.onEvent((evt) => {
      if (this.activeTransport === 'WIFI') {
        if (evt.type === 'disconnected') {
          this.activeTransport = null;
        }
        this.emit(evt);
      }
    });
  }

  public onEvent(listener: (event: DeviceEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  private emit(event: DeviceEvent): void {
    this.eventListeners.forEach((fn) => fn(event));
  }

  public getActiveTransport(): DeviceTransportKind | null {
    return this.activeTransport;
  }

  public async listPorts(): Promise<UsbPortCandidate[]> {
    return this.serial.listPorts();
  }

  public async discoverWifiDevices(): Promise<WifiHostCandidate[]> {
    return this.wifi.discoverDevices(DEFAULT_WIFI_PORT);
  }

  public async connectSerial(portPath: string): Promise<{ ok: boolean; info?: DeviceInfo; error?: string }> {
    await this.wifi.disconnect();
    this.activeTransport = null;
    const res = await this.serial.connect(portPath);
    if (res.ok) {
      this.activeTransport = 'USB';
    }
    return res;
  }

  public async connectWifi(
    host: string,
    port = DEFAULT_WIFI_PORT
  ): Promise<{ ok: boolean; info?: DeviceInfo; error?: string }> {
    await this.serial.disconnect();
    this.activeTransport = null;
    const res = await this.wifi.connect(host, port);
    if (res.ok) {
      this.activeTransport = 'WIFI';
    }
    return res;
  }

  public async disconnect(): Promise<void> {
    this.activeTransport = null;
    await Promise.all([this.serial.disconnect(), this.wifi.disconnect()]);
  }

  private getActive(): SerialDeviceService | WifiDeviceService {
    if (this.activeTransport === 'WIFI') return this.wifi;
    return this.serial;
  }

  public testConnection(): Promise<{ ok: boolean; latencyMs?: number; error?: string }> {
    return this.getActive().testConnection();
  }

  public getInfo(): Promise<{ ok: boolean; info?: DeviceInfo; error?: string }> {
    return this.getActive().getInfo();
  }

  public getStatus(): Promise<{ ok: boolean; status?: DeviceStatus; error?: string }> {
    return this.getActive().getStatus();
  }

  public applyConfig(payload: DeviceCompactConfig): Promise<{ ok: boolean; error?: string }> {
    return this.getActive().applyConfig(payload);
  }

  public getDeviceConfig(): Promise<{ ok: boolean; config?: DeviceCompactConfig; error?: string }> {
    return this.getActive().getDeviceConfig();
  }

  public resetDeviceConfig(): Promise<{ ok: boolean; error?: string }> {
    return this.getActive().resetDeviceConfig();
  }

  public uploadPageImage(
    payload: PageImageUploadPayload,
    onProgress?: (evt: ImageUploadProgressEvent) => void
  ): Promise<{ ok: boolean; error?: string }> {
    return this.getActive().uploadPageImage(payload, onProgress);
  }

  public clearPageImage(pageIndex: number): Promise<{ ok: boolean; error?: string }> {
    return this.getActive().clearPageImage(pageIndex);
  }

  public wifiScan(): Promise<{ ok: boolean; networks?: WifiApCandidate[]; error?: string }> {
    return this.getActive().wifiScan();
  }

  public wifiGetStatus(): Promise<{ ok: boolean; wifi?: WifiDeviceStatus; error?: string }> {
    return this.getActive().wifiGetStatus();
  }

  public wifiSetConfig(payload: {
    ssid: string;
    password: string;
    autoConnect: boolean;
  }): Promise<{ ok: boolean; wifi?: WifiDeviceStatus; error?: string }> {
    return this.getActive().wifiSetConfig(payload);
  }

  public wifiDisconnect(clearSaved = false): Promise<{ ok: boolean; wifi?: WifiDeviceStatus; error?: string }> {
    return this.getActive().wifiDisconnect(clearSaved);
  }
}
