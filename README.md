# Controller

매크로 입력 장치용 앱 모음입니다. 두 앱은 서로 독립적이며 각자 폴더에서 설치·빌드합니다.

| 폴더 | 대상 장치 | 연결 방식 |
| --- | --- | --- |
| [`round-display/`](round-display/README.md) | ESP32-S3 원형 터치 디스플레이 | 자체 펌웨어 + USB 시리얼 |
| [`macro-keyboard/`](macro-keyboard/README.md) | 시중 12키 + 2노브 매크로 키보드 | 키보드가 보낸 F13~F24 등을 전역 단축키로 수신 |

## 빌드 워크플로
- `.github/workflows/round-display-build.yml` — `round-display/` 설치 파일 빌드 (수동 실행)
- `.github/workflows/macro-keyboard-build.yml` — `macro-keyboard/` 설치 파일 빌드 (수동 실행, `main`에서 해당 폴더 변경 시 자동)
