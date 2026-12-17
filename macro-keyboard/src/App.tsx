import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  codeToAcceleratorKey,
  KEY_COLS,
  KNOB_ACTIONS,
  MEDIA_ACCELERATORS,
  MkConfig,
  MkFiredEvent,
  MkRegistrationStatus,
  MkSlot,
  withProgrammedKeys,
} from './shared/mk';
import { CANONICAL_KEYS, MODIFIER_LABELS } from './shared/keycodes';
import { MacroDefinition, MacroExecutionMode, MacroStep, MacroStepType, ModifierKey } from './shared/types';

const MODIFIERS: ModifierKey[] = ['CTRL', 'SHIFT', 'ALT', 'WIN'];

const STEP_LABELS: Partial<Record<MacroStepType, string>> = {
  [MacroStepType.KEY_COMBO]: '키 조합',
  [MacroStepType.DELAY]: '대기',
  [MacroStepType.LAUNCH_APP]: '프로그램 실행',
  [MacroStepType.OPEN_URL]: '웹 주소 열기',
};

function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

function newStep(type: MacroStepType): MacroStep {
  switch (type) {
    case MacroStepType.DELAY:
      return { id: uid(), type, delayMs: 200 };
    case MacroStepType.LAUNCH_APP:
      return { id: uid(), type, appPath: '', appName: '' };
    case MacroStepType.OPEN_URL:
      return { id: uid(), type, url: 'https://' };
    default:
      return { id: uid(), type: MacroStepType.KEY_COMBO, key: 'KeyC', modifiers: ['CTRL'] };
  }
}

function ensureMacro(slot: MkSlot): MacroDefinition {
  if (slot.macro) return slot.macro;
  const now = new Date().toISOString();
  return {
    id: `macro-${slot.id}`,
    name: slot.label,
    description: '',
    executionMode: MacroExecutionMode.PC_AGENT,
    steps: [],
    createdAt: now,
    updatedAt: now,
  };
}

function summarize(slot: MkSlot): string {
  const steps = slot.macro?.steps ?? [];
  if (steps.length === 0) return '비어 있음';
  const first = steps[0];
  const head =
    first.type === MacroStepType.KEY_COMBO
      ? [...(first.modifiers ?? []).map((m) => MODIFIER_LABELS[m]), CANONICAL_KEYS.find((k) => k.code === first.key)?.label ?? first.key].join('+')
      : STEP_LABELS[first.type] ?? first.type;
  return steps.length > 1 ? `${head} 외 ${steps.length - 1}단계` : head;
}

