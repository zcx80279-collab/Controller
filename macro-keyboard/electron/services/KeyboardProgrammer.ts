import * as HID from 'node-hid';
import {
  buildBindMessages,
  keyBindings,
  KEYBOARD_PRODUCT_ID,
  KEYBOARD_VENDOR_ID,
  knobBindings,
} from '../../src/shared/keyboardProtocol';

/** 설정 전용 HID 인터페이스(MI_00)를 찾는다. USB 케이블 연결일 때만 보인다 */
export function findKeyboard(): HID.Device | null {
  return (
    HID.devices(KEYBOARD_VENDOR_ID, KEYBOARD_PRODUCT_ID).find((d) => d.interface === 0 && d.path) ?? null
  );
}

export function programKeyboard(includeKnobs: boolean): { ok: boolean; error?: string } {
  const info = findKeyboard();
  if (!info?.path) {
    return { ok: false, error: '키보드를 찾지 못했습니다. USB 케이블로 연결하고 스위치를 유선으로 두세요.' };
  }
  let device: HID.HID | null = null;
  try {
    device = new HID.HID(info.path);
    const bindings = includeKnobs ? [...keyBindings(), ...knobBindings()] : keyBindings();
    for (const message of buildBindMessages(bindings)) device.write(message);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    device?.close();
  }
}
