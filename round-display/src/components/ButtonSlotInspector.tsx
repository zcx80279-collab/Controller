import React, { useEffect, useState } from 'react';
import {
  ClipboardPaste,
  Copy,
  Image as ImageIcon,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CircularButtonConfig,
  CustomZoneStyle,
  LayoutPreset,
  MacroDefinition,
  MacroExecutionMode,
  MacroStepType,
  ProfileDefinition,
} from '../shared/types';
import { clampCustomRect } from '../shared/geometry';
import { MacroEngine } from '../modules/MacroEngine';

interface ButtonSlotInspectorProps {
  profile: ProfileDefinition;
  selectedButton: CircularButtonConfig | null;
  macros: MacroDefinition[];
  macroEngine: MacroEngine;
  copiedButtonSlot: CircularButtonConfig | null;
  onUpdateButton: (slotIndex: number, patch: Partial<CircularButtonConfig>) => void;
  onAssignMacro: (slotIndex: number, macroId: string | null) => void;
  onChangeLayout: (layout: LayoutPreset) => void;
  onSwitchMacroSlot: (profileId: string, slotIndex: number) => void;
  onJumpToMacroEditor: () => void;
  onCopySlot: (button: CircularButtonConfig) => void;
  onPasteSlot: (slotIndex: number) => void;
  onOpenBackgroundModal: () => void;
  onClearBackgroundImage: () => void;
  onAddCustomZone: () => void;
  onDuplicateCustomZone: (slotIndex: number) => void;
  onDeleteCustomZone: (slotIndex: number) => void;
  onClearCustomZones?: () => void;
  onSelectSlot?: (slotIndex: number) => void;
  onChangeCustomZoneCount?: (count: number) => void;
}

const COLOR_SWATCHES = [
  '#1E293B',
  '#334155',
  '#2563EB',
  '#0284C7',
  '#0F766E',
  '#4F46E5',
  '#B45309',
  '#991B1B',
];

const MODE_DESC: Record<MacroExecutionMode, string> = {
  [MacroExecutionMode.DEVICE_HID]: '기기 단독 실행 (USB HID)',
  [MacroExecutionMode.PC_AGENT]: 'PC 프로그램 필요 (USB CDC)',
  [MacroExecutionMode.HYBRID]: '하이브리드 (HID 우선 / PC 대체)',
};

const ZONE_STYLE_OPTIONS: Array<{ value: CustomZoneStyle; label: string; hint: string }> = [
  { value: 'INVISIBLE', label: '완전 투명 (기본)', hint: '배경 그림·아이콘만 표시' },
  { value: 'OUTLINE', label: '테두리만', hint: '얇은 네모 테두리 표시' },
  { value: 'TINTED', label: '반투명', hint: '배경 위에 색상 반투명 겹침' },
  { value: 'SOLID', label: '단색 채움', hint: '불투명 버튼 박스 표시' },
];

