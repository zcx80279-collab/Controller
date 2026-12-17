import { globalShortcut } from 'electron';
import { MkConfig, MkRegistrationStatus } from '../../src/shared/mk';

/**
 * F13~F24 / 미디어 키 등을 Electron globalShortcut 으로 등록하고,
 * 눌림이 감지되면 슬롯 ID 로 콜백을 호출한다.
 * 키를 길게 누르면 반복 이벤트가 오므로 슬롯별 실행 중 가드를 둔다.
 */
export class HotkeyService {
  private registered: string[] = [];
  private running = new Set<string>();

  constructor(private readonly onTrigger: (slotId: string, accelerator: string) => Promise<void>) {}

  apply(config: MkConfig): MkRegistrationStatus[] {
    this.unregisterAll();
    const results: MkRegistrationStatus[] = [];
    if (!config.enabled) return results;

    const seen = new Map<string, string>();
    for (const slot of config.slots) {
      const accel = slot.accelerator.trim();
      // 동작이 없는 슬롯은 등록하지 않는다 (볼륨 같은 미디어 키를 가로채지 않도록)
      if (!accel || !slot.macro?.steps.length) continue;

      if (/^[A-Za-z0-9]$/.test(accel)) {
        results.push({ slotId: slot.id, accelerator: accel, ok: false, error: '일반 글자/숫자 키는 PC 타이핑을 막으므로 쓸 수 없습니다.' });
        continue;
      }

      const dup = seen.get(accel);
      if (dup) {
        results.push({ slotId: slot.id, accelerator: accel, ok: false, error: `${dup} 슬롯과 같은 키입니다.` });
        continue;
      }
      seen.set(accel, slot.id);

      try {
        const ok = globalShortcut.register(accel, () => {
          if (this.running.has(slot.id)) return;
          this.running.add(slot.id);
          this.onTrigger(slot.id, accel)
            .catch(() => undefined)
            .finally(() => this.running.delete(slot.id));
        });
        if (ok) {
          this.registered.push(accel);
          results.push({ slotId: slot.id, accelerator: accel, ok: true });
        } else {
          results.push({ slotId: slot.id, accelerator: accel, ok: false, error: '다른 프로그램이 이미 사용 중이거나 등록할 수 없는 키입니다.' });
        }
      } catch (err) {
        results.push({ slotId: slot.id, accelerator: accel, ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }
    return results;
  }

  unregisterAll(): void {
    for (const accel of this.registered) {
      try {
        globalShortcut.unregister(accel);
      } catch {
        // 무시
      }
    }
    this.registered = [];
  }
}
