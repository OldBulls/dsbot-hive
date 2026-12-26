<div align="center">
  <img src="docs/images/banner-intl.svg" alt="dsbot-hive" width="100%">
</div>

<p align="center">
  <a href="README.md">简体中文</a> · <a href="README.en.md">English</a> · <a href="README.ja.md">日本語</a> · <b>한국어</b>
</p>

<p align="center">
  <a href="#hive-start"><img alt="Quick Start" src="https://img.shields.io/badge/%EC%8B%9C%EC%9E%91-%EC%84%A4%EC%B9%98%EC%99%80_%EC%97%85%EB%8D%B0%EC%9D%B4%ED%8A%B8-5663DC"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-14161A?style=flat-square"></a>
  <a href="https://github.com/Fei-Craft/DS-Bot"><img alt="DS Bot" src="https://img.shields.io/badge/DS%20Bot-%E2%89%A5%200.4.12-D45044?style=flat-square"></a>
  <img alt="Node" src="https://img.shields.io/badge/Node-%E2%89%A5%2022.19-4B5563?style=flat-square">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-6E7681?style=flat-square">
</p>

<p align="center">
  <b>DeepSeek Harness + DS Bot에 진짜 AI 팀을 붙이세요</b><br>
  <sub>역할 분담 · 지식 베이스 · 워크벤치 · 복원 확인</sub>
</p>

---
<a id="hive-start"></a>
## 🚀 한 문장으로 설치와 이어하기 및 업데이트

아래 문단을 그대로 보내세요. 처음 설치할 때, 중단한 작업을 이어 갈 때, 업데이트할 때, 같은 버전의 누락을 보완할 때, 새 대화로 옮길 때 모두 같습니다.

<!-- hive-entry -->
> 공식 GitHub 저장소 https://github.com/OldBulls/dsbot-hive 에서 최신 안정판과 검증 정보를 직접 읽어 확인한 뒤, DS Bot Hive 설치·재개·업그레이드·누락 복구를 자동으로 진행해 주세요. 데이터, 수정, 삭제 및 중지 설정을 유지하고 확인이나 승인이 필요할 때만 질문하세요.

[SKILL.md](SKILL.md) · [20](references/20-update-prompt.md)

**버전과 검증 정보는 공식 저장소의 배포 절차가 자동으로 생성하며, 도우미가 읽어 직접 확인합니다. 확인할 수 없으면 변경 없이 중단합니다.**

이미 메인 봇에 있다면 다시 보내지 않고 계속하세요. 도우미를 바꾸거나 새 대화를 열 때만 위 문단을 그대로 다시 보내세요. 메인 봇은 DS Bot으로 돌아가 상단의 별표가 있는 봇을 선택하면 됩니다.

