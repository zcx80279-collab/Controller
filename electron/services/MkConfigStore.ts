import * as fs from 'fs';
import * as path from 'path';
import { createDefaultConfig, createDefaultSlots, MkConfig, MkSlot } from '../../src/shared/mk';

/** userData/mk-config.json 원자적 저장 + 백업 */
export class MkConfigStore {
  private readonly primary: string;
  private readonly backup: string;
  private readonly temp: string;

  constructor(baseDir: string) {
    this.primary = path.join(baseDir, 'mk-config.json');
    this.backup = path.join(baseDir, 'mk-config.bak.json');
    this.temp = path.join(baseDir, 'mk-config.tmp.json');
  }

  load(): MkConfig {
    for (const file of [this.primary, this.backup]) {
      if (!fs.existsSync(file)) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
        const normalized = normalize(parsed);
        if (normalized) return normalized;
      } catch {
        // 다음 후보 시도
      }
    }
    return createDefaultConfig();
  }

  save(config: MkConfig): { ok: boolean; error?: string } {
    try {
      const normalized = normalize(config);
      if (!normalized) return { ok: false, error: '설정 구조가 올바르지 않습니다.' };
      fs.mkdirSync(path.dirname(this.primary), { recursive: true });
      fs.writeFileSync(this.temp, JSON.stringify(normalized, null, 2), 'utf-8');
      if (fs.existsSync(this.primary)) fs.copyFileSync(this.primary, this.backup);
      fs.renameSync(this.temp, this.primary);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
}

/** 저장된 슬롯과 기본 슬롯을 병합해 항상 18개 슬롯이 유지되도록 한다 */
export function normalize(raw: unknown): MkConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const cfg = raw as Partial<MkConfig>;
  if (!Array.isArray(cfg.slots)) return null;
  const byId = new Map<string, MkSlot>();
  for (const s of cfg.slots) {
    if (s && typeof s.id === 'string') byId.set(s.id, s);
  }
  const slots = createDefaultSlots().map((def) => {
    const saved = byId.get(def.id);
    if (!saved) return def;
    return {
      ...def,
      accelerator: typeof saved.accelerator === 'string' ? saved.accelerator : def.accelerator,
      macro: saved.macro && Array.isArray(saved.macro.steps) ? saved.macro : null,
    };
  });
  return {
    version: 1,
    enabled: cfg.enabled !== false,
    slots,
    approvedExecutables: Array.isArray(cfg.approvedExecutables)
      ? cfg.approvedExecutables.filter((p): p is string => typeof p === 'string')
      : [],
  };
}
