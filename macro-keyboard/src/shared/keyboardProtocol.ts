/**
 * CH57x 계열 매크로 키보드(VID 0x1189 / PID 0x8840)에 키를 써 넣는 메시지 생성.
 * 전송 형식 출처: https://github.com/kriomant/ch57x-keyboard-tool (MIT License,
 * Copyright (c) Mikhail Trishchenkov) src/keyboard/k884x.rs
 */
export const KEYBOARD_VENDOR_ID = 0x1189;
export const KEYBOARD_PRODUCT_ID = 0x8840;

const MESSAGE_SIZE = 64;
const LAYERS = 3;
// 블루투스 모드는 F13~F24(0x68~)를 전달하지 못해 일반 범위의 키를 조합키와 함께 쓴다
const HID_F1 = 0x3a;
const HID_DIGIT1 = 0x1e;
const CTRL_SHIFT_ALT = 0x01 | 0x02 | 0x04;

export interface KeyBinding {
  keyId: number;
  modifiers: number;
  hidCode: number;
}

/** 키 12개 → Ctrl+Alt+Shift+F1~F12 */
export function keyBindings(): KeyBinding[] {
  return Array.from({ length: 12 }, (_, i) => ({ keyId: i + 1, modifiers: CTRL_SHIFT_ALT, hidCode: HID_F1 + i }));
}

/**
 * 노브 2개 → Ctrl+Alt+Shift+1~6.
 * 순서는 앱 슬롯(좌회전, 우회전, 누름)이고, 키보드의 ID 순서는 좌회전/누름/우회전이다.
 */
export function knobBindings(): KeyBinding[] {
  const idOffsets = [0, 2, 1];
  return [0, 1].flatMap((knob) =>
    idOffsets.map((offset, i) => ({ keyId: 16 + 3 * knob + offset, modifiers: CTRL_SHIFT_ALT, hidCode: HID_DIGIT1 + knob * 3 + i })),
  );
}

function pad(bytes: number[]): number[] {
  return [...bytes, ...new Array(MESSAGE_SIZE - bytes.length).fill(0)];
}

/** 첫 바이트 0x03 은 HID report ID */
export function buildBindMessages(bindings: KeyBinding[]): number[][] {
  const messages: number[][] = [];
  for (let layer = 1; layer <= LAYERS; layer++) {
    for (const b of bindings) {
      messages.push(
        pad([0x03, 0xfe, b.keyId, layer, 0x01, 0, 0, 0, 0, 0, 0x01, b.modifiers, b.hidCode]),
        pad([0x03, 0xaa, 0xaa]),
        pad([0x03, 0xfd, 0xfe, 0xff]),
        pad([0x03, 0xaa, 0xaa]),
      );
    }
  }
  return messages;
}
