import { CANONICAL_KEYS, MODIFIER_LABELS } from './keycodes';
import type { MkSlot } from './mk';
import { MacroStep, MacroStepType } from './types';

function describeStep(step: MacroStep): string {
  switch (step.type) {
    case MacroStepType.KEY_COMBO:
      return [...(step.modifiers ?? []).map((m) => MODIFIER_LABELS[m]), CANONICAL_KEYS.find((k) => k.code === step.key)?.label ?? step.key].join('+');
    case MacroStepType.LAUNCH_APP:
      return (step.appName || step.appPath || '프로그램').split(/[\\/]/).pop()!.replace(/\.(exe|lnk)$/i, '');
    case MacroStepType.OPEN_URL:
      return (step.url ?? '').replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '') || '웹 주소';
    case MacroStepType.DELAY:
      return `대기 ${step.delayMs ?? 0}ms`;
    default:
      return step.type;
  }
}

/** 슬롯에 등록한 동작을 한 줄로 */
export function summarize(slot: MkSlot): string {
  const steps = slot.macro?.steps ?? [];
  if (steps.length === 0) return '비어 있음';
  const head = describeStep(steps[0]);
  return steps.length > 1 ? `${head} 외 ${steps.length - 1}단계` : head;
}