export default function App() {
  const [config, setConfig] = useState<MkConfig | null>(null);
  const [selectedId, setSelectedId] = useState<string>('key1');
  const [dirty, setDirty] = useState(false);
  const [registration, setRegistration] = useState<Record<string, MkRegistrationStatus>>({});
  const [log, setLog] = useState<string[]>([]);
  const [message, setMessage] = useState<string>('');
  const [learning, setLearning] = useState(false);
  const [includeKnobs, setIncludeKnobs] = useState(false);
  const api = window.mk;

  const pushLog = useCallback((line: string) => {
    setLog((prev) => [`${new Date().toLocaleTimeString()}  ${line}`, ...prev].slice(0, 100));
  }, []);

  useEffect(() => {
    if (!api) return;
    api.load().then(setConfig);
    return api.onFired((evt: MkFiredEvent) => {
      const r = evt.result;
      const text = r ? (r.success ? `실행 완료 (${r.stepsExecuted}단계, ${r.durationMs}ms)` : `실패: ${r.errorMessage ?? '알 수 없는 오류'}`) : evt.note ?? '';
      pushLog(`[${evt.slotId} / ${evt.accelerator}] ${text}`);
    });
  }, [api, pushLog]);

  const selected = useMemo(() => config?.slots.find((s) => s.id === selectedId) ?? null, [config, selectedId]);

  const updateSlot = useCallback((id: string, patch: Partial<MkSlot>) => {
    setConfig((prev) => (prev ? { ...prev, slots: prev.slots.map((s) => (s.id === id ? { ...s, ...patch } : s)) } : prev));
    setDirty(true);
  }, []);

  const updateSteps = useCallback(
    (slot: MkSlot, steps: MacroStep[]) => {
      const macro = ensureMacro(slot);
      updateSlot(slot.id, { macro: { ...macro, steps, updatedAt: new Date().toISOString() } });
    },
    [updateSlot],
  );

  // 단축키 감지 모드: 다음 눌린 키를 선택한 슬롯에 할당
  useEffect(() => {
    if (!learning || !api) return;
    void api.setCapture(true);
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      if (/^(Control|Shift|Alt|Meta)(Left|Right)$/.test(e.code)) {
        setMessage(`조합키 ${e.code} 감지됨. 이어지는 키를 기다리는 중…`);
        return;
      }
      const parts: string[] = [];
      if (e.ctrlKey) parts.push('Ctrl');
      if (e.altKey) parts.push('Alt');
      if (e.shiftKey) parts.push('Shift');
      if (e.metaKey) parts.push('Super');
      // 일부 장치는 code 가 비어 오므로 key 값으로 보완한다
      const code = e.code || (/^\d$/.test(e.key) ? `Digit${e.key}` : /^[a-z]$/i.test(e.key) ? `Key${e.key.toUpperCase()}` : e.key);
      const key = codeToAcceleratorKey(code);
      if (!key) {
        setMessage(`지원하지 않는 키입니다 (code=${e.code || '없음'}, key=${e.key}, keyCode=${e.keyCode}). 목록에서 직접 고르세요.`);
        setLearning(false);
        return;
      }
      parts.push(key);
      const accel = parts.join('+');
      if (/^[A-Z0-9]$/.test(accel)) {
        setMessage(`키보드가 일반 키 "${accel}" 를 보내고 있습니다. 제조사 소프트웨어에서 F13~F24 로 바꿔 주세요.`);
      } else {
        updateSlot(selectedId, { accelerator: accel });
        setMessage(`${accel} 감지됨`);
      }
      setLearning(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      void api.setCapture(false);
    };
  }, [api, learning, selectedId, updateSlot]);

  const save = async () => {
    if (!api || !config) return;
    const res = await api.save(config);
    if (!res.ok) {
      setMessage(`저장 실패: ${res.error}`);
      return;
    }
    const map: Record<string, MkRegistrationStatus> = {};
    res.registration.forEach((r) => (map[r.slotId] = r));
    setRegistration(map);
    setDirty(false);
    const failed = res.registration.filter((r) => !r.ok);
    setMessage(failed.length ? `저장됨. 등록 실패 ${failed.length}개: ${failed.map((f) => `${f.accelerator}`).join(', ')}` : '저장되었고 단축키가 등록되었습니다.');
  };

  // 키보드에 F13~F24를 써 넣고, 앱의 '받을 키'도 같은 값으로 맞춰 저장한다
  const program = async () => {
    if (!api || !config) return;
    const res = await api.programKeyboard(includeKnobs);
    if (!res.ok) {
      setMessage(`키보드 쓰기 실패: ${res.error}`);
      return;
    }
    const next: MkConfig = { ...config, slots: withProgrammedKeys(config.slots, includeKnobs) };
    setConfig(next);
    await api.save(next);
    setDirty(false);
    setMessage('키보드에 썼습니다. 실물 키를 눌러 확인하세요.');
  };

  const test = async (slotId: string) => {
    if (!api) return;
    // 실행은 저장된 설정 기준이므로 먼저 저장한다
    if (dirty) await save();
    const r = await api.runSlot(slotId);
    pushLog(`[테스트 ${slotId}] ${r ? (r.success ? '성공' : `실패: ${r.errorMessage}`) : '비어 있음'}`);
  };

  if (!api) {
    return <div className="p-8 text-slate-700">이 화면은 Electron 앱 안에서만 동작합니다. <code>npm run dev:electron</code> 으로 실행하세요.</div>;
  }
  if (!config) return <div className="p-8">불러오는 중…</div>;

  const keySlots = config.slots.filter((s) => s.group === 'key');
  const knobSlots = (n: number) => config.slots.filter((s) => s.id.startsWith(`knob${n}`));

  const SlotButton = ({ slot, compact }: { slot: MkSlot; compact?: boolean }) => {
    const reg = registration[slot.id];
    const active = slot.id === selectedId;
    return (
      <button
        onClick={() => setSelectedId(slot.id)}
        className={`rounded-xl border text-left p-3 transition ${compact ? 'min-w-28' : 'h-24'} ${active ? 'border-blue-500 bg-blue-50 ring-2 ring-blue-200' : 'border-slate-300 bg-white hover:bg-slate-50'}`}
      >
        <div className="text-xs text-slate-500">{slot.label}</div>
        <div className={`font-mono text-sm font-semibold ${!slot.accelerator && slot.macro?.steps.length ? 'text-red-600' : ''}`}>{slot.accelerator || '(미할당)'}</div>
        <div className={`text-xs mt-1 truncate ${reg && !reg.ok ? 'text-red-600' : 'text-slate-600'}`}>{reg && !reg.ok ? reg.error : summarize(slot)}</div>
      </button>
    );
  };

  return (
    <div className="h-full flex flex-col">
      <header className="flex items-center gap-3 px-5 py-3 border-b bg-white">
        <h1 className="font-bold text-lg">12키 + 2노브 매크로 키보드</h1>
        <label className="flex items-center gap-2 text-sm ml-4">
          <input type="checkbox" checked={config.enabled} onChange={(e) => { setConfig({ ...config, enabled: e.target.checked }); setDirty(true); }} />
          단축키 수신
        </label>
        <div className="flex-1 text-sm text-slate-600">{message}</div>
        <button
          onClick={() => {
            setConfig({ ...config, slots: withProgrammedKeys(config.slots, includeKnobs) });
            setDirty(true);
          }}
          className="px-3 py-1.5 rounded-lg border text-sm hover:bg-slate-50"
        >
          받을 키 기본값 맞추기
        </button>
        <label className="flex items-center gap-1 text-sm">
          <input type="checkbox" checked={includeKnobs} onChange={(e) => setIncludeKnobs(e.target.checked)} />
          노브 포함
        </label>
        <button onClick={program} className="px-3 py-1.5 rounded-lg border border-amber-500 text-sm hover:bg-amber-50">
          키보드에 쓰기
        </button>
        <button onClick={save} className={`px-4 py-1.5 rounded-lg text-white text-sm ${dirty ? 'bg-blue-600 hover:bg-blue-700' : 'bg-slate-400'}`}>
          저장 및 적용{dirty ? ' *' : ''}
        </button>
      </header>

      <div className="flex-1 grid grid-cols-[minmax(420px,1fr)_minmax(420px,1fr)] gap-4 p-4 overflow-hidden">
        <section className="overflow-auto space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-600 mb-2">키 (4 x 3)</h2>
            <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${KEY_COLS}, minmax(0, 1fr))` }}>
              {keySlots.map((s) => <SlotButton key={s.id} slot={s} />)}
            </div>
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-600 mb-2">노브</h2>
            <div className="space-y-2">
              {[1, 2].map((n) => (
                <div key={n} className="flex gap-2 items-stretch">
                  <div className="flex items-center text-sm font-semibold text-slate-500 w-14">노브 {n}</div>
                  {knobSlots(n).map((s, i) => (
                    <div key={s.id} className="flex-1">
                      <div className="text-[11px] text-slate-500 mb-0.5">{KNOB_ACTIONS[i].label}</div>
                      <SlotButton slot={s} compact />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-600 mb-2">실행 기록</h2>
            <pre className="text-xs bg-slate-900 text-slate-100 rounded-lg p-3 h-40 overflow-auto whitespace-pre-wrap">{log.join('\n') || '아직 기록이 없습니다.'}</pre>
          </div>
        </section>

        <section className="overflow-auto bg-white border rounded-xl p-4 space-y-4">
          {selected && (
            <>
              <div className="flex items-center gap-2">
                <h2 className="font-semibold">{selected.label}</h2>
                <button onClick={() => test(selected.id)} className="ml-auto px-3 py-1 rounded-lg border text-sm hover:bg-slate-50">지금 실행해 보기</button>
              </div>

              <div className="space-y-2">
                <div className="text-sm font-medium">받을 키</div>
                <div className="flex gap-2 flex-wrap items-center">
                  <input
                    value={selected.accelerator}
                    onChange={(e) => updateSlot(selected.id, { accelerator: e.target.value })}
                    placeholder="예: F13, Ctrl+Shift+F14"
                    className="border rounded-lg px-2 py-1 font-mono text-sm w-52"
                  />
                  <button onClick={() => { setLearning(!learning); setMessage(learning ? '감지를 취소했습니다.' : '키보드의 해당 키(또는 노브)를 눌러주세요…'); }} className={`px-3 py-1 rounded-lg border text-sm ${learning ? 'bg-amber-100 border-amber-400' : 'hover:bg-slate-50'}`}>
                    {learning ? '입력 대기 중… (누르면 취소)' : '키 감지'}
                  </button>
                  <select value="" onChange={(e) => e.target.value && updateSlot(selected.id, { accelerator: e.target.value })} className="border rounded-lg px-2 py-1 text-sm">
                    <option value="">미디어 키 선택…</option>
                    {MEDIA_ACCELERATORS.map((m) => <option key={m.value} value={m.value}>{m.label} ({m.value})</option>)}
                  </select>
                  <button onClick={() => updateSlot(selected.id, { accelerator: '' })} className="px-2 py-1 text-sm text-slate-500 hover:text-red-600">지우기</button>
                </div>
                <p className="text-xs text-slate-500">제조사 소프트웨어에서 이 키/노브를 같은 키(F13~F24 등)로 설정해 두세요. 다른 프로그램이 같은 키를 쓰면 등록에 실패할 수 있습니다.</p>
              </div>

              <div className="space-y-2">
                <div className="text-sm font-medium">실행할 동작</div>
                {(selected.macro?.steps ?? []).map((step, idx) => (
                  <StepRow
                    key={step.id}
                    step={step}
                    onChange={(ns) => updateSteps(selected, (selected.macro?.steps ?? []).map((s, i) => (i === idx ? ns : s)))}
                    onRemove={() => updateSteps(selected, (selected.macro?.steps ?? []).filter((_, i) => i !== idx))}
                    onMove={(d) => {
                      const arr = [...(selected.macro?.steps ?? [])];
                      const j = idx + d;
                      if (j < 0 || j >= arr.length) return;
                      [arr[idx], arr[j]] = [arr[j], arr[idx]];
                      updateSteps(selected, arr);
                    }}
                    pick={() => api.pickExecutable()}
                  />
                ))}
                <div className="flex gap-2 flex-wrap pt-1">
                  {(Object.keys(STEP_LABELS) as MacroStepType[]).map((t) => (
                    <button key={t} onClick={() => updateSteps(selected, [...(selected.macro?.steps ?? []), newStep(t)])} className="px-3 py-1 rounded-lg border text-sm hover:bg-slate-50">
                      + {STEP_LABELS[t]}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function StepRow({ step, onChange, onRemove, onMove, pick }: { step: MacroStep; onChange: (s: MacroStep) => void; onRemove: () => void; onMove: (d: number) => void; pick: () => Promise<string | null> }) {
  return (
    <div className="flex items-center gap-2 border rounded-lg p-2 bg-slate-50 flex-wrap">
      <span className="text-xs font-semibold w-24 text-slate-600">{STEP_LABELS[step.type]}</span>

      {step.type === MacroStepType.KEY_COMBO && (
        <>
          {MODIFIERS.map((m) => (
            <label key={m} className="text-xs flex items-center gap-1">
              <input
                type="checkbox"
                checked={step.modifiers?.includes(m) ?? false}
                onChange={(e) => {
                  const cur = new Set(step.modifiers ?? []);
                  if (e.target.checked) cur.add(m); else cur.delete(m);
                  onChange({ ...step, modifiers: MODIFIERS.filter((x) => cur.has(x)) });
                }}
              />
              {MODIFIER_LABELS[m]}
            </label>
          ))}
          <select value={step.key ?? ''} onChange={(e) => onChange({ ...step, key: e.target.value })} className="border rounded px-1 py-0.5 text-sm">
            {CANONICAL_KEYS.map((k) => <option key={k.code} value={k.code}>{k.label}</option>)}
          </select>
        </>
      )}

      {step.type === MacroStepType.DELAY && (
        <label className="text-sm flex items-center gap-1">
          <input type="number" min={10} max={10000} value={step.delayMs ?? 200} onChange={(e) => onChange({ ...step, delayMs: Math.min(10000, Math.max(10, Number(e.target.value) || 10)) })} className="border rounded px-1 py-0.5 w-24" />
          ms
        </label>
      )}

      {step.type === MacroStepType.LAUNCH_APP && (
        <>
          <input readOnly value={step.appPath ?? ''} placeholder="프로그램을 선택하세요" className="border rounded px-2 py-0.5 text-sm flex-1 min-w-40 bg-white" />
          <button
            onClick={async () => {
              const p = await pick();
              if (p) onChange({ ...step, appPath: p, appName: p.split(/[\\/]/).pop() ?? p });
            }}
            className="px-2 py-0.5 border rounded text-sm hover:bg-white"
          >
            찾아보기
          </button>
        </>
      )}

      {step.type === MacroStepType.OPEN_URL && (
        <input value={step.url ?? ''} onChange={(e) => onChange({ ...step, url: e.target.value })} className="border rounded px-2 py-0.5 text-sm flex-1 min-w-40" />
      )}

      <div className="ml-auto flex gap-1">
        <button onClick={() => onMove(-1)} className="px-1.5 border rounded text-xs hover:bg-white">↑</button>
        <button onClick={() => onMove(1)} className="px-1.5 border rounded text-xs hover:bg-white">↓</button>
        <button onClick={onRemove} className="px-1.5 border rounded text-xs text-red-600 hover:bg-white">삭제</button>
      </div>
    </div>
  );
}
