import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  CircleDot,
  Cpu,
  HardDrive,
  Keyboard,
  Layers,
  LayoutGrid,
  PanelLeftClose,
  PanelLeftOpen,
  Save,
  Send,
} from 'lucide-react';
import {
  AppConfig,
  CircularButtonConfig,
  ConnectionState,
  CustomZoneRect,
  ImageUploadProgressEvent,
  LayoutPreset,
  LogLevel,
  MacroDefinition,
  SlotTransitionMode,
} from './shared/types';
import { createDefaultConfig } from './shared/defaults';
import { DiagnosticsManager } from './modules/DiagnosticsManager';
import { ConfigManager } from './modules/ConfigManager';
import { ProfileManager } from './modules/ProfileManager';
import { PresetDraft, PresetManager } from './modules/PresetManager';
import { MacroEngine, MacroTestVisualEvent } from './modules/MacroEngine';
import { DisplayManager } from './modules/DisplayManager';
import { DeviceManager, DeviceSnapshot } from './modules/DeviceManager';
import { UpdateManager, ReleaseInfo } from './modules/UpdateManager';

import { CircularDisplayPreview } from './components/CircularDisplayPreview';
import { ButtonSlotInspector } from './components/ButtonSlotInspector';
import { DevicePanel } from './components/DevicePanel';
import { MacroEditorPanel } from './components/MacroEditorPanel';
import { ProfilePanel } from './components/ProfilePanel';
import { PresetPanel } from './components/PresetPanel';
import { ConfigPanel } from './components/ConfigPanel';
import { DiagnosticsPanel, formatBps } from './components/DiagnosticsPanel';
import { ResetConfirmModal } from './components/ResetConfirmModal';
import { UpdateModal } from './components/UpdateModal';
import { BackgroundImageModal } from './components/BackgroundImageModal';

type NavSection = 'preview' | 'presets' | 'device' | 'macros' | 'profiles' | 'config' | 'diagnostics';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'preview', label: '원형 화면 미리보기', icon: CircleDot },
  { id: 'presets', label: '단축키 프리셋', icon: LayoutGrid },
  { id: 'device', label: '기기 관리', icon: Cpu },
  { id: 'macros', label: '매크로 편집', icon: Keyboard },
  { id: 'profiles', label: '프로필 관리', icon: Layers },
  { id: 'config', label: '설정 관리', icon: HardDrive },
  { id: 'diagnostics', label: '기기 진단', icon: Activity },
];