export const ButtonSlotInspector: React.FC<ButtonSlotInspectorProps> = ({
  profile,
  selectedButton,
  macros,
  macroEngine,
  copiedButtonSlot,
  onUpdateButton,
  onAssignMacro,
  onChangeLayout,
  onSwitchMacroSlot,
  onJumpToMacroEditor,
  onCopySlot,
  onPasteSlot,
  onOpenBackgroundModal,
  onClearBackgroundImage,
  onAddCustomZone,
  onDuplicateCustomZone,
  onDeleteCustomZone,
  onClearCustomZones,
  onSelectSlot,
  onChangeCustomZoneCount,
}) => {
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const assignedMacro = selectedButton?.macroId
    ? macros.find((m) => m.id === selectedButton.macroId)
    : undefined;

  const activeSlotIndex = profile.activeMacroSlotIndex ?? 1;
  const activePage =
    profile.macroSlots?.find((s) => s.slotIndex === activeSlotIndex) ?? profile.macroSlots?.[0];
  const activeLayout = activePage?.layout ?? profile.layout;
  const isCustomZones = activeLayout === LayoutPreset.CUSTOM_ZONES;
  const hasBgImage = Boolean(activePage?.backgroundImage?.dataUrl);
  const customZoneButtons = isCustomZones ? (activePage?.buttons ?? profile.buttons) : [];

  useEffect(() => {
    setConfirmClearAll(false);
  }, [profile.id, activeSlotIndex, activeLayout]);

  const handleIconFileUpload = (file?: File) => {
    if (!file || !selectedButton) return;
    if (!file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUpdateButton(selectedButton.slotIndex, {
          icon: {
            dataUrl: reader.result,
            scale: selectedButton.icon?.scale ?? 0.78,
            offsetX: selectedButton.icon?.offsetX ?? 0,
            offsetY: selectedButton.icon?.offsetY ?? 0,
            opacity: selectedButton.icon?.opacity ?? 1,
          },
        });
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-md p-5 space-y-5">
      {/* Macro Slot Selector Tabs (1, 2, 3) */}
      <div className="bg-slate-50 p-3 rounded-md border border-slate-200 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-800">
            페이지 전환 ({activeSlotIndex}/3)
          </span>
          <span className="text-[11px] text-slate-500">
            페이지별 독립 배경·레이아웃·버튼 구성
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {[1, 2, 3].map((slotIdx) => {
            const isActive = activeSlotIndex === slotIdx;
            const slotPage = profile.macroSlots?.find((s) => s.slotIndex === slotIdx);
            const assignedCount = slotPage?.buttons.filter((b) => Boolean(b.macroId)).length ?? 0;
            const totalBtns = slotPage?.buttons.length ?? 0;
            const pageLayout = slotPage?.layout ?? profile.layout;

            return (
              <button
                key={slotIdx}
                type="button"
                onClick={() => onSwitchMacroSlot(profile.id, slotIdx)}
                className={`p-2 rounded-md border text-left transition-colors ${
                  isActive
                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-bold">페이지 {slotIdx}</span>
                  {slotPage?.backgroundImage?.dataUrl && (
                    <ImageIcon className={`w-3 h-3 ${isActive ? 'text-blue-100' : 'text-blue-500'}`} />
                  )}
                </div>
                <div className={`text-[10px] truncate ${isActive ? 'text-blue-100' : 'text-slate-500'}`}>
                  {pageLayout === LayoutPreset.CUSTOM_ZONES ? '자유배치' : `${totalBtns}버튼`} · 매크로 {assignedCount}/{totalBtns}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Per-Page Background Image & Layout Controls */}
      <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold text-slate-800">
              페이지 {activeSlotIndex} 배경 그림 & 레이아웃
            </div>
            <div className="text-[11px] text-slate-500">
              {hasBgImage ? '사용자 배경 그림 적용됨 (360×360)' : '기본 단색 배경 사용 중'}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenBackgroundModal}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>{hasBgImage ? '배경 그림 변경' : '배경 그림 넣기'}</span>
            </button>
            {hasBgImage && (
              <button
                type="button"
                onClick={onClearBackgroundImage}
                className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-red-600 bg-white border border-red-200 hover:bg-red-50 rounded-md transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>제거</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { value: LayoutPreset.RADIAL_4_CENTER, label: '4버튼 원형' },
            { value: LayoutPreset.RADIAL_6_CENTER, label: '6버튼 원형' },
            { value: LayoutPreset.RADIAL_8_CENTER, label: '8버튼 원형' },
            { value: LayoutPreset.CUSTOM_ZONES, label: '커스텀 네모박스' },
          ].map((preset) => (
            <button
              key={preset.value}
              type="button"
              onClick={() => onChangeLayout(preset.value)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                activeLayout === preset.value
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {isCustomZones && (
          <div className="pt-2 border-t border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-600">
                그림 위에 네모박스를 올려 크기·위치를 맞춘 뒤 매크로를 연결하세요.
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                {customZoneButtons.length > 0 && onClearCustomZones && (
                  confirmClearAll ? (
                    <div className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-red-50 border border-red-200">
                      <span className="text-[11px] font-medium text-red-700">전체 삭제할까요?</span>
                      <button
                        type="button"
                        onClick={() => {
                          onClearCustomZones();
                          setConfirmClearAll(false);
                        }}
                        className="px-1.5 py-0.5 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded"
                      >
                        확인
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearAll(false)}
                        className="px-1.5 py-0.5 text-[11px] font-medium text-slate-600 bg-white border border-slate-300 hover:bg-slate-100 rounded"
                      >
                        취소
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-600 bg-white border border-red-200 hover:bg-red-50 rounded-md whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>전체 삭제</span>
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={onAddCustomZone}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>네모박스 추가</span>
                </button>
              </div>
            </div>

            {/* Custom Box Count Adjuster */}
            {onChangeCustomZoneCount && (
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-sky-50/70 border border-sky-200 rounded-md text-xs">
                <div className="font-semibold text-slate-800">
                  네모박스 갯수 조절 ({customZoneButtons.length}개)
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="inline-flex items-center bg-white border border-slate-300 rounded overflow-hidden">
                    <button
                      type="button"
                      onClick={() => onChangeCustomZoneCount(Math.max(0, customZoneButtons.length - 1))}
                      className="px-2 py-1 text-slate-700 hover:bg-slate-100 font-bold"
                      title="박스 1개 감소"
                    >
                      -
                    </button>
                    <input
                      type="number"
                      min={0}
                      max={24}
                      value={customZoneButtons.length}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        if (Number.isFinite(val)) {
                          onChangeCustomZoneCount(val);
                        }
                      }}
                      className="w-12 py-1 text-center font-mono text-xs border-x border-slate-300 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => onChangeCustomZoneCount(Math.min(24, customZoneButtons.length + 1))}
                      className="px-2 py-1 text-slate-700 hover:bg-slate-100 font-bold"
                      title="박스 1개 증가"
                    >
                      +
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    {[2, 4, 6, 8, 10].map((num) => (
                      <button
                        key={num}
                        type="button"
                        onClick={() => onChangeCustomZoneCount(num)}
                        className={`px-2 py-1 rounded text-[11px] font-mono border transition-colors ${
                          customZoneButtons.length === num
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        {num}개
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {customZoneButtons.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-700">
                  등록된 네모박스 ({customZoneButtons.length}개)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {customZoneButtons.map((zoneBtn) => {
                    const isZoneSelected = selectedButton?.slotIndex === zoneBtn.slotIndex;
                    return (
                      <div
                        key={zoneBtn.id}
                        className={`inline-flex items-center rounded-md border text-xs transition-colors ${
                          isZoneSelected
                            ? 'bg-sky-50 border-sky-400 text-sky-900 font-semibold'
                            : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectSlot?.(zoneBtn.slotIndex)}
                          className="px-2 py-1 text-left truncate max-w-[140px]"
                          title={`${zoneBtn.label} (#${zoneBtn.slotIndex}) 선택`}
                        >
                          #{zoneBtn.slotIndex} {zoneBtn.label}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteCustomZone(zoneBtn.slotIndex)}
                          aria-label={`네모박스 #${zoneBtn.slotIndex} 삭제`}
                          title={`네모박스 #${zoneBtn.slotIndex} 삭제`}
                          className="px-1.5 py-1 text-slate-400 hover:text-red-600 border-l border-slate-200 transition-colors"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {!selectedButton ? (
        <div className="p-6 text-center bg-slate-50 border border-dashed border-slate-300 rounded-md space-y-3">
          <p className="text-xs text-slate-600">
            아직 이 페이지에 커스텀 네모박스가 없거나 선택된 영역이 없습니다.
          </p>
          <button
            type="button"
            onClick={onAddCustomZone}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md"
          >
            <Plus className="w-4 h-4" />
            <span>첫 네모박스 만들기</span>
          </button>
        </div>
      ) : (
        <>
          {/* Copy / Paste Slot Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-slate-50 border border-slate-200 rounded-md">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onCopySlot(selectedButton)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 shadow-sm transition-colors whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5 text-slate-500" />
                <span>이 슬롯 복사</span>
              </button>

              <button
                type="button"
                disabled={!copiedButtonSlot}
                onClick={() => onPasteSlot(selectedButton.slotIndex)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 disabled:opacity-40 shadow-sm transition-colors whitespace-nowrap"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                <span>붙여넣기</span>
              </button>

              {isCustomZones && (
                <>
                  <button
                    type="button"
                    onClick={() => onDuplicateCustomZone(selectedButton.slotIndex)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 whitespace-nowrap"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>박스 복제</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteCustomZone(selectedButton.slotIndex)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-600 bg-white border border-red-200 rounded-md hover:bg-red-50 whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>삭제</span>
                  </button>
                </>
              )}
            </div>

            {copiedButtonSlot && (
              <div className="text-[11px] text-slate-600 font-mono truncate max-w-[180px]">
                클립보드: #{copiedButtonSlot.slotIndex} ({copiedButtonSlot.label})
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                페이지 {activeSlotIndex} · {isCustomZones ? `네모박스 #${selectedButton.slotIndex}` : `버튼 #${selectedButton.slotIndex}`} 편집
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                버튼 이름, 투명 PNG 아이콘, 표시 방식 및 매크로 연결을 편집합니다.
              </p>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={selectedButton.enabled}
                onChange={(e) => onUpdateButton(selectedButton.slotIndex, { enabled: e.target.checked })}
                className="rounded border-slate-300 text-blue-600"
              />
              <span>활성</span>
            </label>
          </div>

          {/* Custom Zone Geometry & Device Visibility Settings */}
          {isCustomZones && selectedButton.rect && (
            <div className="p-3 bg-sky-50/60 border border-sky-200 rounded-md space-y-3">
              <div className="text-xs font-semibold text-slate-800">네모박스 위치 · 크기 (360×360 기준)</div>
              <div className="grid grid-cols-4 gap-2">
                {(['x', 'y', 'w', 'h'] as const).map((axis) => (
                  <div key={axis}>
                    <label className="block text-[10px] font-semibold uppercase text-slate-600 mb-0.5">
                      {axis === 'w' ? '너비(W)' : axis === 'h' ? '높이(H)' : axis.toUpperCase()}
                    </label>
                    <input
                      type="number"
                      value={selectedButton.rect![axis]}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (!Number.isFinite(val)) return;
                        onUpdateButton(selectedButton.slotIndex, {
                          rect: clampCustomRect({ ...selectedButton.rect!, [axis]: val }),
                        });
                      }}
                      className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded bg-white"
                    />
                  </div>
                ))}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">기기 화면 표시 방식</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {ZONE_STYLE_OPTIONS.map((opt) => {
                    const active = (selectedButton.zoneStyle ?? 'INVISIBLE') === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => onUpdateButton(selectedButton.slotIndex, { zoneStyle: opt.value })}
                        className={`px-2.5 py-1.5 rounded border text-left transition-colors ${
                          active
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className="text-xs font-semibold">{opt.label}</div>
                        <div className={`text-[10px] ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                          {opt.hint}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedButton.touchFeedbackEnabled ?? true}
                    onChange={(e) =>
                      onUpdateButton(selectedButton.slotIndex, { touchFeedbackEnabled: e.target.checked })
                    }
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <Sparkles className="w-3.5 h-3.5 text-sky-600" />
                  <span>터치 시 테두리 발광 효과</span>
                </label>

                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedButton.showLabel ?? false}
                    onChange={(e) =>
                      onUpdateButton(selectedButton.slotIndex, { showLabel: e.target.checked })
                    }
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>기기 화면에 라벨 표시</span>
                </label>
              </div>
            </div>
          )}

          {/* Transparent PNG Icon Overlay Section */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-slate-800">투명 PNG 아이콘 배치</div>
                <div className="text-[11px] text-slate-500">
                  빈 버튼이나 네모박스 위에 투명 PNG 아이콘을 직접 올립니다.
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <label className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md cursor-pointer whitespace-nowrap">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{selectedButton.icon ? '아이콘 변경' : 'PNG 업로드'}</span>
                  <input
                    type="file"
                    accept="image/png,image/webp"
                    className="hidden"
                    onChange={(e) => handleIconFileUpload(e.target.files?.[0])}
                  />
                </label>
                {selectedButton.icon && (
                  <button
                    type="button"
                    onClick={() => onUpdateButton(selectedButton.slotIndex, { icon: null })}
                    className="px-2 py-1.5 text-xs font-medium text-red-600 bg-white border border-red-200 hover:bg-red-50 rounded-md"
                  >
                    제거
                  </button>
                )}
              </div>
            </div>

            {selectedButton.icon && (
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200">
                <div>
                  <label className="block text-[10px] text-slate-600 mb-0.5">
                    크기 ({Math.round(selectedButton.icon.scale * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0.25}
                    max={1.8}
                    step={0.05}
                    value={selectedButton.icon.scale}
                    onChange={(e) =>
                      onUpdateButton(selectedButton.slotIndex, {
                        icon: { ...selectedButton.icon!, scale: parseFloat(e.target.value) },
                      })
                    }
                    className="w-full accent-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-600 mb-0.5">
                    좌우 미세이동 ({selectedButton.icon.offsetX}px)
                  </label>
                  <input
                    type="range"
                    min={-40}
                    max={40}
                    step={1}
                    value={selectedButton.icon.offsetX}
                    onChange={(e) =>
                      onUpdateButton(selectedButton.slotIndex, {
                        icon: { ...selectedButton.icon!, offsetX: parseInt(e.target.value, 10) },
                      })
                    }
                    className="w-full accent-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-600 mb-0.5">
                    상하 미세이동 ({selectedButton.icon.offsetY}px)
                  </label>
                  <input
                    type="range"
                    min={-40}
                    max={40}
                    step={1}
                    value={selectedButton.icon.offsetY}
                    onChange={(e) =>
                      onUpdateButton(selectedButton.slotIndex, {
                        icon: { ...selectedButton.icon!, offsetY: parseInt(e.target.value, 10) },
                      })
                    }
                    className="w-full accent-blue-600"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Button Labels */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">버튼 이름 (PC 표시)</label>
              <input
                type="text"
                value={selectedButton.label}
                onChange={(e) => onUpdateButton(selectedButton.slotIndex, { label: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-500"
                maxLength={24}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                기기 화면 짧은 라벨 (최대 8자)
              </label>
              <input
                type="text"
                value={selectedButton.shortLabel}
                onChange={(e) =>
                  onUpdateButton(selectedButton.slotIndex, { shortLabel: e.target.value.slice(0, 8) })
                }
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-blue-500"
                maxLength={8}
              />
            </div>
          </div>

          {/* Accent Color */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-2">
              {isCustomZones ? '테두리 / 발광 강조 색상' : '버튼 배경 색상'}
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {COLOR_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => onUpdateButton(selectedButton.slotIndex, { accentColor: hex })}
                  className={`w-7 h-7 rounded-md border transition-transform ${
                    selectedButton.accentColor === hex
                      ? 'border-blue-600 ring-2 ring-blue-200 scale-105'
                      : 'border-slate-300'
                  }`}
                  style={{ backgroundColor: hex }}
                  aria-label={`색상 ${hex}`}
                />
              ))}
            </div>
          </div>

          {!isCustomZones && (
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={selectedButton.touchFeedbackEnabled ?? true}
                onChange={(e) =>
                  onUpdateButton(selectedButton.slotIndex, { touchFeedbackEnabled: e.target.checked })
                }
                className="rounded border-slate-300 text-blue-600"
              />
              <Sparkles className="w-3.5 h-3.5 text-sky-600" />
              <span>터치 시 테두리 발광 효과</span>
            </label>
          )}

          {/* Macro Assignment */}
          <div className="pt-3 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-700">연결된 매크로</label>
              <button
                type="button"
                onClick={onJumpToMacroEditor}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800 whitespace-nowrap shrink-0"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>매크로 편집으로 이동</span>
              </button>
            </div>

            <select
              value={selectedButton.macroId ?? ''}
              onChange={(e) => onAssignMacro(selectedButton.slotIndex, e.target.value || null)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-blue-500"
            >
              <option value="">-- 매크로 미할당 --</option>
              {macros.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} [{m.executionMode}]
                </option>
              ))}
            </select>

            {assignedMacro ? (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs space-y-1.5">
                <div className="flex items-center justify-between text-slate-700">
                  <span className="font-medium">{assignedMacro.name}</span>
                  <span className="font-mono text-slate-500">{MODE_DESC[assignedMacro.executionMode]}</span>
                </div>
                <div className="font-mono text-slate-600">
                  동작: {macroEngine.summarizeSteps(assignedMacro.steps)}
                </div>
                {assignedMacro.steps
                  .filter((s) => s.type === MacroStepType.LAUNCH_APP && s.appPath)
                  .map((s) => (
                    <div key={s.id} className="pt-1 border-t border-slate-200 text-slate-600 space-y-0.5">
                      <div className="font-mono truncate" title={s.appPath}>
                        경로: {s.appPath}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        설정 창을 닫아도 시스템 트레이 백그라운드 실행이 켜져 있으면 기기 터치 시 자동 실행됩니다.
                      </div>
                    </div>
                  ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                이 영역에는 아직 매크로가 연결되어 있지 않습니다.
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
};
