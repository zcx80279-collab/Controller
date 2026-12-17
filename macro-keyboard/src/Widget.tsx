import { CSSProperties, useEffect, useState } from 'react';
import { KEY_COLS, KNOB_ACTIONS, MkConfig, MkSlot } from './shared/mk';
import { summarize } from './shared/summary';

const DRAG = { WebkitAppRegion: 'drag' } as CSSProperties;
const NO_DRAG = { WebkitAppRegion: 'no-drag' } as CSSProperties;

/** 등록한 동작을 키보드 배치대로 보여주는 항상 위 작은 창 */
export default function Widget() {
  const [config, setConfig] = useState<MkConfig | null>(null);
  const [lit, setLit] = useState('');

  useEffect(() => {
    const api = window.mk;
    if (!api) return;
    api.load().then(setConfig);
    const offConfig = api.onConfig(setConfig);
    let timer = 0;
    const offFired = api.onFired((e) => {
      setLit(e.slotId);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setLit(''), 600);
    });
    return () => {
      offConfig();
      offFired();
      window.clearTimeout(timer);
    };
  }, []);

  if (!config) return null;

  const cell = (slot: MkSlot, label: string) => {
    const empty = !slot.macro?.steps.length;
    return (
      <div key={slot.id} title={summarize(slot)} className={`rounded-md px-1.5 py-1 min-w-0 ${lit === slot.id ? 'bg-blue-500' : empty ? 'bg-slate-800' : 'bg-slate-700'}`}>
        <div className="text-[10px] text-slate-400">{label}</div>
        <div className={`text-xs truncate ${empty ? 'text-slate-600' : 'text-white'}`}>{empty ? '—' : summarize(slot)}</div>
      </div>
    );
  };

  return (
    <div className="h-full flex flex-col gap-1.5 p-2 bg-slate-900 text-slate-100 select-none" style={DRAG}>
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold flex-1">매크로 키보드{config.enabled ? '' : ' (수신 꺼짐)'}</span>
        <button style={NO_DRAG} onClick={() => window.mk?.openMain()} className="text-xs text-slate-300 hover:text-white">설정</button>
        <button style={NO_DRAG} onClick={() => window.mk?.toggleWidget()} className="text-xs text-slate-300 hover:text-white px-1">✕</button>
      </div>
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${KEY_COLS}, minmax(0, 1fr))` }}>
        {config.slots.filter((s) => s.group === 'key').map((s, i) => cell(s, String(i + 1)))}
      </div>
      {[1, 2].map((n) => (
        <div key={n} className="grid grid-cols-3 gap-1">
          {config.slots.filter((s) => s.id.startsWith(`knob${n}`)).map((s, i) => cell(s, `노브${n} ${KNOB_ACTIONS[i].label}`))}
        </div>
      ))}
    </div>
  );
}
