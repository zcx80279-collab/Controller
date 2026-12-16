# 12키 + 2노브 매크로 키보드 편집기

시중 12키+2노브 매크로 키보드(유선/2.4G/블루투스)용 Windows 매크로 앱입니다.
RoundMacroController V2의 편집기·매크로 실행기를 재활용했고, 펌웨어/시리얼 통신은 제거했습니다.

## 동작 방식
1. 키보드 제조사 소프트웨어로 키 12개를 `F13`~`F24`로, 노브(좌회전/우회전/누름)를 서로 다른 키로 할당합니다. (키보드 내부에 저장됨)
2. 이 앱이 해당 키를 전역 단축키로 받아서 슬롯에 지정한 매크로(키 조합, 대기, 프로그램 실행, 웹 주소 열기)를 실행합니다.
3. 앱이 켜져 있어야 커스텀 매크로가 동작합니다.

## 실행
```powershell
npm install
npm run dev:electron
```
- 전역 단축키를 못 받는 창(관리자 권한으로 실행 중인 프로그램 등)에서는 앱도 관리자 권한으로 실행해야 할 수 있습니다.
- 프로그램 실행 단계는 "찾아보기"로 고른 경로만 실행됩니다.

## 구조
- `electron/main.ts` — 창, IPC, 매크로 실행 진입점
- `electron/services/HotkeyService.ts` — globalShortcut 등록/실행 가드
- `electron/services/WindowsMacroExecutor.ts` — 기존 실행기(키 입력/프로그램 실행)
- `electron/services/MkConfigStore.ts` — 설정 저장(`userData/mk-config.json`)
- `src/App.tsx` — 12키+2노브 화면과 매크로 편집기
- `src/shared/mk.ts` — 슬롯 정의, 키 이름 변환