export function App() {
  // Instantiate the separated domain modules once per application lifetime
  const servicesRef = useRef<{
    diagnostics: DiagnosticsManager;
    configManager: ConfigManager;
    profileManager: ProfileManager;
    presetManager: PresetManager;
    macroEngine: MacroEngine;
    displayManager: DisplayManager;
    deviceManager: DeviceManager;
  } | null>(null);

  if (!servicesRef.current) {
    const diagnostics = new DiagnosticsManager();
    servicesRef.current = {
      diagnostics,
      configManager: new ConfigManager(diagnostics),
      profileManager: new ProfileManager(diagnostics),
      presetManager: new PresetManager(diagnostics),
      macroEngine: new MacroEngine(diagnostics),
      displayManager: new DisplayManager(diagnostics),
      deviceManager: new DeviceManager(diagnostics),
    };
  }

  const {
    diagnostics,
    configManager,
    profileManager,
    presetManager,
    macroEngine,
    displayManager,
    deviceManager,
  } = servicesRef.current;

  const [activeNav, setActiveNav] = useState<NavSection>('preview');
  const [config, setConfig] = useState<AppConfig>(() => createDefaultConfig());
  const [storageSource, setStorageSource] = useState<'ELECTRON_FS' | 'LOCAL_STORAGE' | 'DEFAULT'>('DEFAULT');
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [selectedSlotIndex, setSelectedSlotIndex] = useState<number>(1);
  const [copiedButtonSlot, setCopiedButtonSlot] = useState<CircularButtonConfig | null>(null);

  const [deviceSnapshot, setDeviceSnapshot] = useState<DeviceSnapshot>(() => deviceManager.getSnapshot());
  const [isTestMode, setIsTestMode] = useState<boolean>(() => macroEngine.isTestMode());
  const [visualFeedback, setVisualFeedback] = useState<MacroTestVisualEvent | null>(null);
  const [, setDiagTick] = useState(0);
  const [trafficTick, setTrafficTick] = useState(0);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('rmc_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetInProgress, setResetInProgress] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const updateManager = useRef(new UpdateManager('2.2.0')).current;
  const [updateStatus, setUpdateStatus] = useState<'idle' | 'checking' | 'available' | 'uptodate' | 'error'>('idle');
  const [latestRelease, setLatestRelease] = useState<ReleaseInfo | undefined>(undefined);
  const [latestVersion, setLatestVersion] = useState<string>('2.2.0');
  const [updateModalOpen, setUpdateModalOpen] = useState<boolean>(false);

  // Check for updates on startup
  useEffect(() => {
    let mounted = true;
    setUpdateStatus('checking');
    updateManager.checkForUpdates().then((res) => {
      if (!mounted) return;
      if (res.hasUpdate && res.release) {
        setUpdateStatus('available');
        setLatestRelease(res.release);
        setLatestVersion(res.latestVersion);
      } else if (res.error) {
        setUpdateStatus('error');
      } else {
        setUpdateStatus('uptodate');
      }
    });
    return () => {
      mounted = false;
    };
  }, [updateManager]);

  const handleCheckForUpdates = async () => {
    setUpdateStatus('checking');
    const res = await updateManager.checkForUpdates();
    if (res.hasUpdate && res.release) {
      setUpdateStatus('available');
      setLatestRelease(res.release);
      setLatestVersion(res.latestVersion);
      showToast('ok', `새로운 버전 v${res.latestVersion}이 있습니다!`);
    } else if (res.error) {
      setUpdateStatus('error');
      showToast('err', res.error);
    } else {
      setUpdateStatus('uptodate');
      showToast('ok', `현재 최신 버전(v2.2.0)을 사용 중입니다.`);
    }
  };

  const configRef = useRef(config);
  configRef.current = config;

  const showToast = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4000);
  };

  const handleCopySlot = (button: CircularButtonConfig) => {
    setCopiedButtonSlot({ ...button });
    showToast('ok', `버튼 #${button.slotIndex} (${button.label}) 설정 및 매크로를 복사했습니다.`);
  };

  const handlePasteSlot = (targetSlotIndex: number) => {
    if (!copiedButtonSlot) return;
    mutateConfig(
      profileManager.pasteButtonSettings(config, activeProfile.id, targetSlotIndex, copiedButtonSlot)
    );
    showToast('ok', `버튼 #${copiedButtonSlot.slotIndex} 설정을 버튼 #${targetSlotIndex}에 붙여넣었습니다.`);
  };

  // Load persisted PC config and subscribe to DeviceManager + DiagnosticsManager
  useEffect(() => {
    let mounted = true;
    configManager.load().then(({ config: loaded, source }) => {
      if (!mounted) return;
      setConfig(loaded);
      setStorageSource(source);
      setHasUnsavedChanges(false);
      macroEngine.setTestMode(Boolean(loaded.preferences?.macroTestMode), true);
      setIsTestMode(macroEngine.isTestMode());
    });

    const unsubDevice = deviceManager.subscribe(() => {
      setDeviceSnapshot(deviceManager.getSnapshot());
    });
    const unsubDiag = diagnostics.subscribe(() => {
      setDiagTick((t) => t + 1);
    });
    const unsubTraffic = diagnostics.subscribeTraffic(() => {
      setTrafficTick((t) => t + 1);
    });
    const unsubMacroEngine = macroEngine.subscribe(() => {
      setIsTestMode(macroEngine.isTestMode());
    });
    const unsubVisual = macroEngine.subscribeVisualFeedback((evt) => {
      setVisualFeedback(evt);
    });

    // Listen for real ESP32-S3 button press MACRO_EVENT (PC_AGENT or device Test Mode)
    const unsubMacro = deviceManager.onDeviceMacroTrigger(async (macroId, slot, fromDeviceTestMode) => {
      if (deviceManager.getSnapshot().isFlashing) {
        diagnostics.log(
          LogLevel.WARN,
          'FirmwareManager',
          '펌웨어 설치 중에는 기기 매크로 실행을 중지합니다.'
        );
        return;
      }
      const currentConfig = configRef.current;
      const currentActiveProfile =
        currentConfig.profiles.find((p) => p.id === currentConfig.activeProfileId) ??
        currentConfig.profiles[0];

      // Use the device-reported macroId first so multi-page swipes on the device
      // always execute the macro from the device's actual active page, even if
      // the PC UI is currently viewing a different page.
      let resolvedMacroId: string | null = macroId;
      const directMacro = resolvedMacroId
        ? currentConfig.macros.find((m) => m.id === resolvedMacroId)
        : undefined;

      if (!directMacro && slot >= 0 && currentActiveProfile) {
        const slotBtn = currentActiveProfile.buttons.find((b) => b.slotIndex === slot);
        if (slotBtn) {
          if (!slotBtn.enabled) {
            const msg = `현재 활성 프로필("${currentActiveProfile.name}")의 슬롯 ${slot}이 비활성화되어 있어 실행하지 않았습니다.`;
            diagnostics.log(LogLevel.WARN, 'MacroEngine', msg);
            showToast('err', msg);
            return;
          }
          resolvedMacroId = slotBtn.macroId;
        }
      }

      const targetMacro = resolvedMacroId
        ? currentConfig.macros.find((m) => m.id === resolvedMacroId)
        : undefined;

      if (!targetMacro) {
        const msg = `기기 슬롯 ${slot}에 연결된 저장 매크로(${resolvedMacroId ?? '미할당'})를 찾을 수 없습니다.`;
        diagnostics.log(LogLevel.WARN, 'MacroEngine', msg);
        showToast('err', msg);
        return;
      }

      const res = await macroEngine.executeMacroOnPc(targetMacro, {
        slotIndex: slot >= 0 ? slot : undefined,
        forceTestMode: Boolean(fromDeviceTestMode),
        triggeredByDevice: true,
      });

      if (res.isTestMode) {
        showToast('ok', `[TEST MODE] 기기 슬롯 ${slot}: "${res.macroName}" 시뮬레이션 완료 (실제 미실행)`);
      } else if (res.success && res.executedBy === 'PC_AGENT') {
        const launchedSummary =
          res.launchedPrograms && res.launchedPrograms.length > 0
            ? ` · 실행됨: ${res.launchedPrograms.map((p) => p.appName).join(', ')}`
            : '';
        showToast('ok', `기기 슬롯 ${slot}: "${res.macroName}" 실행 완료${launchedSummary}`);
      } else if (!res.success) {
        showToast('err', `기기 슬롯 ${slot} 실행 실패: ${res.errorMessage ?? '알 수 없는 오류'}`);
      }
    });

    return () => {
      mounted = false;
      unsubDevice();
      unsubDiag();
      unsubTraffic();
      unsubMacroEngine();
      unsubVisual();
      unsubMacro();
      deviceManager.dispose();
    };
  }, [configManager, deviceManager, diagnostics, macroEngine]);

  const trafficSnapshot = useMemo(
    () => diagnostics.getTrafficSnapshot(60),
    [diagnostics, trafficTick]
  );
  const liveTotalBps =
    trafficSnapshot.summary.currentTxBps + trafficSnapshot.summary.currentRxBps;

  // Advance 1-second rolling USB traffic window smoothly while Diagnostics is open or traffic is active
  useEffect(() => {
    if (activeNav !== 'diagnostics' && liveTotalBps === 0) return;
    const timer = window.setInterval(() => {
      setTrafficTick((t) => t + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeNav, liveTotalBps]);

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('rmc_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const activeProfile = useMemo(
    () => profileManager.getActiveProfile(config),
    [config, profileManager]
  );

  const presets = useMemo(
    () => presetManager.getPresets(config),
    [config, presetManager]
  );

  const selectableMacros = useMemo(
    () => presetManager.getSelectableMacros(config),
    [config, presetManager]
  );

  const activePresetStatus = useMemo(
    () => presetManager.getActivePresetStatus(config),
    [config, presetManager]
  );

  // Ensure selectedSlotIndex stays valid if layout changes
  useEffect(() => {
    const exists = activeProfile.buttons.some((b) => b.slotIndex === selectedSlotIndex);
    if (!exists) setSelectedSlotIndex(activeProfile.buttons[0]?.slotIndex ?? 1);
  }, [activeProfile, selectedSlotIndex]);

  const selectedButton =
    activeProfile.buttons.find((b) => b.slotIndex === selectedSlotIndex) ??
    activeProfile.buttons[0] ??
    null;
  const activeSlotPage =
    activeProfile.macroSlots?.find((s) => s.slotIndex === (activeProfile.activeMacroSlotIndex ?? 1)) ??
    activeProfile.macroSlots?.[0];
  const [bgModalOpen, setBgModalOpen] = useState(false);
  const [imageUploadProgress, setImageUploadProgress] = useState<ImageUploadProgressEvent | null>(null);

  const isDeviceConnected = deviceSnapshot.connectionState === ConnectionState.CONNECTED;
  const isFlashing = deviceSnapshot.isFlashing;

  const mutateConfig = (next: AppConfig) => {
    setConfig(next);
    setHasUnsavedChanges(true);
  };

  const persistConfigImmediate = async (next: AppConfig) => {
    setConfig(next);
    const res = await configManager.save(next);
    if (res.ok) {
      setHasUnsavedChanges(false);
      setStorageSource(window.roundMacroAPI ? 'ELECTRON_FS' : 'LOCAL_STORAGE');
    } else {
      setHasUnsavedChanges(true);
      showToast('err', res.error ?? '설정 자동 저장에 실패했습니다.');
    }
    return res;
  };

  const handleApplyPreset = async (presetId: string) => {
    const res = presetManager.applyPreset(config, presetId);
    if (!res.ok || !res.preset) {
      showToast('err', res.error ?? '프리셋을 적용하지 못했습니다.');
      return;
    }
    await persistConfigImmediate(res.config);
    showToast(
      'ok',
      `"${res.preset.name}" 프리셋을 프로필 "${activeProfile.name}"에 적용하고 저장했습니다.`
    );
  };

  const handleExportPreset = (presetId: string) => {
    const json = presetManager.exportPresetPackage(config, presetId);
    const target = presets.find((p) => p.id === presetId);
    if (!json || !target) {
      showToast('err', '내보낼 프리셋을 찾지 못했습니다.');
      return;
    }
    const safeFileName = target.name.replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 40) || 'preset';
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `roundmacro-preset-${safeFileName}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('ok', `"${target.name}" 프리셋을 JSON 파일로 내보냈습니다.`);
  };

  const handleToggleTestMode = (enabled: boolean) => {
    macroEngine.setTestMode(enabled);
    mutateConfig({
      ...config,
      preferences: {
        ...config.preferences,
        macroTestMode: enabled,
      },
    });
    showToast(
      'ok',
      enabled
        ? 'MacroEngine Test Mode가 활성화되었습니다 (실제 입력 차단 · 로그/시각 응답만 생성).'
        : 'MacroEngine Test Mode가 해제되었습니다.'
    );
  };

  const handleSavePcConfig = async () => {
    const res = await configManager.save(config);
    if (res.ok) {
      setHasUnsavedChanges(false);
      setStorageSource(window.roundMacroAPI ? 'ELECTRON_FS' : 'LOCAL_STORAGE');
      showToast('ok', 'PC 설정을 저장했습니다.');
    } else {
      showToast('err', res.error ?? 'PC 설정 저장에 실패했습니다.');
    }
    return res;
  };

  const handleApplyToDevice = async () => {
    const compiled = displayManager.compileForDevice(config);
    if (!compiled.ok || !compiled.payload) {
      const err = compiled.error ?? '설정 컴파일 실패';
      showToast('err', err);
      return { ok: false, error: err };
    }
    setImageUploadProgress(null);
    const res = await deviceManager.syncProfileImagesAndConfig(config, (evt) => {
      setImageUploadProgress(evt);
    });
    if (res.ok) {
      const next: AppConfig = {
        ...config,
        lastAppliedToDeviceAt: new Date().toISOString(),
      };
      setConfig(next);
      await configManager.save(next);
      setHasUnsavedChanges(false);
      setImageUploadProgress(null);
      showToast('ok', `프로필 "${activeProfile.name}"(배경·레이아웃·매크로)을 기기에 적용했습니다.`);
    } else {
      showToast('err', res.error ?? '기기 적용 실패');
    }
    return res;
  };

  const handleConfirmResetDevice = async (resendAfterReset: boolean) => {
    setResetInProgress(true);
    const res = await deviceManager.resetDeviceConfig();
    if (!res.ok) {
      setResetInProgress(false);
      showToast('err', res.error ?? '기기 설정 초기화에 실패했습니다.');
      return;
    }

    if (resendAfterReset) {
      const applyRes = await handleApplyToDevice();
      setResetInProgress(false);
      setResetModalOpen(false);
      if (applyRes.ok) {
        showToast('ok', '기기 초기화 후 PC 설정을 재전송했습니다.');
      }
      return;
    }

    setResetInProgress(false);
    setResetModalOpen(false);
    showToast('ok', '기기 설정을 초기화했습니다. PC 원본 설정은 유지됩니다.');
  };

  const handleExportJson = () => {
    const json = configManager.serializeForExport(config);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `roundmacro-v2-config-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    diagnostics.log(LogLevel.INFO, 'ConfigManager', 'PC 설정을 JSON 파일로 내보냈습니다.');
  };

  const handleExportDiagnostics = () => {
    const report = diagnostics.exportDiagnosticReport({
      runtimeTransport: deviceSnapshot.runtimeTransport,
      connectionState: deviceSnapshot.connectionState,
      deviceInfo: deviceSnapshot.deviceInfo,
      activeProfileId: config.activeProfileId,
      schemaVersion: config.schemaVersion,
    });
    const blob = new Blob([report], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `roundmacro-v2-diagnostics-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar Contract: Single row, 3 zones (Wordmark | Breadcrumb + Active Profile | Primary CTA) */}
      <header className="h-14 px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-8 shrink-0">
        <div className="flex items-center gap-3 shrink-0">
          <div className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 flex items-center gap-2">
            <span>RoundMacroController V2</span>
            <span className="text-[11px] font-normal text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md font-mono">v2.2.0</span>
            {updateStatus === 'available' && (
              <button
                type="button"
                onClick={() => setUpdateModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-full animate-pulse transition-colors shadow-xs"
                title={`새로운 버전 v${latestVersion}이 있습니다. 클릭하여 확인하세요.`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
                <span>업데이트 v{latestVersion}</span>
              </button>
            )}
          </div>
        </div>

        <div className="hidden md:flex items-center gap-2 text-xs truncate">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-medium">
            <span className="text-slate-400">프로필</span>
            <span>{activeProfile.name}</span>
          </span>
          {activePresetStatus.preset && (
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-medium ${
                activePresetStatus.isModified
                  ? 'bg-amber-50 text-amber-700 border border-amber-200'
                  : 'bg-blue-50 text-blue-700 border border-blue-200'
              }`}
            >
              프리셋: {activePresetStatus.preset.name}
              {activePresetStatus.isModified ? ' (수정됨)' : ''}
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-medium border ${
              isDeviceConnected
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-slate-50 text-slate-500 border-slate-200'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isDeviceConnected ? 'bg-emerald-500' : 'bg-slate-400'
              }`}
            />
            {isDeviceConnected ? deviceSnapshot.deviceInfo?.deviceName ?? 'USB 연결됨' : 'USB 미연결'}
          </span>
          {isTestMode && (
            <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 font-semibold">
              Test Mode
            </span>
          )}
          {hasUnsavedChanges && (
            <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 font-medium">
              저장 안 됨
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleApplyToDevice}
            disabled={!isDeviceConnected || isFlashing}
            title={
              isFlashing
                ? '펌웨어 설치 중에는 기기 설정 전송이 중지됩니다.'
                : isDeviceConnected
                  ? '현재 활성 프로필을 연결된 ESP32-S3 기기에 적용합니다.'
                  : '실제 USB 기기가 연결되어 있어야 기기에 적용할 수 있습니다.'
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>기기에 적용</span>
          </button>
        </div>
      </header>

      {/* Main Desktop Workbench */}
      <div className="flex-1 flex min-h-0">
        {/* Sidebar Navigation (Collapsible: 224px expanded / 64px icon-only) */}
        <aside
          className={`${
            sidebarCollapsed ? 'w-16 px-2 py-3' : 'w-56 p-3'
          } bg-white border-r border-slate-200 flex flex-col justify-between shrink-0 transition-[width] duration-200`}
        >
          <div className="space-y-2">
            <div
              className={`flex items-center ${
                sidebarCollapsed ? 'justify-center' : 'justify-between px-1'
              }`}
            >
              {!sidebarCollapsed && (
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  메뉴
                </span>
              )}
              <button
                type="button"
                onClick={toggleSidebarCollapsed}
                title={sidebarCollapsed ? '사이드바 펼치기' : '사이드바 접기'}
                aria-label={sidebarCollapsed ? '사이드바 펼치기' : '사이드바 접기'}
                className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen className="w-4 h-4" />
                ) : (
                  <PanelLeftClose className="w-4 h-4" />
                )}
              </button>
            </div>

            <nav className="space-y-1" aria-label="주 메뉴">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                const isDiagnostics = item.id === 'diagnostics';
                const tooltipText = isDiagnostics
                  ? `${item.label} · USB ${formatBps(liveTotalBps)}`
                  : item.label;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveNav(item.id)}
                    title={sidebarCollapsed ? tooltipText : undefined}
                    aria-label={tooltipText}
                    className={`w-full flex items-center ${
                      sidebarCollapsed ? 'justify-center px-0 py-2.5' : 'justify-between gap-2 px-3 py-2'
                    } text-sm font-medium rounded-md transition-colors whitespace-nowrap relative ${
                      active
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span className="relative shrink-0">
                        <Icon className="w-4 h-4" />
                        {sidebarCollapsed && isDiagnostics && liveTotalBps > 0 && (
                          <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-white" />
                        )}
                      </span>
                      {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                    </span>

                    {!sidebarCollapsed && isDiagnostics && (
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums shrink-0 ${
                          active
                            ? liveTotalBps > 0
                              ? 'bg-emerald-500/20 text-emerald-200'
                              : 'bg-slate-800 text-slate-300'
                            : liveTotalBps > 0
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            liveTotalBps > 0 ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                          }`}
                        />
                        {formatBps(liveTotalBps)}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Compact Preset & Profile Switchers inside Sidebar */}
          {sidebarCollapsed ? (
            <div className="pt-3 border-t border-slate-200 flex flex-col items-center">
              <button
                type="button"
                onClick={handleSavePcConfig}
                title={hasUnsavedChanges ? 'PC 설정 저장 *' : 'PC 설정 저장됨'}
                aria-label={hasUnsavedChanges ? 'PC 설정 저장 *' : 'PC 설정 저장됨'}
                className={`relative p-2.5 rounded-md transition-colors ${
                  hasUnsavedChanges
                    ? 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                }`}
              >
                <Save className="w-4 h-4" />
                {hasUnsavedChanges && (
                  <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-amber-500" />
                )}
              </button>
            </div>
          ) : (
            <div className="pt-4 border-t border-slate-200 space-y-2.5">
              <div className="space-y-1">
                <label htmlFor="sidebar-preset-select" className="block text-xs font-medium text-slate-500 px-1">
                  빠른 단축키 프리셋
                </label>
                <select
                  id="sidebar-preset-select"
                  value={activePresetStatus.preset?.id ?? ''}
                  onChange={(e) => {
                    if (e.target.value) {
                      void handleApplyPreset(e.target.value);
                    }
                  }}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-800 focus:outline-none focus:border-blue-500"
                >
                  <option value="">
                    {activePresetStatus.preset ? '-- 프리셋 선택 --' : '미적용 (개별 설정)'}
                  </option>
                  {presets.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name}
                      {activePresetStatus.preset?.id === preset.id && activePresetStatus.isModified
                        ? ' (수정됨)'
                        : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="sidebar-profile-select" className="block text-xs font-medium text-slate-500 px-1">
                  빠른 프로필 전환
                </label>
                <select
                  id="sidebar-profile-select"
                  value={config.activeProfileId}
                  onChange={(e) => mutateConfig(profileManager.switchProfile(config, e.target.value))}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-800 focus:outline-none focus:border-blue-500"
                >
                  {config.profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={handleSavePcConfig}
                className="w-full py-1.5 px-3 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
              >
                {hasUnsavedChanges ? 'PC 설정 저장 *' : 'PC 설정 저장됨'}
              </button>
            </div>
          )}
        </aside>

        {/* Main Content Viewport */}
        <main className="flex-1 overflow-y-auto p-6">
          <div className="max-w-6xl mx-auto space-y-6">
            {toast && (
              <div
                className={`px-4 py-2.5 rounded-md border text-sm ${
                  toast.type === 'ok'
                    ? 'bg-green-50 border-green-200 text-green-800'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {toast.text}
              </div>
            )}

            {/* Screen D: 360x360 Circular Preview Workbench (Default Focal Screen) */}
            {activeNav === 'preview' && (
              <div className="space-y-6">
                <div className="pb-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h1 className="text-lg font-semibold text-slate-900">
                      원형 화면 미리보기 및 버튼 매핑
                    </h1>
                    <p className="text-sm text-slate-500 mt-0.5">
                      360×360 원형 화면에서 버튼을 직접 클릭해 선택하고, 라벨과 매크로·단축키 프리셋을 연결합니다.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                    <span className={activePresetStatus.preset ? 'text-slate-700 font-medium' : ''}>
                      적용 프리셋:{' '}
                      {activePresetStatus.preset
                        ? `${activePresetStatus.preset.name}${activePresetStatus.isModified ? ' (수정됨)' : ''}`
                        : '미적용'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveNav('presets')}
                      className="text-blue-600 hover:text-blue-800 font-medium whitespace-nowrap shrink-0"
                    >
                      프리셋 관리 열기
                    </button>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">
                      대상 보드: Guition JC3636W518C (ESP32-S3R8)
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md p-5 flex justify-center">
                    <CircularDisplayPreview
                      profile={activeProfile}
                      macros={config.macros}
                      selectedSlotIndex={selectedSlotIndex}
                      isTestMode={isTestMode}
                      visualFeedback={visualFeedback}
                      onToggleTestMode={handleToggleTestMode}
                      onSelectSlot={setSelectedSlotIndex}
                      onSwitchMacroSlot={(slotIdx) =>
                        mutateConfig(profileManager.switchMacroSlot(config, activeProfile.id, slotIdx))
                      }
                      onCycleMacroSlot={(dir) =>
                        mutateConfig(
                          profileManager.cycleMacroSlot(
                            config,
                            dir,
                            config.preferences?.slotTransitionMode ?? SlotTransitionMode.CIRCULAR
                          )
                        )
                      }
                      onTriggerPreviewMacro={(slot, macro) => {
                        macroEngine.executeMacroOnPc(macro, { slotIndex: slot }).then((res) => {
                          if (res.isTestMode) {
                            showToast('ok', `[TEST MODE] ${res.macroName} 시뮬레이션 완료 (실제 입력·실행 미발생)`);
                          } else if (res.executedBy === 'BROWSER_UNSUPPORTED') {
                            showToast('err', res.errorMessage ?? '브라우저 미리보기에서는 Windows 프로그램을 실행할 수 없습니다.');
                          } else if (res.executedBy === 'DRY_RUN_PREVIEW') {
                            showToast('ok', `${res.macroName} 드라이런 프리뷰 완료 (실제 OS 입력 미발생)`);
                          } else if (res.success) {
                            const launched =
                              res.launchedPrograms && res.launchedPrograms.length > 0
                                ? ` · ${res.launchedPrograms.map((p) => p.appName).join(', ')}`
                                : '';
                            showToast('ok', `${res.macroName} 실행 완료 (${res.executedBy}${launched})`);
                          } else {
                            showToast('err', res.errorMessage ?? '실행 오류');
                          }
                        });
                      }}
                      isDeviceConnected={isDeviceConnected}
                      mouseCursorSpeed={config.preferences?.mouseCursorSpeed ?? 2}
                      onUpdateButtonRect={(slotIdx: number, rect: CustomZoneRect) =>
                        mutateConfig(
                          profileManager.updateButton(config, activeProfile.id, slotIdx, { rect })
                        )
                      }
                      onAddCustomZone={(rect?: CustomZoneRect) => {
                        const added = profileManager.addCustomZoneButton(config, activeProfile.id, rect);
                        mutateConfig(added.config);
                        setSelectedSlotIndex(added.createdSlotIndex);
                      }}
                      onDeleteCustomZone={(slotIdx: number) => {
                        const nextConfig = profileManager.deleteCustomZoneButton(
                          config,
                          activeProfile.id,
                          slotIdx
                        );
                        mutateConfig(nextConfig);
                        const nextProfile = profileManager.getActiveProfile(nextConfig);
                        if (selectedSlotIndex === slotIdx) {
                          setSelectedSlotIndex(nextProfile.buttons[0]?.slotIndex ?? 1);
                        }
                        showToast('ok', `커스텀 네모박스 #${slotIdx}을 삭제했습니다.`);
                      }}
                    />
                  </div>

                  <div className="lg:col-span-7">
                    <ButtonSlotInspector
                      profile={activeProfile}
                      selectedButton={selectedButton}
                      macros={config.macros}
                      macroEngine={macroEngine}
                      copiedButtonSlot={copiedButtonSlot}
                      onUpdateButton={(slotIdx: number, patch: Partial<CircularButtonConfig>) =>
                        mutateConfig(
                          profileManager.updateButton(config, activeProfile.id, slotIdx, patch)
                        )
                      }
                      onAssignMacro={(slotIdx: number, macroId: string | null) =>
                        mutateConfig(
                          profileManager.assignMacroToButton(config, activeProfile.id, slotIdx, macroId)
                        )
                      }
                      onChangeLayout={(layout: LayoutPreset) =>
                        mutateConfig(
                          profileManager.changeProfileLayout(config, activeProfile.id, layout)
                        )
                      }
                      onSwitchMacroSlot={(profileId, slotIdx) =>
                        mutateConfig(profileManager.switchMacroSlot(config, profileId, slotIdx))
                      }
                      onJumpToMacroEditor={() => setActiveNav('macros')}
                      onCopySlot={handleCopySlot}
                      onPasteSlot={handlePasteSlot}
                      onOpenBackgroundModal={() => setBgModalOpen(true)}
                      onClearBackgroundImage={() =>
                        mutateConfig(
                          profileManager.setPageBackgroundImage(config, activeProfile.id, null, false)
                        )
                      }
                      onAddCustomZone={() => {
                        const added = profileManager.addCustomZoneButton(config, activeProfile.id);
                        mutateConfig(added.config);
                        setSelectedSlotIndex(added.createdSlotIndex);
                      }}
                      onDuplicateCustomZone={(slotIdx: number) => {
                        const dup = profileManager.duplicateCustomZoneButton(config, activeProfile.id, slotIdx);
                        mutateConfig(dup.config);
                        if (dup.createdSlotIndex !== null) setSelectedSlotIndex(dup.createdSlotIndex);
                      }}
                      onDeleteCustomZone={(slotIdx: number) => {
                        const nextConfig = profileManager.deleteCustomZoneButton(
                          config,
                          activeProfile.id,
                          slotIdx
                        );
                        mutateConfig(nextConfig);
                        const nextProfile = profileManager.getActiveProfile(nextConfig);
                        if (selectedSlotIndex === slotIdx) {
                          setSelectedSlotIndex(nextProfile.buttons[0]?.slotIndex ?? 1);
                        }
                        showToast('ok', `커스텀 네모박스 #${slotIdx}을 삭제했습니다.`);
                      }}
                      onClearCustomZones={() => {
                        mutateConfig(profileManager.clearCustomZoneButtons(config, activeProfile.id));
                        setSelectedSlotIndex(1);
                        showToast('ok', '현재 페이지의 커스텀 네모박스를 모두 삭제했습니다.');
                      }}
                      onChangeCustomZoneCount={(count: number) => {
                        const nextConfig = profileManager.setCustomZoneCount(
                          config,
                          activeProfile.id,
                          count
                        );
                        mutateConfig(nextConfig);
                        const nextProfile = profileManager.getActiveProfile(nextConfig);
                        const exists = nextProfile.buttons.some((b) => b.slotIndex === selectedSlotIndex);
                        if (!exists) {
                          setSelectedSlotIndex(nextProfile.buttons[0]?.slotIndex ?? 1);
                        }
                        showToast('ok', `커스텀 네모박스 개수를 ${count}개로 조정했습니다.`);
                      }}
                      onSelectSlot={(slotIdx: number) => setSelectedSlotIndex(slotIdx)}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Screen G: Shortcut Preset Management */}
            {activeNav === 'presets' && (
              <PresetPanel
                presets={presets}
                activePresetStatus={activePresetStatus}
                activeProfile={activeProfile}
                macros={config.macros}
                selectableMacros={selectableMacros}
                macroEngine={macroEngine}
                onApplyPreset={(presetId) => {
                  void handleApplyPreset(presetId);
                }}
                onCreatePreset={(draft: PresetDraft) => {
                  const res = presetManager.createPreset(config, draft);
                  if (res.ok && res.preset) {
                    void persistConfigImmediate(res.config);
                    showToast('ok', `사용자 프리셋 "${res.preset.name}"을 저장했습니다.`);
                  }
                  return { ok: res.ok, error: res.error };
                }}
                onSaveActiveAsPreset={(name, targetApp, description) => {
                  const res = presetManager.createPresetFromActiveProfile(
                    config,
                    name,
                    targetApp,
                    description
                  );
                  if (res.ok && res.preset) {
                    void persistConfigImmediate(res.config);
                    showToast('ok', `현재 6버튼을 "${res.preset.name}" 프리셋으로 저장했습니다.`);
                  }
                  return { ok: res.ok, error: res.error };
                }}
                onUpdatePreset={(presetId, draft) => {
                  const res = presetManager.updatePreset(config, presetId, draft);
                  if (res.ok && res.preset) {
                    void persistConfigImmediate(res.config);
                    showToast('ok', `프리셋 "${res.preset.name}"을 수정 저장했습니다.`);
                  }
                  return { ok: res.ok, error: res.error };
                }}
                onDuplicatePreset={(presetId) => {
                  const res = presetManager.duplicatePreset(config, presetId);
                  if (res.ok && res.preset) {
                    void persistConfigImmediate(res.config);
                    showToast('ok', `프리셋 "${res.preset.name}"을 복제했습니다.`);
                    return res.preset;
                  }
                  if (res.error) showToast('err', res.error);
                  return null;
                }}
                onDeletePreset={(presetId) => {
                  const res = presetManager.deletePreset(config, presetId);
                  if (res.ok) {
                    void persistConfigImmediate(res.config);
                    showToast('ok', '사용자 프리셋을 삭제했습니다 (기존 매크로는 유지됨).');
                  }
                  return { ok: res.ok, error: res.error };
                }}
                onExportPreset={handleExportPreset}
                onImportPresetJson={(rawJson) => {
                  const res = presetManager.importPresetPackage(config, rawJson);
                  if (res.ok && res.preset) {
                    void persistConfigImmediate(res.config);
                    showToast('ok', `프리셋 "${res.preset.name}"을 불러와 저장했습니다.`);
                  }
                  return { ok: res.ok, error: res.error };
                }}
                onJumpToMacroEditor={() => setActiveNav('macros')}
              />
            )}

            {/* Screen A: Device Management & Firmware Installation */}
            {activeNav === 'device' && (
              <DevicePanel
                snapshot={deviceSnapshot}
                onScanPorts={async () => {
                  await deviceManager.scanPorts();
                }}
                onConnect={async (portPath) => {
                  const res = await deviceManager.connect(portPath);
                  if (!res.ok && res.error) showToast('err', res.error);
                  else if (res.ok) showToast('ok', '실제 USB 기기에 연결했습니다.');
                }}
                onConnectWifi={async (host, port) => {
                  const res = await deviceManager.connectWifi(host, port);
                  if (!res.ok && res.error) showToast('err', res.error);
                  else if (res.ok) showToast('ok', `Wi-Fi 기기(${host})에 연결했습니다.`);
                }}
                onDiscoverWifi={async () => {
                  await deviceManager.discoverWifiDevices();
                }}
                onScanWifiNetworks={async () => deviceManager.scanWifiNetworks()}
                onRefreshWifiStatus={async () => {
                  await deviceManager.refreshWifiStatus();
                }}
                onSaveWifiConfig={async (ssid, password, autoConnect) =>
                  deviceManager.saveWifiConfig(ssid, password, autoConnect)
                }
                onDisconnectWifiOnDevice={async (clearSaved) =>
                  deviceManager.disconnectWifiOnDevice(clearSaved)
                }
                onSyncCalendarImage={async (dataUrl) =>
                  deviceManager.syncCalendarDashboardImage(dataUrl)
                }
                pomodoroFocusMin={config.preferences?.pomodoroFocusMin ?? 25}
                pomodoroBreakMin={config.preferences?.pomodoroBreakMin ?? 5}
                onUpdatePomodoroDurations={async (focusMin, breakMin) => {
                  const nextConfig: AppConfig = {
                    ...config,
                    preferences: {
                      ...config.preferences,
                      pomodoroFocusMin: focusMin,
                      pomodoroBreakMin: breakMin,
                    },
                  };
                  mutateConfig(nextConfig);
                  if (deviceSnapshot.connectionState === ConnectionState.CONNECTED) {
                    const res = await deviceManager.syncProfileImagesAndConfig(nextConfig);
                    if (res.ok) {
                      showToast('ok', `뽀모도로 설정(${focusMin}분 / ${breakMin}분)을 기기에 적용했습니다.`);
                    } else if (res.error) {
                      showToast('err', res.error);
                    }
                  } else {
                    showToast('ok', `뽀모도로 설정(${focusMin}분 / ${breakMin}분)을 PC에 저장했습니다.`);
                  }
                }}
                onDisconnect={async () => {
                  await deviceManager.disconnect();
                  showToast('ok', 'USB 연결을 해제했습니다.');
                }}
                onTestConnection={() => deviceManager.testConnection()}
                onToggleAutoReconnect={(enabled) => {
                  deviceManager.setAutoReconnect(enabled);
                  mutateConfig({
                    ...config,
                    preferences: { ...config.preferences, autoReconnect: enabled },
                  });
                }}
                onRequestResetModal={() => setResetModalOpen(true)}
                onFlashingStateChange={(active) => deviceManager.setFlashingState(active)}
                onPostFlashReconnect={(reconnectedPortPath) =>
                  deviceManager.syncPostFlashConnection(reconnectedPortPath)
                }
                onApplyPcConfigToDevice={handleApplyToDevice}
                onLogFirmwareEvent={(level, message, details) => {
                  const lv =
                    level === 'ERROR'
                      ? LogLevel.ERROR
                      : level === 'WARN'
                        ? LogLevel.WARN
                        : LogLevel.INFO;
                  diagnostics.log(lv, 'FirmwareManager', message, details);
                }}
              />
            )}

            {/* Screen B: Macro Editor */}
            {activeNav === 'macros' && (
              <MacroEditorPanel
                macros={config.macros}
                macroEngine={macroEngine}
                isTestMode={isTestMode}
                visualFeedback={visualFeedback}
                onToggleTestMode={handleToggleTestMode}
                selectedSlotIndex={selectedSlotIndex}
                selectedSlotLabel={selectedButton.label}
                macroFolders={macroEngine.getFolders(config)}
                onCreateFolder={(name) => {
                  const res = macroEngine.createFolder(config, name);
                  if (res.ok) mutateConfig(res.config);
                  return { ok: res.ok, error: res.error };
                }}
                onRenameFolder={(oldName, newName) => {
                  const res = macroEngine.renameFolder(config, oldName, newName);
                  if (res.ok) mutateConfig(res.config);
                  return { ok: res.ok, error: res.error };
                }}
                onDeleteFolder={(folderName) => {
                  const res = macroEngine.deleteFolder(config, folderName);
                  if (res.ok) mutateConfig(res.config);
                  return { ok: res.ok, error: res.error };
                }}
                onMoveMacroFolder={(macroId, folderName) => {
                  const res = macroEngine.moveMacroFolder(config, macroId, folderName);
                  if (res.ok) mutateConfig(res.config);
                }}
                onCreateMacro={(draft) => {
                  const res = macroEngine.createMacro(config, draft);
                  if (res.ok) mutateConfig(res.config);
                  return { ok: res.ok, macroId: res.macro?.id, error: res.error };
                }}
                onUpdateMacro={(macro: MacroDefinition) => {
                  const res = macroEngine.updateMacro(config, macro);
                  if (res.ok) mutateConfig(res.config);
                  return { ok: res.ok, error: res.error };
                }}
                onDeleteMacro={(macroId) => {
                  mutateConfig(macroEngine.deleteMacro(config, macroId));
                }}
                onBindMacroToSelectedSlot={(macroId) => {
                  mutateConfig(
                    profileManager.assignMacroToButton(
                      config,
                      activeProfile.id,
                      selectedSlotIndex,
                      macroId
                    )
                  );
                  showToast('ok', `슬롯 ${selectedSlotIndex}(${selectedButton?.label ?? '선택 영역'})에 매크로를 연결했습니다.`);
                }}
                onToggleFavorite={(macroId) => {
                  const res = macroEngine.toggleFavorite(config, macroId);
                  if (res.ok) mutateConfig(res.config);
                }}
                onTestMacro={(macro) => macroEngine.executeMacroOnPc(macro)}
              />
            )}

            {/* Screen C: Profile Management */}
            {activeNav === 'profiles' && (
              <ProfilePanel
                profiles={config.profiles}
                activeProfileId={config.activeProfileId}
                onCreateProfile={(name, layout, desc) =>
                  mutateConfig(profileManager.createProfile(config, name, layout, desc))
                }
                onRenameProfile={(id, name, desc) =>
                  mutateConfig(profileManager.renameProfile(config, id, name, desc))
                }
                onDuplicateProfile={(id) =>
                  mutateConfig(profileManager.duplicateProfile(config, id))
                }
                onDeleteProfile={(id) => {
                  const res = profileManager.deleteProfile(config, id);
                  if (res.ok) mutateConfig(res.config);
                  return { ok: res.ok, error: res.error };
                }}
                onSwitchProfile={(id) =>
                  mutateConfig(profileManager.switchProfile(config, id))
                }
              />
            )}

            {/* Screen E: Config Management */}
            {activeNav === 'config' && (
              <ConfigPanel
                config={config}
                storageSource={storageSource}
                isDeviceConnected={isDeviceConnected}
                displayManager={displayManager}
                hasUnsavedChanges={hasUnsavedChanges}
                updateStatus={updateStatus}
                currentVersion="2.2.0"
                latestVersion={latestVersion}
                onCheckForUpdates={handleCheckForUpdates}
                onOpenUpdateModal={() => setUpdateModalOpen(true)}
                onSavePcConfig={handleSavePcConfig}
                onReloadPcConfig={async () => {
                  const { config: loaded, source } = await configManager.load();
                  setConfig(loaded);
                  setStorageSource(source);
                  setHasUnsavedChanges(false);
                  showToast('ok', '저장된 PC 설정을 다시 불러왔습니다.');
                }}
                onExportJson={handleExportJson}
                onImportJsonText={(raw) => {
                  const res = configManager.parseImportedJson(raw);
                  if (res.ok && res.config) {
                    mutateConfig(res.config);
                    return { ok: true };
                  }
                  return { ok: false, error: res.error };
                }}
                onApplyToDevice={handleApplyToDevice}
                onRequestResetDevice={() => setResetModalOpen(true)}
                onChangeSlotTransitionMode={(mode) =>
                  mutateConfig({
                    ...config,
                    preferences: {
                      ...config.preferences,
                      slotTransitionMode: mode,
                    },
                  })
                }
                onChangeMouseCursorSpeed={(speed) =>
                  mutateConfig({
                    ...config,
                    preferences: {
                      ...config.preferences,
                      mouseCursorSpeed: speed,
                    },
                  })
                }
                onChangeBackgroundTrayEnabled={(enabled) => {
                  mutateConfig({
                    ...config,
                    preferences: {
                      ...config.preferences,
                      backgroundTrayEnabled: enabled,
                    },
                  });
                  void window.roundMacroAPI?.app?.setBackgroundTrayEnabled(enabled);
                }}
                imageUploadProgress={imageUploadProgress}
              />
            )}

            {/* Screen F: Diagnostics */}
            {activeNav === 'diagnostics' && (
              <DiagnosticsPanel
                snapshot={deviceSnapshot}
                lastComm={diagnostics.getLastComm()}
                lastError={diagnostics.getLastError()}
                logs={diagnostics.getLogs()}
                trafficSnapshot={trafficSnapshot}
                onClearLogs={() => diagnostics.clearLogs()}
                onClearTraffic={() => diagnostics.clearTrafficStats()}
                onExportReport={handleExportDiagnostics}
              />
            )}
          </div>
        </main>
      </div>

      {/* Explicit confirmation modal for RESET_CONFIG */}
      <ResetConfirmModal
        open={resetModalOpen}
        deviceName={deviceSnapshot.deviceInfo?.deviceName ?? '연결된 ESP32-S3 기기'}
        isProcessing={resetInProgress}
        onCancel={() => setResetModalOpen(false)}
        onConfirmReset={handleConfirmResetDevice}
      />

      {/* Update Notification Modal */}
      <UpdateModal
        open={updateModalOpen}
        currentVersion="2.2.0"
        latestVersion={latestVersion}
        release={latestRelease}
        onClose={() => setUpdateModalOpen(false)}
      />

      {/* Per-Page Background Image Crop & Fit Modal */}
      <BackgroundImageModal
        isOpen={bgModalOpen}
        pageName={`페이지 ${activeProfile.activeMacroSlotIndex ?? 1}`}
        currentImage={activeSlotPage?.backgroundImage ?? null}
        onClose={() => setBgModalOpen(false)}
        onApply={(asset, applyToAll) => {
          mutateConfig(
            profileManager.setPageBackgroundImage(config, activeProfile.id, asset, applyToAll)
          );
          showToast(
            'ok',
            asset
              ? `배경 그림을 적용했습니다 (${applyToAll ? '전체 페이지' : `페이지 ${activeProfile.activeMacroSlotIndex ?? 1}`}).`
              : '배경 그림을 제거했습니다.'
          );
        }}
      />
    </div>
  );
}

export default App;
