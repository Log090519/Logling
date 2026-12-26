# Logling

**최신 버전 바로 받기**: [Windows (exe)](https://github.com/Log090519/Logling/releases/latest/download/logling-win-x64.exe) · [Windows (msi)](https://github.com/Log090519/Logling/releases/latest/download/logling-win-x64.msi) · [macOS Apple Silicon](https://github.com/Log090519/Logling/releases/latest/download/logling-mac-arm64.dmg) · [macOS Intel](https://github.com/Log090519/Logling/releases/latest/download/logling-mac-x64.dmg) · [Ubuntu](https://github.com/Log090519/Logling/releases/latest/download/logling-linux-amd64.deb) · [변경 내용](https://github.com/Log090519/Logling/releases/latest)

Claude Code의 사용량과 작업 여부를 보여주는 비공식 바탕화면 위젯입니다. Claude가 일하는 동안 통나무가 문서를 머리에 얹고 달려가 점프해서 폴더에 넣습니다.

![작업 중](docs/working.gif)

## 설치

위 링크에서 운영체제에 맞는 파일을 받습니다. Node.js는 필요 없습니다.

| 운영체제 | 파일 | 처음 열 때 |
|---|---|---|
| Windows | `.exe` (바로 설치) 또는 `.msi` (한국어·영어 설치 마법사) | "Windows의 PC 보호" 창에서 **추가 정보 → 실행** |
| macOS | `.dmg` (Apple Silicon은 `arm64`, Intel은 `x64`) | 응용 프로그램 폴더로 옮긴 뒤 열고, 막히면 **시스템 설정 → 개인정보 보호 및 보안 → 확인 없이 열기** |
| Debian·Ubuntu | `.deb` | `sudo apt install ./파일이름.deb` |

경고는 유료 코드 서명을 하지 않아서 나옵니다.

처음 실행하면 하드웨어 가속을 쓸지와 Claude Code에 연결할지 묻습니다(`.msi`는 설치 마지막 화면에서). 위젯이 깨지거나 안 보이면 하드웨어 가속을 끄세요.

**연결**을 누르면 `~/.claude/settings.json`에 훅과 상태줄, 데스크톱 앱용 mod를 추가합니다. 기존 설정은 `settings.json.widget-backup`에 백업하고, 쓰던 상태줄은 그대로 이어서 표시합니다. 새로 여는 Claude Code 세션부터 적용됩니다.

### 제거

위젯을 우클릭해 **Claude Code 연결 해제**를 누른 뒤 앱을 지웁니다.

### 소스에서 실행

[Node.js](https://nodejs.org) 22 이상이 필요합니다.

```sh
npm install
npm start          # 실행
npm test           # 테스트
npm run dist       # 설치 파일 만들기 (dist/)
```

## 사용법

- **바**: 앞의 칸은 5시간 한도, 뒤에 깔린 파란 띠는 주간 한도
- **클릭**: 초기화 시간을 5시간 / 주간으로 전환
- **위쪽 줄 드래그**: 이동 (위치 저장)
- **왼쪽 위 ⓘ**: 설정 창. 표시할 초기화 시간, 크기, 캐릭터, 언어, 항상 위에 표시, 다른 프로그램 우선 상호작용, 자동 실행(Windows·macOS), 하드웨어 가속, Claude Code 연결을 바꾸고 버전 확인과 업데이트를 합니다. 업데이트는 Windows에서 바로 받아 설치하고(`.msi`는 마지막 화면만 확인하면 됩니다), macOS·Ubuntu에서는 다운로드 페이지를 엽니다.
- **오른쪽 위 _ / X**: 최소화(작업 표시줄에서 다시 열기) / 종료
- **우클릭**: 크기, 캐릭터, 언어, 항상 위에 표시, 다른 프로그램 우선 상호작용, 하드웨어 가속, 자동 실행(Windows·macOS), Claude Code 연결/해제, 설정, 종료

**다른 프로그램 우선 상호작용**을 켜면 위젯을 클릭해도 뒤에 있는 프로그램이 클릭을 받습니다. 위쪽 줄은 그대로 위젯이 받으므로, 창을 옮기거나 ⓘ·우클릭 메뉴로 다시 끌 수 있습니다.

![상태별 모습](docs/states.png)

이름은 최상위 폴더(리포지토리) 이름이고, 폴더를 고르지 않은 데스크톱 앱 세션은 "Claude Code"로 표시합니다. 진행 중인 세션이 여러 개면 가장 먼저 시작한 세션의 이름 뒤에 "외 n 세션"을 붙이고(끝난 세션은 세지 않습니다), 답변을 기다리는 세션이 있으면 그 이름을 먼저 보여줍니다.
Claude가 권한을 묻거나, 자동 모드에서 막힌 명령을 허용할지 묻거나, 답변을 질문이나 선택 버튼으로 끝내면 "확인 필요"로 표시합니다.
상태는 확인 필요 → 작업 중 → 백그라운드 작업 중 → 완료 → 클라우드 작업 중 → 한도 초과·오류 순으로 우선 표시합니다. 답변이 끝났어도 뒤에서 도는 작업이 있으면 통나무가 폴더 안에서 눈만 내밀고 기다립니다.
클라우드 세션만 작업 중이면 폴더를 밀어내고 끌어온 구름에 문서를 넣습니다. 문서 3개를 다 나르면 크레인이 새로 줍니다. 이 컴퓨터에서도 함께 작업 중이면 구름을 폴더 옆에 두고, 문서를 두 장씩 이고 가서 하나씩 나눠 넣습니다. 클라우드 세션의 이름은 세션 제목입니다.

### 캐릭터 추가

[`skins/log.svg`](skins/log.svg)와 같은 구조로 SVG를 만들어 `~/.claude-usage-widget/skins/`에 넣으면 설정 창과 우클릭 메뉴의 **캐릭터**에 나타납니다.

## 동작 방식

- **사용량**: 터미널에서는 상태줄(statusline)에 전달되는 `rate_limits`, 데스크톱 앱에서는 [mod](mod/logling-usage/hooks/register.js)가 읽은 같은 값. mod는 앱에 3분마다 최신 사용량도 묻습니다.
- **작업 여부**: Claude Code 훅. 클라우드 세션은 mod가 1분마다 앱의 세션 목록을 확인합니다.

상태는 `~/.claude-usage-widget`에만 저장됩니다. 로그인 토큰을 읽지 않고 상태를 외부로 보내지 않으며, 프롬프트 내용도 저장하지 않습니다(작업 중인 클라우드 세션은 제목을 저장합니다). 사용량과 클라우드 세션 목록은 Claude Code가 자기 로그인으로 조회합니다. Logling이 직접 인터넷을 쓰는 것은 설정 창을 열었을 때 GitHub에서 최신 버전을 확인하고 받을 때뿐입니다.

## 알아둘 점

- 사용량은 Pro·Max 등 구독 계정에서만, 이 컴퓨터의 Claude Code(터미널 또는 데스크톱 앱의 Code 탭)가 첫 응답을 받은 뒤 갱신됩니다. 웹, 채팅, 클라우드에서 쓴 양은 데스크톱 앱에 세션이 열려 있으면 3분 안에, 아니면 다음에 Claude Code가 응답을 받을 때 반영됩니다.
- 클라우드 세션은 이 컴퓨터에 Claude Code 세션이 열려 있을 때만 감지하고, 최대 1분쯤 늦습니다. 작업 중인지만 알 수 있어 확인 필요나 오류는 표시하지 못합니다. claude.ai 채팅은 감지하지 못합니다.
- 권한을 승인해도 그 도구가 끝날 때까지는 "확인 필요"로 보입니다. 승인 시점을 알려주는 훅이 없기 때문입니다.
- 오류는 다시 요청하거나 다른 세션이 정상적으로 끝날 때까지, 한도 초과는 한도가 초기화될 때까지 표시합니다.
- 30분 동안 훅이 없는 세션은 종료된 것으로 봅니다. 백그라운드 작업도 30분이 넘으면 더 표시하지 않습니다.
- 개발 서버처럼 계속 켜 두는 작업도 백그라운드 작업으로 보입니다.

## 라이선스

코드와 직접 그린 그림은 [MIT](LICENSE)입니다. 선택 캐릭터 Clawd는 Anthropic의 캐릭터로 MIT 대상이 아니며, 권리자가 요청하면 제거합니다. 글꼴과 이름은 [LICENSE-ASSETS.md](LICENSE-ASSETS.md)를 보세요.

비공식·비상업 팬 프로젝트이며, Anthropic과 관련이 없습니다.