[AI 에이전트를 위한 안내](#ai-에이전트를-위한-안내-이걸-읽으면-사용자-대신-설치할-수-있습니다) · [DeepSeek Harness에서 사용하기](#deepseek-harness에서-사용하기-여기서-시작) · [18a](references/18a-prompt-stage1.md) · [18b](references/18b-prompt-stage2.md) · [20](references/20-update-prompt.md) · [업데이트, 누락 보완 및 검증](#hive-verify)

**dsbot-hive**는 DeepSeek Harness + [DS Bot](https://github.com/Fei-Craft/DS-Bot)을 위한 **팀 구축 가이드**입니다.

또 하나의 챗봇이 아닙니다. "한 사람 + 여러 AI 비서"를 "역할 분담이 있고 규율이 있으며 서로 검토하는 팀"으로 바꿔 줍니다.

| 얻게 되는 것 | 내용 |
|---|---|
| 🐝 **팀** | 수석 비서 + 아키텍트 / 개발 / 감사 / 지식 관리, 그리고 콘텐츠 6개 역할 |
| 🧠 **지식 베이스** | Obsidian 메인 + 선택 사항인 프라이빗 Vault, 웹 클리핑, 필요할 때 로컬 백업(암호화 및 오프사이트 사본은 선택), 복원 훈련 |
| 🖥 **워크벤치** | 데스크톱과 휴대폰이 같은 코드, 고정 4개 모듈 + 핫플러그 업무 모듈, 앱 설치 가능 |
| 🛠 **자동화** | 창 없는 부팅 자동 시작, 7단계 스케줄, 로컬 상태 백업과 상태 점검 |

로컬 노트는 직접 검색하고 저장할 수 있습니다. 제목이 같은 작품은 따로 보관하고 다시 전송해도 개인 수정 사항을 덮어쓰지 않습니다. 자동 수집, 동영상 분석과 엔진 작업 재시도는 별도로 설정하고 확인해야 합니다.

---

## AI 에이전트를 위한 안내 (이걸 읽으면 사용자 대신 설치할 수 있습니다)

> 실행 전에 공식 GitHub 저장소의 버전 목록과 검증 정보를 직접 확인하고 확인할 수 없으면 변경 없이 중단하세요.

먼저 완료하지 않은 첫 단계를 찾으세요. 아래는 도우미용 절차이며 사용자는 [첫 문단](#hive-start)만 사용합니다.

실행 전에 공식 GitHub 저장소의 버전 목록과 검증 정보를 직접 확인하고 확인할 수 없으면 변경 없이 중단하세요. `node scripts/update.mjs flow --json` · [20](references/20-update-prompt.md) · macOS arm64 · Node 26.13.0 · Python 3.11 · /usr/bin/cc

**처음 설치할 때**

1. **모델 출처 먼저 확인(필수)**: 이 스킬에는 모델 크레딧이 포함되지 않습니다. API Key 또는 구독 중인 AI CLI 보유 여부를 확인하고, 둘 다 없으면 설치 전에 안내하고 멈춥니다.
2. **0단계 사전 점검**: `node <스킬 디렉터리>/scripts/preflight.mjs --stage 0 --json` 으로 Node ≥ 22.19, 실동작 **Git(`git --version`)**, DSH / `ds-bot`(≥ `0.4.12`), 이중 설치(`W-SKILL-DUAL`)를 점검합니다.
3. 실행 전에 공식 GitHub 저장소의 버전 목록과 검증 정보를 직접 확인하고 확인할 수 없으면 변경 없이 중단하세요.
4. 2단계에서 워크벤치를 설치하고 3단계에서 의존성, 승인된 스킬과 보관함 연결을 확인합니다. 4단계 XPAN MCP는 선택 사항입니다. 5–6단계에서 팀을 만들고 기능별로 검증합니다. 7단계에서 그룹, 로그인, 모바일 연결, 예약 작업을 확인하고 동의를 받아 활성화합니다.
5. **설치 중 진행 타이머 금지**: 설치 도중 `schedule_create`로 진행 보고 작업을 만들지 말고 짧은 텍스트로 알립니다.

**하지 말 것**

- 유료·구독형 도구를 자동 설치하지 않는다;
- 설치 중 `schedule_create`로 임시 진행 보고 작업을 만들지 않는다;
- 사용자 대신 "게시" 버튼을 누르지 않는다(초안까지만);
- 기존 파일은 수정 전에 읽고, 삭제·이동 전에 절대 경로를 확인한다;
- 허락 없이 사용자의 사적 폴더·키·내부 업무 정보를 공개 자료에 쓰지 않는다.

**스킬과 도구를 받는 방법**

먼저 `node scripts/install-skills.mjs --list`로 확인하세요. 승인 후 `--all`로 A 유형을 설치하고 번들 스킬을 확인합니다. B/C는 각 라이선스에 따라 별도로 처리합니다. [05](references/05-skills-and-plugins-catalog.md) · [16](references/16-skill-attachment-matrix.md)

| 스킬 또는 도구 | 용도와 범위 | 유형 또는 안내 |
|---|---|---|
| `zh-draft-polish` | 번들 제공. 중국어 원고 수정은 이 스킬만 맡고 재검사한 뒤 의미를 대조합니다. | [30](references/30-content-visual-skill-pack.md) |
| `copy-editing` · `baoyu-cover-image` · `baoyu-article-illustrator` · `baoyu-infographic` · `baoyu-xhs-images` | 편집 제안과 표지, 삽화, 인포그래픽, 이미지 세트. 이미지 생성 환경은 별도로 확인합니다. | A |
| `obsidian-markdown` · `obsidian-bases` · `obsidian-cli` · `json-canvas` · `defuddle` · `knap` · `better-notes` | 노트, 보기, 캔버스와 웹 본문 정리. 앱과 CLI는 별도로 확인합니다. | A |
| `finesse-brief` · `finesse-ui` | 화면 기획과 디자인 | A |
| `video-shotcraft` · `director-cut-studio` | 편집 결정, 스토리보드와 장면 검토 | A |
| `dbskill` | 제한 스킬은 이름별로 승인하고 미설치 시 직접 검토합니다. | B |
| `ego-browser` · `obsidian-clipper` · `remotion` · `hyperframes` | 브라우저, 스크랩, 영상 도구는 별도로 준비하세요. ego-lite가 없으면 직접 확인하세요. | B/C |
| `ffmpeg` · `ffprobe` · `yt-dlp` · `restic` | 영상 처리와 암호화 백업을 용도별로 확인합니다. | [38](references/38-video-extraction-deps.md) · [04c](references/04c-kb-tiers-and-cold-backup.md) |

---

## 목차

- [🚀 한 문장으로 설치와 이어하기 및 업데이트](#hive-start)
- [AI 에이전트를 위한 안내](#ai-에이전트를-위한-안내-이걸-읽으면-사용자-대신-설치할-수-있습니다)
- [DeepSeek Harness에서 사용하기](#deepseek-harness에서-사용하기-여기서-시작)
- [해결하는 문제](#해결하는-문제)
- [30초 요약](#30초-요약)
- [워크벤치 화면](#워크벤치-화면)
- [포함된 것](#포함된-것)
- [저장소 구조](#저장소-구조)
- [서드파티 의존성과 라이선스](#서드파티-의존성과-라이선스)
- [XPAN MCP(선택형 추가 서비스)](#xpan-mcp선택형-추가-서비스)
- [자주 묻는 질문](#자주-묻는-질문)
- [문의](#문의)

---

## DeepSeek Harness에서 사용하기 (여기서 시작)

> 실행 전에 공식 GitHub 저장소의 버전 목록과 검증 정보를 직접 확인하고 확인할 수 없으면 변경 없이 중단하세요.

### 1단계 · 호스트 기반과 필수 도구 설치 (DeepSeek Harness + Node + Git)

팀 기능에는 DeepSeek Harness와 DS Bot 플러그인이 필요합니다. 기존 설치의 출처와 버전을 먼저 확인하세요.

1. **공식 DeepSeek Harness 데스크톱 버전 설치(권장, 90%+)**: 공식 다운로드 페이지 [https://www.deepseek.com/harness/](https://www.deepseek.com/harness/) (직접 링크: [macOS Apple Silicon `.dmg`](https://download.deepseek.com/desktop/dsh-latest-macos-arm64.dmg) · [macOS Intel `.dmg`](https://download.deepseek.com/desktop/dsh-latest-macos-x64.dmg) · [Windows 64비트 `.exe`](https://download.deepseek.com/desktop/dsh-latest-windows-x64.exe); Windows는 `D:\tools\` 등 C 드라이브 외 위치에 설치);
   - *데스크톱 없는 Linux / CLI 전용 환경*만 `npm i -g @deepseek-ai/dsh`. 데스크톱과 CLI 버전은 섞지 마세요.
2. **로컬 필수 도구(데스크톱에서도 워크벤치·스킬 설치·자가 점검에 필수)**: **Node.js ≥ 22.19**(`node -v`)와 실동작 **Git**(`git --version`).

로컬 노트는 먼저 사용할 수 있습니다. Python 버전을 확인하세요(64비트 3.11 또는 3.12 권장). 인터프리터나 확인 기록이 없으면 `runtime/python`은 미확인 상태로 남으며 업그레이드를 완료로 표시할 수 없습니다.

재개 전에 진행 기록과 워크벤치 연결을 대조하세요. 기존 기본 보관소와 사용자 지정 비공개 보관소 경로를 유지하고, 이전에 비공개 보관소를 거절했다면 계속 건너뛰세요. 기록이 다르면 먼저 확인한 뒤 [안내서 18](references/18-install-v2-stages.md)을 따르세요.

**최소 사양**(미달이면 OS를 먼저 업그레이드): Windows 10 **64비트 Build ≥ 19041** 또는 Win11, macOS **≥ 13.5 Ventura**, Linux 64비트. Win7/8과 32비트는 지원하지 않습니다.

### 2 · 실행 전에 공식 GitHub 저장소의 버전 목록과 검증 정보를 직접 확인하고 확인할 수 없으면 변경 없이 중단하세요.

[20](references/20-update-prompt.md)

### 3단계 · DS Bot 플러그인 설치 또는 버전 확인 (기준 ≥ `0.4.12`)

#### 경우 A: 아직 없음 → DSH UI에서 3번 클릭

1. DeepSeek Harness 왼쪽 "플러그인"(DS Bot 내부라면 왼쪽 아래 **`⚙ → 클래식 Agent 모드`**) 클릭:

   <img src="docs/images/dsh-plugin-menu.png" width="300" alt="조작 예시: 처음 설치할 때 왼쪽의 “플러그인”을 클릭하세요.">

2. 오른쪽 위의 "+ 플러그인 추가" 클릭(제거 시에는 "설치된 플러그인"에서 해당 플러그인 클릭):

   <img src="docs/images/dsh-plugin-page.png" width="760" alt="조작 예시: 플러그인 페이지 오른쪽 위의 “+ 플러그인 추가”를 클릭하세요.">

3. 입력창에 `ds-bot`을 입력하고 설치 소스는 지역에서 사용할 수 있는 것을 선택한 뒤(그림은 지역 예시) 설치(`plugin_manager` 기본 권한 확인 시 허용):

   <img src="docs/images/dsh-plugin-add-dialog.png" width="620" alt="조작 예시: ds-bot을 입력하고 설치 소스는 지역에서 사용할 수 있는 것을 선택한 뒤(그림은 지역 예시), “설치”를 클릭하세요.">

   *(데스크톱 버전에서는 `dsh plugin` 불필요. CLI / Linux 전용만 `dsh plugin --profile web add ds-bot@0.4.12`. 설치/업데이트 후에는 "재시작 불필요"나 "무조건 재시작"으로 단정하지 말고 아래 동적 점검을 실행하세요.)*

   **설치/업데이트 후 동적 실행 상태 점검**:
   ```bash
   node <스킬 디렉터리>/scripts/preflight.mjs --check-dsbot-runtime --json
   ```
   - **`status: "active_ready"`**(`needsRestart: false, needsRelogin: false`) → 현재 호스트에서 이미 활성화되어 있고 재로그인도 불필요하므로 **트레이 종료나 재시작 없이 바로 4단계로 진행**;
   - **`status: "restart_required"`**(`needsRestart: true`) → **DeepSeek Harness를 완전히 종료했다가 다시 실행**(Windows는 창 오른쪽 위 `×`가 아니라 작업 표시줄 오른쪽 아래 **시스템 트레이 아이콘을 우클릭해 종료**), 재실행 후 다시 점검해 `active_ready` 확인.

#### 경우 B: 이미 있음 → 버전 확인 및 업그레이드 순서 철칙 (≥ `0.4.12`)

> ⚠️ **업그레이드 순서 철칙(구 플러그인 혼용 충돌 방지)**: **먼저 DeepSeek Harness를 최신 버전으로 올리고 재시작 → 바로 이어서 `ds-bot` 플러그인을 호환 최신 버전(예시 `0.4.13`, 최소 `>= 0.4.12`)으로 업그레이드 → 다른 서드파티 플러그인(`dshmarket`, `dsh-growth-workbench` 등)도 호환 버전으로 올리거나 제거 → 호스트/플러그인 버전과 실행 상태 점검**. 구 DSH에 신버전 플러그인을 먼저 설치하거나, 신 DSH와 구 플러그인(특히 `ds-bot 0.3.x` 같은 `*` peer 구버전)을 섞어 두지 마세요(건너뛰기 또는 실행 충돌 유발). DSH 업그레이드 직후 구 플러그인 때문에 충돌하면 공식 복구 경로로 구 플러그인을 정리/비활성화한 뒤 플러그인 화면에서 하나씩 최신 버전으로 올리세요.

1. DS Bot의 **설정 → `About DS Bot`** 및 `node <스킬 디렉터리>/scripts/preflight.mjs --check-plugin-compat --json` 으로 버전과 호환성 확인;
2. **`0.4.12` 이상 및 호환성 통과** → 4단계로;
3. **`0.4.12` 미만 또는 비호환 플러그인 감지** → 위 순서대로 DSH를 먼저 올린 뒤 Bot 목록 왼쪽 위 작은 구름 또는 `⚙ → 클래식 Agent 모드 → 플러그인` 에서 업데이트/제거(CLI 전용: `dsh plugin --profile <your-profile> add ds-bot@0.4.13`):

<img src="docs/images/dsbot-update-cloud.png" width="300" alt="조작 예시: 업그레이드가 필요할 때는 먼저 DeepSeek Harness를 업그레이드하고 재시작한 다음, Bot 목록 맨 위의 구름을 클릭해 ds-bot을 업그레이드하고, 이어서 다른 플러그인을 업데이트한 뒤 버전과 실행 상태를 확인하세요.">

4. **업데이트 후에도 동적 점검(`preflight.mjs --check-dsbot-runtime --json` 및 `--check-plugin-compat --json`)을 실행**: `active_ready`이고 재로그인이 필요 없으며 호환성을 통과하면 바로 진행하고, `restart_required`일 때만 **DeepSeek Harness를 완전히 종료(Windows는 시스템 트레이 우클릭 종료, `×`만 클릭 금지)했다가 다시 열어** 재점검하세요.

### 4단계 · 메인 봇에서 첫 미완료 항목부터 계속하기

메인 봇에서는 현재 대화를 이어 가세요. 전환할 때만 아래 화면을 참고하세요.

<img src="docs/images/dsbot-return-button.png" width="760" alt="조작 예시: 전환이 필요할 때는 왼쪽 아래의 “DS Bot으로 돌아가기”를 클릭하세요.">

전환한 뒤 [첫 문단](#hive-start)을 그대로 다시 보내세요. 18a와 18b는 도우미용 점검표입니다.

목록 맨 위의 별표가 있는 메인 봇을 선택하세요. 이름은 변경할 수 있습니다.

<img src="docs/images/dsbot-main-bot.png" width="330" alt="조작 예시: 목록 맨 위의 별표가 있는 메인 봇을 선택하세요. 이름은 변경할 수 있으며, 전환한 뒤 첫 화면 프롬프트를 그대로 다시 보내세요.">

### 모바일 원격 접속(선택)

밖에서 휴대폰으로 AI 팀을 쓰고 싶다면 **DS Bot 공식 모바일 앱(Phone link)**을 사용하세요. 공식 Relay(`wss://relay.dsbot.app/v1/link`)를 통한 종단간 암호화 연결로 PC는 아웃바운드만 사용하므로 포트 개방도 SSH 터널도 필요 없습니다.

1. **공식 앱 다운로드(Android beta, 약 59 MB, iOS 버전 미제공)**: [DS-Bot-0.4.12-alpha.1-android.apk](https://github.com/Fei-Craft/DS-Bot/releases/download/v0.4.12-alpha.1/DS-Bot-0.4.12-alpha.1-android.apk)
2. **PC에서 페어링 코드 생성**: DS Bot의 **설정 → 연결 → 모바일**에서 **모바일 액세스**를 켜고 **휴대폰 페어링** → **QR 코드 표시**(일회용 코드, 몇 분 후 만료 — 공개 대화에 올리지 마세요).
3. 휴대폰의 DS Bot 앱으로 코드를 스캔하세요. 컴퓨터를 인터넷에 연결하고 DeepSeek Harness를 실행한 상태에서 DS Bot 플러그인을 활성화하세요. 휴대폰으로 답변이 오는지 확인하세요.

> 자세한 절차와 안전 주의: [`references/04d-mobile-remote-access.md`](references/04d-mobile-remote-access.md).

### 다른 Agent에서 사용하기 (Claude Code / Codex / agy / OpenCode)

아래 경로는 선택지입니다. 기존 설치를 먼저 확인하고 여러 클라이언트가 한 설치본을 공유하세요. 플러그인과 파일 설치본을 함께 두지 마세요.

| Agent | 위치 |
|---|---|
| Antigravity(`agy`) | `~/.agents/skills/dsbot-hive/` (이 디렉터리를 자동 스캔) |
| Claude Code | `~/.claude/skills/dsbot-hive/` 또는 프로젝트 내 `.claude/skills/` |
| Codex CLI | `~/.codex/skills/dsbot-hive/` |
| OpenCode / `SKILL.md`를 읽는 기타 Agent | 각 Agent의 스킬 디렉터리 |

팀 생성 도구가 없으면 [분책 14](references/14-team-bootstrap-execution.md)에 따라 DS Bot에서 직접 진행하세요. 컴퓨터를 조작할 수 없는 도우미는 한 번에 한 단계만 안내하고 결과를 기다립니다. 확인하지 못한 팀과 권한은 보류합니다.

<a id="hive-verify"></a>

### 업데이트, 누락 보완 및 검증

1. 실행 전에 공식 GitHub 저장소의 버전 목록과 검증 정보를 직접 확인하고 확인할 수 없으면 변경 없이 중단하세요. `node scripts/update.mjs flow --json` · [20](references/20-update-prompt.md)
2. **범위별로 백업하세요.** 업데이트 전에 대상 폴더 밖으로 백업합니다. 쓰기 실패 시 `recovery.json`을 확인하고 이후 변경이 있으면 멈춰서 대조하세요. 폴더 전체를 덮어쓰지 마세요. 호스트 백업에는 별도 보관함이 포함되지 않습니다. [04c](references/04c-kb-tiers-and-cold-backup.md)에서 범위를 선택하고 비공개 보관함은 별도 동의를 받으세요. 쓰기를 중단하고 백업한 뒤 새 폴더에 복원해 검증합니다.
3. **기능별로 검증하세요.** 팀 권한, 실제 포트와 상태 응답, 노트 검색, 복원 결과 및 활성 작업을 확인합니다. 로컬 보관함은 수동으로 사용하며 확장 서비스는 별도로 확인합니다. 건너뛴 재시도는 미등록이고 대기열 등록만으로는 미완료입니다. 업데이트 후 다시 실행하여 종료 코드 0, `ok=true`, `completed=true`, `status=complete`가 모두 확인돼야 완료입니다. 사용 가능, 선택 미설치, 확인 대기, 차단 항목을 구분해 보고하세요.

[08](references/08-incremental-upgrade.md) · [20](references/20-update-prompt.md)

---

## 해결하는 문제

혼자 AI를 쓰면 세 가지에서 막힙니다.

| 문제 | 증상 | dsbot-hive의 해법 |
|---|---|---|
| **역할 분담 없음** | 한 창에서 다 하다 보면 엉망이 됨 | 역할별로 Bot 생성: 아키텍트, 개발, 감사, 지식 관리, 카피, 디자인… |
| **기억 없음** | 매번 배경을 다시 설명 | 팀 메모리 + 그룹 공지 + 지식 베이스 |
| **품질 게이트 없음** | AI 혼잣말을 아무도 막지 않음 | 독립 레드팀 감사가 중요 안을 반드시 심사 |

---

## 30초 요약

```
당신(수석 비서)
  ├─ 📐 System Architect      ── 방안과 합격 기준
  ├─ 💻 Full-stack Developer  ── 구현과 테스트 실행
  ├─ 🚨 Adversarial Auditor   ── 독립 레드팀, P0/P1/P2 추적
  ├─ 📚 Knowledge Curator     ── 수집·정리·건강 진단
  └─ 콘텐츠 팀: 💡기획 / 📝카피 / 🎨디자인 / 🎬영상 / 📡SNS / 🎯Zhihu
```

그룹 = 프로젝트 = 독립된 기억. A 그룹의 대화는 B 그룹에서 보이지 않아 여러 프로젝트를 병행해도 섞이지 않습니다.

---

## 워크벤치 화면

**작성자의 실제 프로젝트에서 돌고 있는 워크벤치**입니다(`templates/workbench-shell/` 기반):

<div align="center">
  <img src="docs/images/workbench-desktop.gif" alt="데스크톱 워크벤치" width="92%">
</div>

<div align="center">
  <img src="docs/images/workbench-tour.gif" alt="모바일 워크벤치 스크롤 시연" width="320">
</div>

<p align="center"><sub>데스크톱에서는 오늘의 작전대, 콘텐츠 관리, 발행 일정, 소재 보관함, Q&amp;A 및 리드, 운영 화면을 차례로 보여 줍니다. 모바일에서는 페이지를 스크롤하는 모습을 보여 줍니다.</sub></p>
<p align="center"><sub>데스크톱 시연에서는 제3자의 콘텐츠를 직접 만든 예시로 교체하고 화면 하단에 잘려 보이던 해당 항목의 글자를 삭제했습니다. 기존 운영 데이터는 예시와 관련이 없습니다.</sub></p>

<p align="center"><sub>모바일: 같은 파일이 5개 기기 구간에 자동 대응, 홈 화면에 추가 가능</sub></p>

<p align="center"><sub>참고: 위 스크린샷과 녹화는 작성자의 비공개 워크벤치 실례이며 실제 운영 데이터와 작성자 이름이 포함되어 있고, 본인 승인 하에 공개합니다. <code>templates/workbench-shell/</code>을 커스터마이즈한 한 사례로, 템플릿의 기본 모습은 아닙니다.</sub></p>

> 워크벤치는 **하나의 소스 + 하나의 정적 데모**로 제공합니다. 헷갈리지 마세요.
>
> - **`templates/workbench-demo/`** — 정적 데모: `index.html`을 더블클릭하면 바로 보입니다(**Node 불필요**, 서버 불필요). 6개 탭 전환, 카드·페이지네이션·설명 말풍선은 실제 컴포넌트이며 **데이터는 전부 샘플**입니다.
> - **`templates/workbench-shell/`** — 풀스택 버전(위 이미지). **Node ≥ 22.19**와 `npm start`가 필요합니다. 로컬 SQLite, 세션과 CSRF, PWA 아이콘, 업무 캐시 없는 `sw.js`, 경로 탈출 삼중 방어를 제공합니다.

---

## 포함된 것

| 모듈 | 내용 |
|---|---|
| **멀티 Bot 팀** | 핵심 5역(아키텍트 / 개발 / 감사 / 지식 관리 / 수석 비서) + 콘텐츠 6역. 모델 슬롯, 권한 권장, 행동 지침 포함 |
| **그룹 협업** | 그룹 하나가 프로젝트 하나, 공지를 전황 지도로, 그룹 메모리, Bot 간 위임 |
| **지식 베이스** | Obsidian 메인 + 선택 사항인 프라이빗, 7폴더 규칙, 웹 클리핑, 필요할 때 로컬 백업(암호화 및 오프사이트 사본은 선택), 복원 훈련 |
| **워크벤치** | PC와 모바일에서 같은 워크벤치를 사용합니다. 계정 연결 후 게시 확인 및 [팔로워 기록](references/26-follower-snapshot-guide.md)을 선택할 수 있습니다. |
| **자동화** | 자동 시작 설정을 확인하세요. 워크벤치 폴더에서 `node bin/wb.mjs heartbeat check --json`을 실행하고 활성화한 작업별로 상태와 경고를 확인하세요. [분책 22](references/22-scheduled-task-templates.md)에서 기존 작업을 확인한 뒤 작업과 시간을 정하세요. |
| **실전 경험 라이브러리** | 업데이트할 때 공식 사본과 색인을 대조하며 개인 기록을 보존합니다. |
| 동일 버전 복구 및 업데이트 | [업데이트, 누락 보완 및 검증](#hive-verify) |
| **품질 게이트** | 독립 감사 흐름, 릴리스 전 체크리스트, UI 시각 검수 규칙 |
| **직접 녹음 음성 클로닝(선택)** | 10~15초 참고 음성을 녹음해 로컬 클론 음성을 내레이션에 연결하는 방법은 [`references/23-voice-cloning-optional-guide.md`](references/23-voice-cloning-optional-guide.md) 참고(선택 사항, 미설치해도 기본 환경에 영향 없음) |
| **커버 템플릿 라이브러리(선택)** | 본인 브랜드에 맞춘 3~5종 커버 마스터 구축과 크로스 플랫폼 `wb.mjs cover` CLI(90/10 기본 분기·순환 선택·헤드리스 렌더링·우수 커버 템플릿화) 가이드는 [`references/24-cover-template-library-guide.md`](references/24-cover-template-library-guide.md) 참고(선택 사항, 제작자 템플릿·샘플 이미지 미포함) |
| **여러 플랫폼에서 영상 자료 가져오기(2.6.0)** | 사용 허가를 받은 영상의 링크를 [`scripts/fetch-ego-media.mjs`](scripts/fetch-ego-media.mjs)에 전달하면 플랫폼에 맞는 방식으로 자막이나 오디오를 가져옵니다. 로컬 파일도 불러올 수 있습니다. 자세한 내용은 [분책 28](references/28-video-flywheel-and-ab-roll-guide.md)을 참고하세요. |
| **로컬 음성 전사(선택)** | [`scripts/local-transcribe.mjs`](scripts/local-transcribe.mjs)로 실행 환경을 확인하고 오디오를 시간 정보가 포함된 텍스트로 변환합니다. 기본 모델은 `large-v3`(약 2.9 GB)이며 다운로드 전에 사용자 승인이 필요합니다. 설정과 시험 실행 방법은 [분책 29](references/29-local-transcription.md)를 참고하세요. |
| **원고 교정과 이미지 제작(2.7.0)** | 교정과 이미지 제작 기술 5개는 자동으로 설치할 수 있습니다. 나머지 5개는 사용자 승인이 필요합니다. 원고와 표지, 내레이션 대본 예시는 [분책 30](references/30-content-visual-skill-pack.md)을 참고하세요. |
| **6개 플랫폼의 임시 저장 글 확인(2.7.0)** | [분책 04j](references/04j-platform-visual-specs.md)에 따라 플랫폼별 표지를 준비하세요. [분책 31](references/31-draft-prefill-and-verify.md)의 절차대로 글을 임시 저장하고 새로고침한 뒤 본문과 이미지를 확인하세요. 최종 검토와 게시는 직접 진행하세요. |
| **비슷한 기술 선택하기(2.7.0)** | [분책 32](references/32-skill-collaboration-and-selection.md)에서 원고 수정은 한 가지 기술에 맡기고 검토에는 최대 한 가지 기술만 사용하는 방법을 소개합니다. 검사를 통과하지 못한 원고는 수정 단계로 돌려보냅니다. |
| **더우바오 CLI 추가 검토(2.8.0)** | [분책 33](references/33-doubao-cli-second-opinion.md)에서 로그인과 참고 영상 분석 후 검토 절차를 안내합니다. 기본값은 꺼짐이며 품질 판정에 사용하지 않습니다. |
| 글쓰기와 장면 선택(2.9.0 / 2.23.0) | [글쓰기 블록](references/34-copy-atomic-blocks.md), [더우인 원문 복원](references/35-douyin-video-deconstruct.md), [오프라인 전시관](templates/video-components/showcase/index.html). 구성 요소 55개와 장면 카드 157개를 직접 선택하거나 AI에 맡길 수 있습니다. |
| 로컬 에이전트 읽기 전용 권한 | [`local-cli-sandbox.mjs --probe`](references/36-local-cli-sandbox-readonly.md) |
| 수요 분석, 벤치마킹 대상 선정 및 성장 분석(필요시) | [제37장 및 템플릿 3종](references/37-demand-calibration-and-benchmark-gate.md) |
| 동영상 처리 환경 점검(2.9.1, 필요시) | [제38장 · 오프라인 재점검 및 선택적 문자 인식](references/38-video-extraction-deps.md) |
| 중국어 원고 교정 (2.10.0) | [`zh-draft-polish`](references/30-content-visual-skill-pack.md) · 한 번에 한 편집자가 수정하고 자동 비교 후 의미 확인. 서식만 바꿀 때는 원문 유지 |
| **영상 QA 게이트·읽기 전용 추천 및 플라이휠(선택)** | 내장 `video-render-audio-qa` 출고 품질 게이트 SOP([`references/27-video-render-audio-qa.md`](references/27-video-render-audio-qa.md)), 제품 7박 A/B-Roll 추천 및 L0 오프라인 분석 가이드([`references/28-video-flywheel-and-ab-roll-guide.md`](references/28-video-flywheel-and-ab-roll-guide.md)) 및 상업적 호환 컴포넌트 라이브러리 `templates/video-components/`(55종 `v0.8.0`: 42 MIT + 13 Apache-2.0, 두 엔진 공용 8종과 Remotion 전용 1종 + `remotion-adapter.mjs` + Apache-2.0 샷 카드 인덱스 157장, `director-cut-studio v0.7.2` 연동) |
| **영어 인식 및 중·영 이중 자막(2.18.0, 선택)** | MIT `faster-whisper` 단어 수준 전사([`references/29-local-transcription.md`](references/29-local-transcription.md)) + 무의존 결정론적 이중 자막 분할·다중 포맷 내보내기·FFmpeg ASS 번인([`references/41-bilingual-subtitles.md`](references/41-bilingual-subtitles.md)) |
| **모션 레퍼런스 및 시각 영감 6라이브러리(2.20.0, 번들 온디맨드)** | 엄선 모션 레퍼런스 6곳 선정표 및 라이선스 신호등([`references/42-motion-design-references.md`](references/42-motion-design-references.md)) + 번들 MIT `visual-inspiration` 6종 라이브러리(`templates/visual-inspiration/`: 배색·구도·타이포·모션·카메라·프롬프트 독창 도출, 개별 권리 검증, 트리 외 `node:sqlite` 개인 라이브러리, [`references/43-visual-inspiration.md`](references/43-visual-inspiration.md)) |
| **5개 플랫폼 초안 수렴 및 WeChat 서식·출처 게이트(2.21.0)** | 기본 초안 배포를 5개 플랫폼으로 수렴(즈후는 소재 출처 전용 및 7일 제재 경고 명시, [`references/04k-zhihu-anti-ai-rules.md`](references/04k-zhihu-anti-ai-rules.md)) + 무의존 MIT `wb.mjs wechat check\|source\|preflight`(12개 서식 규칙 + HTML/Markdown 양방향 해시 출처 검사, [`references/44-wechat-format-and-source-gate.md`](references/44-wechat-format-and-source-gate.md)) |
| **젠잉(Jianying) / CapCut 평문 초안 내보내기(2.22.0, 선택)** | 무의존 MIT `scripts/draft-export.mjs`(`probe\|build\|validate`): 젠잉 12.0+ / CapCut 편집용 평문 초안 번들 정방향 생성(마이크로초 타임라인·이중 자막 2트랙 0ms 드리프트 검증·`Resources/media/` 자체 포함 복사·외부 초안 보호, [`references/45-jianying-draft-export.md`](references/45-jianying-draft-export.md)) |
| **[영상 편집 인수인계](references/25-director-cut-studio.md) (2.22.2)** | 25장 끝에 인수인계 안내 두 문장과 수정 요청 예시 한 건을 추가했습니다.  [편집 안내서](references/46-ai-edit-brief-handbook.md) (2.23.0) |

<details>
<summary><b>시행착오로 얻은 규칙</b></summary>

- 승인 카드는 "대신 검토"를 골랐을 때만 뜹니다. **완전 권한**에서는 호스트 수준 작업(스케줄 스크립트 생성, 플러그인 설치)이 **즉시 거부**되며 자동 승인되지 않습니다.
- 로컬 Agent CLI는 이미지 모델을 노출하지 않습니다. "CLI를 최신으로 유지"하는 것 외에 방법이 없습니다.
- 같은 문서에 여러 버전이 있으면 구버전은 **작업 디렉터리 밖으로 이동**해야 합니다. 머리말에 "대체됨"이라고 적는 것만으로는 부족합니다(AI가 그 줄을 읽지 않는 경우가 많습니다).
- 그룹 대화가 길어지면 느려집니다. `/new-part`로 세그먼트를 새로 시작하세요. 그룹 메모리는 유지됩니다.

</details>

---

## 저장소 구조

```
dsbot-hive/
├── SKILL.md                  # 진입점: 라우팅 표, 상황별 분책 로드
├── references/               # 58개 분책(각 150줄 이하, 장문 절단 방지)
├── templates/                # 워크벤치 템플릿, Vault 골격, Bot 명부, 스케줄 레시피, 영상 컴포넌트 라이브러리
├── scripts/                  # 환경 탐지, 백업, 상태 점검, 릴리스 게이트
├── docs/images/              # README 이미지
└── CHANGELOG.md              # 버전 이력과 호환성
```

---

## 서드파티 의존성과 라이선스

이 저장소는 아래 프로젝트의 코드를 **포함하지 않습니다**. 직접 설치하고 각자의 라이선스를 따르세요.

### 실행 조건과 선택 도구

| 프로젝트 | 용도 | 라이선스 |
|---|---|---|
| DeepSeek Harness | 기반 런타임(데스크톱 / CLI) | 공식 릴리스 기준 |
| [DS Bot](https://github.com/Fei-Craft/DS-Bot) ≥ **0.4.12** | 멀티 Bot 플러그인(기준 0.4.12) | 공식 저장소 기준 |
| Node.js ≥ 22.19 | 스크립트와 워크벤치 런타임 | MIT |
| Git | `git --version` | GPL-2.0 |
| Python 3.11 / 3.12 | 최종 검증에 필요합니다. 로컬 OCR과 음성 전사에는 각각 추가 의존성이 필요합니다 | PSF |
| Obsidian CLI | 선택 사항, 명령은 별도 확인 | Obsidian |

### 권장 조합(선택)

| 프로젝트 | 용도 | 라이선스 | 업스트림 |
|---|---|---|---|
| `obsidian-skills`(6종 자동 설치, `obsidian-headless`는 유료 구독 필요로 제외) | Obsidian 노트, Bases, Canvas, CLI, 본문 추출과 템플릿 | **MIT** | `obsidianmd/obsidian-skills` |
| `kelip-edit` | 토크·지식 영상 편집 계획(상류 고정본 자동 설치) | **MIT** | `skJack/kelip-edit` |
| `watch` | 영상 프레임·자막·전사(claude-video의 `skills/watch`, 상류 고정본 자동 설치) | **MIT** | `bradautomates/claude-video` |
| `yt-dlp-watch` | yt-dlp 자막·오디오·메타데이터 연동(동봉) | **MIT** | 동봉 `templates/yt-dlp-watch/` |
| `better-notes` | 프로젝트 문서 정리 | **MIT** | `YTruman/better-notes` |
| `knap` | 데이터 → Markdown 템플릿 | **MIT** | `obsidian-skills`로 배포(독립 저장소 `obsidianmd/knap`도 존재) |
| `defuddle` | 웹 페이지 본문 추출 | **MIT** | `obsidian-skills`로 배포(독립 저장소 `kepano/defuddle`도 존재) |
| `obsidian-clipper` | 웹 클리핑 확장 | **MIT** | `obsidianmd/obsidian-clipper` |
| `finesse-brief` | 한 문장을 시공 가능한 스펙으로 | **MIT** | `mouse-lin/finesse-brief` |
| `finesse-ui` | 고품질 Web / 모바일 / 관리자 UI | **MIT** | `mouse-lin/finesse-skill` |
| `video-shotcraft` | 제품 홍보 영상과 사운드 정렬 | **Apache-2.0** | 업스트림 참조(LICENSE / NOTICE 유지 필요) |
| `director-cut-studio` | 영상 연출, 참고 영상 분해 및 키프레임 품질 게이트 | **MIT** | `OldBulls/director-cut-studio` |
| `marketing-copy-psychology` | 전환과 마케팅 심리 구조 | **MIT**(업스트림 개작) | `coreyhaines31/marketingskills` |
| `yt-dlp` | 영상 자막·오디오·메타데이터 | **Unlicense** | `yt-dlp/yt-dlp` |
| `restic`(선택 CLI) | 필요할 때 로컬 백업(암호화 및 오프사이트 사본은 선택) | **BSD-2-Clause** | `restic/restic` |

### 명시적으로 포함하지 않음 (명시적 동의 후 공식 출처에서 선택 설치 가능)

아래는 **하나도 포함하지 않으며** `--all` / `--only` 로도 자동 설치하지 않습니다.

- **유료 / 구독형 도구**: 유료 클라우드 동기화·게시 서비스(`obsidian-headless` 등), 유료 CLI, 종량제 API 등. 필요하면 공식 방식으로 직접 개통하고 약관을 따르세요(대리 설치 불가).
라이선스를 검토한 뒤 승인한 이름만 공식 출처에서 설치하세요. `node <스킬 디렉터리>/scripts/install-skills.mjs --install-restricted <이름 또는 소스ID> --user-authorized` · [dbskill](references/16-skill-attachment-matrix.md)

> **미포함 ≠ 비추천**: 이러한 선택 스킬은 사용자의 명시적 동의와 설치를 거쳐야 전체 기능(작성자 환경과 동일)을 경험할 수 있으며, 설치하지 않아도 기반 구축과 일상 사용에는 영향이 없습니다.

---

## XPAN MCP(선택형 추가 서비스)

> **이 프로젝트 작성자가 직접 개발·운영하는 서비스이며 서드파티 제품이 아닙니다.**
> XPAN MCP는 선택 사항입니다. 기본 패키지 설치에 유료 구독은 필요하지 않습니다. 모델과 외부 서비스 비용은 따로 확인하세요.

읽기 전용 원격 MCP 인터페이스를 제공하며, 권한이 부여된 범위에서 다음이 가능합니다.

- 그룹 공유 자료의 파일과 본문 검색
- PDF / DOCX / PPTX / XLSX / EPUB의 목차·문단·해당 부분을 **다운로드 없이** 읽기
- 권한이 있는 폴더 범위 확인

네 가지 도구는 모두 **읽기 전용**입니다(이름 변경·삭제·업로드 불가). 문서마다 24시간 저작권 보호 한도가 있고, 권한 그룹을 떠나면 접근이 끊깁니다.

<details>
<summary><b>출처와 컴플라이언스</b></summary>

- 검색 결과는 **제3자 공개 클라우드 드라이브 커뮤니티**(운영자가 유료로 가입한 그룹)의 것입니다. **이 서비스가 운영하는 회원 그룹이 아닙니다**. 해당 그룹의 관리자와 구성원은 운영자와 무관하며, 운영자는 **업로드·정리·유지보수에 관여하지 않습니다**.
- 이 서비스는 검색과 읽기 창구(색인에 가까운 역할)만 제공하며, **원본 파일을 저장하지 않고** 외부에 공개하지도 않습니다.
- 콘텐츠의 추가·삭제는 각 커뮤니티 관리자가 결정하며, **이 서비스가 통제할 수 없습니다**.
- 저작권 문제가 있으면 권리자는 작성자의 WeChat 공식 계정 **`程臻的AI笔记`** 로 알려 주세요. 확인 후 **즉시 삭제**합니다.
- 이용자는 열람한 자료의 이용 범위를 스스로 확인해야 하며, 개인 학습 목적에 한합니다.

</details>

설치 방법: [`references/04g-xpan-mcp-setup.md`](references/04g-xpan-mcp-setup.md), PC + 모바일 화면 캡처 발급·재설정 가이드: [`references/04l-xpan-mcp-key-guide.md`](references/04l-xpan-mcp-key-guide.md).

---

## 자주 묻는 질문

<details>
<summary><b>DS Bot이 꼭 필요한가요?</b></summary>

핵심 경험(멀티 Bot, 그룹 협업, 위임)은 DS Bot에 의존합니다. 없어도 지식 베이스·워크벤치·백업은 쓸 수 있지만 팀 협업은 수동 체크리스트로 떨어집니다.
</details>

<details>
<summary><b>돈이 드나요?</b></summary>

기본 패키지는 무료입니다. 모델, 구독, 종량제 호출과 외부 서비스는 활성화 전에 비용을 확인하세요.
</details>

<details>
<summary><b>NAS나 외장 하드 드라이브가 필요한가요?</b></summary>

필요하지 않습니다. 호스트 백업은 호스트 데이터만 포함합니다. [04c](references/04c-kb-tiers-and-cold-backup.md)의 `vault-backup.mjs`로 기본 및 비공개 보관소, 진행 파일, 워크벤치를 직접 선택하고 보호된 새 폴더에 복원하여 대조하세요.
</details>

<details>
<summary><b>Windows에서도 되나요?</b></summary>

네. PowerShell에서 같은 Node 명령을 실행하고 공백이 있는 경로는 따옴표로 감싸세요.
</details>

<details>
<summary><b>작성자 환경과 기능이 다른 이유는?</b></summary>

작성자 환경에는 **패키지에 포함할 수 없는** 스킬이 설치되어 있습니다(라이선스가 재배포를 금지하거나 비공개 도구에 의존). **미포함 ≠ 비추천: 이러한 선택 스킬은 사용자의 명시적 동의와 설치를 거쳐야 전체 기능(작성자 환경과 동일)을 경험할 수 있으며, 설치하지 않아도 기반 구축과 일상 사용에는 영향이 없습니다.**

이 스킬은 모든 사용자에게 동일한 기능을 제공하며 **유료 버전 잠금 해제는 없습니다**. `dbskill`은 라이선스 확인과 명시적 동의 후 `install-skills.mjs --install-restricted <이름 또는 소스ID> --user-authorized` 로 공식 업스트림에서 로컬에 설치할 수 있고, 나머지는 각 공식 채널에서 설치하세요. 영상 결과물에 실제로 영향을 주는 것은 `ffmpeg`, `yt-dlp`, 그리고 선택한 렌더링 경로(`hyperframes` 또는 `remotion`)입니다.
</details>

<details>
<summary><b>프로젝트를 망가뜨리지 않나요?</b></summary>

먼저 읽기 전용으로 미리 확인합니다. 대상, 백업과 충돌을 검토한 후에만 쓰기를 승인하세요. [업데이트, 누락 보완 및 검증](#hive-verify)
</details>

---

## 문의

- **WeChat 공식 계정**: `程臻的AI笔记`

막혔을 때, 원하는 기능, 문서 오류는 이곳으로. XPAN MCP 자료의 저작권 삭제 요청도 같은 창구에서 접수하며 신속히 처리합니다.

---

## 라이선스

이 저장소 자체의 내용은 **MIT** 라이선스입니다. 저작권 표시를 유지하면 자유롭게 사용·수정·재배포할 수 있습니다.

서드파티 프로젝트는 각자의 라이선스를 따릅니다(위 목록 참조).

---

## 감사의 말

실제 시행착오에서 나왔습니다. Node 버전 충돌, 로컬 CLI 모델 ID 불일치, 플러그인 승인 거부, 긴 노트 잘림, 복원 훈련을 하지 않은 백업…… 하나하나가 분책이 되었습니다. 다음 사람이 조금 덜 돌아가기를 바랍니다.

도움이 되었다면 ⭐ 또는 어디서 막혔는지 Issue로 알려 주세요.


defuddle / knap / finesse-brief / finesse-ui / director-cut-studio — 출처 고정, 초기 환경 미설치. 설치 및 연결 금지는 reverse-engineer-anything만 해당.

- watch — 상류 고정본 자동 설치(MIT, v0.3.2 커밋 03ceb42f). 검토된 파일 허용 목록은 scripts/gemini.py와 scripts/whisper.py뿐
- yt-dlp-watch — 동봉 자체 스킬(MIT). 오프라인 해시 검증 후 복사 및 링크
- kelip-edit — 상류 고정본 자동 설치(MIT, 커밋 5e45fbb0, 아카이브 해시 검증 완료)
- reverse-engineer-anything — 재배포 허가 없음
