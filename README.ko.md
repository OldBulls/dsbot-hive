<div align="center">
  <img src="docs/images/banner-intl.svg" alt="dsbot-hive" width="100%">
</div>

<p align="center">
  <a href="README.md">简体中文</a> · <a href="README.en.md">English</a> · <a href="README.ja.md">日本語</a> · <b>한국어</b>
</p>

<p align="center">
  <a href="#deepseek-harness에서-사용하기-여기서-시작"><img alt="Quick Start" src="https://img.shields.io/badge/%EB%B9%A0%EB%A5%B8%20%EC%8B%9C%EC%9E%91-3%EB%8B%A8%EA%B3%84-5663DC?style=flat-square"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-14161A?style=flat-square"></a>
  <a href="https://github.com/Fei-Craft/DS-Bot"><img alt="DS Bot" src="https://img.shields.io/badge/DS%20Bot-%E2%89%A5%200.4.12-D45044?style=flat-square"></a>
  <img alt="Node" src="https://img.shields.io/badge/Node-%E2%89%A5%2022.19-4B5563?style=flat-square">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-6E7681?style=flat-square">
</p>

<p align="center">
  <b>DeepSeek Harness + DS Bot에 진짜 AI 팀을 붙이세요</b><br>
  <sub>멀티 Bot 역할 분담 · 지식 베이스 · 워크벤치 · 자동 백업과 상태 점검 — 한 문장으로 완료</sub>
</p>

---

## 🚀 한 줄 설치 (에이전트에 붙여넣기)

아래 문장 하나를 그대로 AI에게 보내세요 — DeepSeek Harness, Claude Code, Codex, agy 모두 됩니다.

> **AI 팀 기반을 설치(또는 업그레이드)해 줘: https://github.com/OldBulls/dsbot-hive 를 네 스킬 디렉터리에 넣고 README / SKILL.md에 따라 차례로 설정해 줘. 먼저 환경을 확인하고(이미 구버전이 있으면 재설치하지 말고 증분 업그레이드로), 어떤 선택 기능을 원하는지 물어보고, 마지막으로 멀티 Bot 팀을 구성해 줘.**

자동으로 처리하는 일: 스킬 설치 → DS Bot 버전 확인(0.4.12 미만이면 먼저 업그레이드) → 선택 기능 문의 → Bot과 그룹 생성 → 검수 체크리스트 제공 → 지금 무엇을 할 수 있는지 안내.

> 2.0 2단계 안내 프롬프트(사전 점검·자가 복구·인계 카드 포함)는 [`references/18a-prompt-stage1.md`](references/18a-prompt-stage1.md)를 그대로 복사해 쓸 수 있습니다. 수동으로 읽으려면 [AI 에이전트를 위한 안내](#ai-에이전트를-위한-안내-이걸-읽으면-사용자-대신-설치할-수-있습니다) 또는 [DeepSeek Harness에서 사용하기](#deepseek-harness에서-사용하기-여기서-시작)를 보세요.

**dsbot-hive**는 DeepSeek Harness + [DS Bot](https://github.com/Fei-Craft/DS-Bot)을 위한 **팀 구축 가이드**입니다.

또 하나의 챗봇이 아닙니다. "한 사람 + 여러 AI 비서"를 "역할 분담이 있고 규율이 있으며 서로 검토하는 팀"으로 바꿔 줍니다.

| 얻게 되는 것 | 내용 |
|---|---|
| 🐝 **팀** | 수석 비서 + 아키텍트 / 개발 / 감사 / 지식 관리, 그리고 콘텐츠 6개 역할 |
| 🧠 **지식 베이스** | Obsidian 메인 + 프라이빗 Vault, 웹 클리핑, 로컬 자동 백업(암호화 및 오프사이트 사본은 선택), 복원 훈련 |
| 🖥 **워크벤치** | 데스크톱과 휴대폰이 같은 코드, 고정 4개 모듈 + 핫플러그 업무 모듈, 앱 설치 가능 |
| 🛠 **자동화** | 창 없는 부팅 자동 시작, 7단계 스케줄, 로컬 상태 백업과 상태 점검 |

---

## AI 에이전트를 위한 안내 (이걸 읽으면 사용자 대신 설치할 수 있습니다)

> 이 절은 **이 README를 읽는 AI**를 위한 것입니다. 사용자는 저장소 URL만 붙여넣었을 수 있습니다. 당신이 먼저 기반을 세워 주세요.

**당신의 작업**: 순서대로 기반을 설치하고, **사용자가 결정해야 하는 지점에서만** 멈추세요.

**0단계(먼저 분기)**: `~/.dsbot-hive/state.json` 와 `<워크벤치 폴더>/.workbench/installed.json` 를 확인하세요. **둘 중 하나라도 있으면 이미 설치된 것**이므로 처음부터 다시 설치하지 말고 증분 업그레이드로 가세요(`node scripts/update.mjs check --json`, `references/20-update-prompt.md` / `references/08-incremental-upgrade.md`). 둘 다 없을 때만 아래 1–7을 진행하세요.

**절차(2.0 단일 경로 `references/18-install-v2-stages.md` 기준)**

1. **모델 출처 먼저 확인(필수)**: 이 스킬에는 모델 크레딧이 포함되지 않습니다. API Key 또는 구독 중인 AI CLI 보유 여부를 확인하고, 둘 다 없으면 설치 전에 안내하고 멈춥니다.
2. **0단계 사전 점검**: `node <스킬 디렉터리>/scripts/preflight.mjs --stage 0 --json` 으로 Node ≥ 22.19, 실동작 **Git(`git --version`)**, DSH / `ds-bot`(≥ `0.4.12`), 이중 설치(`W-SKILL-DUAL`)를 점검합니다.
3. **단일 순서 설치**: ① 호스트(DeepSeek Harness 데스크톱 + 로컬 Node ≥ 22.19 + Git) → ② `dsbot-hive`(파일시스템 또는 DSH 플러그인 **둘 중 하나만**) → ③ DSH UI에서 `ds-bot` 플러그인 설치/업데이트 후 `node <스킬 디렉터리>/scripts/preflight.mjs --check-dsbot-runtime --json` 으로 **동적 실행 상태 점검**(`active_ready` 및 재로그인 불필요 시 트레이 종료/재시작 없이 바로 진행, `restart_required`일 때만 Windows 시스템 트레이 우클릭 종료 포함 완전 종료 후 재실행 및 재점검) → ④ 메인 봇에서 2–7단계 진행.
4. **후치 항목 원칙**: 워크벤치(2단계) → 의존성·스킬 설치 및 `scripts/init-kb-vault.mjs --bind-workbench`로 Obsidian 7+1 Vault·프라이빗 Vault 일괄 초기화 및 연동(3단계) → 선택 XPAN MCP(URL 먼저, `request_secret` 다음, 4단계) → 팀 구성·14항목 검수(5–6단계) → **마지막 7단계**(모바일 원격, Bot의 ego-lite QR 로그인으로 플랫폼 ID 자동 수집, 선택 게시 감지, 첫 그룹, 일일 스케줄 `references/22`).
5. **설치 중 진행 타이머 금지**: 설치 도중 `schedule_create`로 진행 보고 작업을 만들지 말고 짧은 텍스트로 알립니다.

**하지 말 것**

- 유료·구독형 도구를 자동 설치하지 않는다;
- 설치 중 `schedule_create`로 임시 진행 보고 작업을 만들지 않는다;
- 사용자 대신 "게시" 버튼을 누르지 않는다(초안까지만);
- 기존 파일은 수정 전에 읽고, 삭제·이동 전에 절대 경로를 확인한다;
- 허락 없이 사용자의 사적 폴더·키·내부 업무 정보를 공개 자료에 쓰지 않는다.

**설치하면 늘어나는 능력**

| 이것을 설치하면 | Bot이 얻는 능력 | 주 담당 |
|---|---|---|
| `kelip-edit` | **편집 판단**: 어디서 자를지, 어떤 화면을 넣을지, 몇 프레임 앞설지 (plan.json + plan.md 생성) | 🎬 영상 |
| `hyperframes` | **계획을 영상으로 렌더링**: HTML/CSS/JS에서 mp4를 프레임 단위 생성, 영상 모델 불필요 | 🎬 영상 |
| `remotion` | **또 하나의 렌더링 경로**: React에서 mp4, 모션이 가장 부드러움 (상업 규모는 Remotion 라이선스 필요) | 🎬 영상 |
| `watch` + `yt-dlp-watch` | **영상을 "본다"**: 프레임 추출, 자막, 경쟁 콘텐츠 구조 분석 | 📚 지식 / 📝 카피 |
| `video-shotcraft` | **제품 홍보 영상**: 실제 페이지 캡처 + 샷 카드 + 사운드 정렬 | 🎨 디자인 |
| `director-cut-studio` (A류 MIT) | **영상 연출 및 품질 게이트**: 참고 영상 분해, 스토리보드, 키프레임 검증, 컴포넌트 선정 (`references/25` 참고) | 🎬 영상 |
| `obsidian-markdown` / `obsidian-bases` / `obsidian-cli` | **지식 베이스 관리**: 위키링크, 데이터베이스 뷰, CLI 조작 | 📚 지식 |
| `better-notes` | **긴 문서 정리**: 폴더, 번호 분책, 잘림 방지 | 📚 지식 |
| `defuddle` / `knap` | **웹 본문 추출 + 템플릿 노트 생성** | 📚 지식 |
| `finesse-brief` / `finesse-ui` | **고품질 UI**: 워크벤치·관리자·H5의 스펙과 비주얼 | 🎨 디자인 |
| `restic` | **로컬 자동 백업(암호화 및 오프사이트 사본은 선택)**: 증분 스냅샷, 보존, 복원 훈련 | 운영 |

**설치하지 않아도**: 기반, 멀티 Bot 협업, 지식 베이스 골격, 워크벤치, 백업은 **그대로 동작합니다**. 위 표는 담당 Bot을 "글을 쓴다"에서 "영상을 만든다·자료를 읽는다·라이브러리를 관리한다"로 끌어올릴 뿐입니다.

---

## 목차

- [🚀 한 줄 설치](#-한-줄-설치-에이전트에-붙여넣기)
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

> 한 줄 요약: 이 스킬은 Markdown과 스크립트 모음이라 스킬 디렉터리에 넣기만 하면 DSH가 읽습니다. **멀티 Bot 협업 기능은 DS Bot 플러그인에서 나오며**, 없어도 지식 베이스와 워크벤치 부분은 사용할 수 있습니다.

### 1단계 · 호스트 기반과 필수 도구 설치 (DeepSeek Harness + Node + Git)

**길은 하나뿐: DeepSeek Harness가 공식 기반이고, DS Bot은 그 플러그인입니다.** 옛 DS-Bot 단독 데스크톱 클라이언트는 받지 마세요.

1. **공식 DeepSeek Harness 데스크톱 버전 설치(권장, 90%+)**: 공식 다운로드 페이지 [https://www.deepseek.com/harness/](https://www.deepseek.com/harness/) (직접 링크: [macOS Apple Silicon `.dmg`](https://download.deepseek.com/desktop/dsh-latest-macos-arm64.dmg) · [macOS Intel `.dmg`](https://download.deepseek.com/desktop/dsh-latest-macos-x64.dmg) · [Windows 64비트 `.exe`](https://download.deepseek.com/desktop/dsh-latest-windows-x64.exe); Windows는 `D:\tools\` 등 C 드라이브 외 위치에 설치);
   - *데스크톱 없는 Linux / CLI 전용 환경*만 `npm i -g @deepseek-ai/dsh`. 데스크톱과 CLI 버전은 섞지 마세요.
2. **로컬 필수 도구(데스크톱에서도 워크벤치·스킬 설치·자가 점검에 필수)**: **Node.js ≥ 22.19**(`node -v`)와 실동작 **Git**(`git --version`).

**최소 사양**(미달이면 OS를 먼저 업그레이드): Windows 10 **64비트 Build ≥ 19041** 또는 Win11, macOS **≥ 13.5 Ventura**, Linux 64비트. Win7/8과 32비트는 지원하지 않습니다.

### 2단계 · `dsbot-hive` 스킬 설치 (방법 1과 방법 2 중 하나만 선택)

**방법 1: 파일시스템(`git clone` 또는 ZIP 압축 해제)**

```bash
git clone https://github.com/OldBulls/dsbot-hive.git
cp -R dsbot-hive ~/.agents/skills/dsbot-hive
# Windows: %USERPROFILE%\.agents\skills\dsbot-hive\
```

**방법 2: DeepSeek Harness「플러그인 → 발견 → 인덱스 소스 추가」(DSH ≥ 0.3.0-rc.2 호환)**

1. DeepSeek Harness → 왼쪽 **플러그인**(DS Bot 화면에 있다면 왼쪽 아래 **`⚙ → 클래식 Agent 모드`**로 DSH 기본 화면 복귀) → **실험적 플러그인** → **사용자 지정 플러그인 인덱스** 켜기;
2. **발견** 탭 → **인덱스 소스 추가** → 아래 인덱스 URL 입력:
   ```text
   https://oldbulls.github.io/dsbot-hive/plugin-index/index.json
   ```
3. **dsbot-hive 개인 AI 팀 기반**을 찾아 **설치** 클릭(저장소와 커밋 SHA 확인). 설치 후 새 대화에서 "설치된 스킬 목록 보여줘"로 동적 확인하고 이미 반영되어 있으면 재시작 없이 진행; 미반영 시에만 **DeepSeek Harness를 완전히 종료(Windows는 오른쪽 아래 시스템 트레이 우클릭 종료, `×`만 클릭 금지)했다가 다시 열기**.
4. **CLI / Linux 전용 동등 명령**(데스크톱 버전은 PATH에 `dsh`를 등록하지 않으므로 위 UI 사용; SHA는 `docs/plugin-index/index.json` 참고):
   ```bash
   dsh plugin --profile <your-profile> add git+https://github.com/OldBulls/dsbot-hive.git#<commit-sha>
   ```

> ⚠️ **방법 1과 방법 2 중 하나만 선택하세요**: 플러그인으로 설치하면 2.0 2단계 프롬프트의 `<스킬 디렉터리>`는 `<DSH_HOME>/profiles/<profile>/node_modules/dsbot-hive`(DSH가 자동으로 Base directory로 노출)입니다. `~/.agents/skills/dsbot-hive`에 중복으로 `git clone`하지 마세요(파일시스템 버전 `rank=500`이 플러그인 내장 버전 `rank=600`을 덮어써 업데이트가 가려집니다).

**설치 확인**: 새 대화에서 "설치된 스킬 목록 보여줘"라고 물어 `dsbot-hive`가 보이면 성공입니다.

### 3단계 · DS Bot 플러그인 설치 또는 버전 확인 (기준 ≥ `0.4.12`)

#### 경우 A: 아직 없음 → DSH UI에서 3번 클릭

1. DeepSeek Harness 왼쪽 "플러그인"(DS Bot 내부라면 왼쪽 아래 **`⚙ → 클래식 Agent 모드`**) 클릭:

   <img src="docs/images/dsh-plugin-menu.png" width="300" alt="DSH 左侧的插件入口（红框处）">

2. 오른쪽 위의 "+ 플러그인 추가" 클릭(제거 시에는 "설치된 플러그인"에서 해당 플러그인 클릭):

   <img src="docs/images/dsh-plugin-page.png" width="760" alt="插件页右上角的添加插件按钮（红框处）">

3. 입력창에 `ds-bot` 입력 후 설치(`plugin_manager` 기본 권한 확인 시 허용):

   <img src="docs/images/dsh-plugin-add-dialog.png" width="620" alt="添加插件弹窗，输入 ds-bot 后点安装">

   *(데스크톱 버전에서는 `dsh plugin` 불필요. CLI / Linux 전용만 `dsh plugin --profile web add ds-bot@0.4.12`. 설치/업데이트 후에는 "재시작 불필요"나 "무조건 재시작"으로 단정하지 말고 아래 동적 점검을 실행하세요.)*

   **설치/업데이트 후 동적 실행 상태 점검**:
   ```bash
   node <스킬 디렉터리>/scripts/preflight.mjs --check-dsbot-runtime --json
   ```
   - **`status: "active_ready"`**(`needsRestart: false, needsRelogin: false`) → 현재 호스트에서 이미 활성화되어 있고 재로그인도 불필요하므로 **트레이 종료나 재시작 없이 바로 4단계로 진행**;
   - **`status: "restart_required"`**(`needsRestart: true`) → **DeepSeek Harness를 완전히 종료했다가 다시 실행**(Windows는 창 오른쪽 위 `×`가 아니라 작업 표시줄 오른쪽 아래 **시스템 트레이 아이콘을 우클릭해 종료**), 재실행 후 다시 점검해 `active_ready` 확인.

#### 경우 B: 이미 있음 → 버전 확인 및 업그레이드 순서 철칙 (≥ `0.4.12`)

> ⚠️ **업그레이드 순서 철칙(구 플러그인 혼용 충돌 방지)**: **먼저 DeepSeek Harness를 최신 버전으로 올리고 재시작 → 바로 이어서 `ds-bot` 플러그인을 호환 최신 버전(현재 `0.4.13`, 최소 `>= 0.4.12`)으로 업그레이드 → 다른 서드파티 플러그인(`dshmarket`, `dsh-growth-workbench` 등)도 호환 버전으로 올리거나 제거 → 호스트/플러그인 버전과 실행 상태 점검**. 구 DSH에 신버전 플러그인을 먼저 설치하거나, 신 DSH와 구 플러그인(특히 `ds-bot 0.3.x` 같은 `*` peer 구버전)을 섞어 두지 마세요(건너뛰기 또는 실행 충돌 유발). DSH 업그레이드 직후 구 플러그인 때문에 충돌하면 공식 복구 경로로 구 플러그인을 정리/비활성화한 뒤 플러그인 화면에서 하나씩 최신 버전으로 올리세요.

1. DS Bot의 **설정 → `About DS Bot`** 및 `node <스킬 디렉터리>/scripts/preflight.mjs --check-plugin-compat --json` 으로 버전과 호환성 확인;
2. **`0.4.12` 이상 및 호환성 통과** → 4단계로;
3. **`0.4.12` 미만 또는 비호환 플러그인 감지** → 위 순서대로 DSH를 먼저 올린 뒤 Bot 목록 왼쪽 위 작은 구름 또는 `⚙ → 클래식 Agent 모드 → 플러그인` 에서 업데이트/제거(CLI 전용: `dsh plugin --profile <your-profile> add ds-bot@0.4.13`):

<img src="docs/images/dsbot-update-cloud.png" width="300" alt="DS Bot 列表顶部的云朵升级图标（红框处）">

4. **업데이트 후에도 동적 점검(`preflight.mjs --check-dsbot-runtime --json` 및 `--check-plugin-compat --json`)을 실행**: `active_ready`이고 재로그인이 필요 없으며 호환성을 통과하면 바로 진행하고, `restart_required`일 때만 **DeepSeek Harness를 완전히 종료(Windows는 시스템 트레이 우클릭 종료, `×`만 클릭 금지)했다가 다시 열어** 재점검하세요.

### 4단계 · 메인 봇에서 2.0 7단계 온보딩 시작

DeepSeek Harness 메인 화면이 보이면 왼쪽 아래 "DS Bot으로 돌아가기" 클릭:

<img src="docs/images/dsbot-return-button.png" width="760" alt="DeepSeek Harness 左下角的「返回 DS Bot」按钮（红框处）">

Bot 목록 맨 위의 별표 고래가 **Main Bot**입니다. [`references/18a-prompt-stage1.md`](references/18a-prompt-stage1.md)(이미 메인 봇 안이면 [`references/18b-prompt-stage2.md`](references/18b-prompt-stage2.md))를 붙여넣거나 "AI 팀 기반을 만들어 줘"라고 말하면 워크벤치 → 의존성·스킬 및 Obsidian 일괄 초기화 → 팀 구성 → 마지막 모바일 원격·ego-lite 자동 ID 수집·스케줄 순으로 완료됩니다.

<img src="docs/images/dsbot-main-bot.png" width="330" alt="DS Bot 列表里最上面的主 Bot（小鲸鱼头像）">

### 모바일 원격 접속(선택)

밖에서 휴대폰으로 AI 팀을 쓰고 싶다면 **DS Bot 공식 모바일 앱(Phone link)**을 사용하세요. 공식 Relay(`wss://relay.dsbot.app/v1/link`)를 통한 종단간 암호화 연결로 PC는 아웃바운드만 사용하므로 포트 개방도 SSH 터널도 필요 없습니다.

1. **공식 앱 다운로드(Android beta, 약 59 MB, iOS 버전 미제공)**: [DS-Bot-0.4.12-alpha.1-android.apk](https://github.com/Fei-Craft/DS-Bot/releases/download/v0.4.12-alpha.1/DS-Bot-0.4.12-alpha.1-android.apk)
2. **PC에서 페어링 코드 생성**: DS Bot의 **설정 → 연결 → 모바일**에서 **모바일 액세스**를 켜고 **휴대폰 페어링** → **QR 코드 표시**(일회용 코드, 몇 분 후 만료 — 공개 대화에 올리지 마세요).
3. **QR만 찍으면 사용**: 휴대폰의 DS Bot 앱으로 한 번 찍으면 이후 자동 연결됩니다. 전제는 PC의 DS Bot 데스크톱 버전이 켜져 있고 인터넷에 연결되어 있는 것뿐입니다.

> 자세한 절차와 안전 주의: [`references/04d-mobile-remote-access.md`](references/04d-mobile-remote-access.md).

### 다른 Agent에서 사용하기 (Claude Code / Codex / agy / OpenCode)

이 스킬은 텍스트와 스크립트뿐이라 **DSH에 묶이지 않습니다**. 각 Agent의 스킬 디렉터리에 넣으세요.

| Agent | 위치 |
|---|---|
| Antigravity(`agy`) | `~/.agents/skills/dsbot-hive/` (이 디렉터리를 자동 스캔) |
| Claude Code | `~/.claude/skills/dsbot-hive/` 또는 프로젝트 내 `.claude/skills/` |
| Codex CLI | `~/.codex/skills/dsbot-hive/` |
| OpenCode / `SKILL.md`를 읽는 기타 Agent | 각 Agent의 스킬 디렉터리 |

**능력 차이는 분명히 말합니다**: 이런 Agent에는 `create_bot` / `create_group`이 없어 **Bot을 만들 수 없습니다**. 대신 `references/14`에 따라 수동 체크리스트를 출력하니 DS Bot 화면에서 차례로 클릭하면 됩니다. 지식 베이스·워크벤치·백업·스크립트는 그대로 작동합니다.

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

<p align="center"><sub>위 두 녹화: 상단 탭 전환 &rarr; 각 화면을 스크롤해 지표와 진행 항목 확인 &rarr; 오늘의 작전대 / 콘텐츠 관리 / 발행 일정 / 소재 보관함 / Q&amp;A·리드 / 운영</sub></p>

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
| **지식 베이스** | Obsidian 메인 + 프라이빗, 7폴더 규칙, 웹 클리핑, 로컬 자동 백업(암호화 및 오프사이트 사본은 선택), 복원 훈련 |
| **워크벤치** | 의존성 없는 단일 파일 버전(PC·모바일 공용), 고정 4모듈 + 핫플러그 업무 모듈 + PWA. 게시 자동 감지(한 번 누르면 게시 확인), 세로·가로 표지, 토픽 배차 큐, 멀티 플랫폼 팔로워 성장 대시보드 및 크로스 플랫폼 CLI 스냅샷 가져오기 포함(로그인 후 필요 시 활성화: [`references/26-follower-snapshot-guide.md`](references/26-follower-snapshot-guide.md)) |
| **자동화** | 창 없는 부팅 자동 시작, 7단계 스케줄, `wb.mjs heartbeat` 정기 작업 하트비트 감시(26시간 초과 경고 및 자동 복구), 로컬 상태 백업과 상태 점검; 콘텐츠 플랫폼 활성화 시 09:30 토픽 선정 → 09:45 배차 지원 |
| **실전 경험 라이브러리** | `references/17-playbook/`: 플랫폼 제한·접힘, 지식 베이스 함정, DS Bot 권한과 세션 리셋, 콘텐츠 제작 루프의 실제 경험. 매주 자동 스캔하고 릴리스마다 갱신 |
| **품질 게이트** | 독립 감사 흐름, 릴리스 전 체크리스트, UI 시각 검수 규칙 |
| **직접 녹음 음성 클로닝(선택)** | 10~15초 참고 음성을 녹음해 로컬 클론 음성을 내레이션에 연결하는 방법은 [`references/23-voice-cloning-optional-guide.md`](references/23-voice-cloning-optional-guide.md) 참고(선택 사항, 미설치해도 기본 환경에 영향 없음) |
| **커버 템플릿 라이브러리(선택)** | 본인 브랜드에 맞춘 3~5종 커버 마스터 구축과 크로스 플랫폼 `wb.mjs cover` CLI(90/10 기본 분기·순환 선택·헤드리스 렌더링·우수 커버 템플릿화) 가이드는 [`references/24-cover-template-library-guide.md`](references/24-cover-template-library-guide.md) 참고(선택 사항, 제작자 템플릿·샘플 이미지 미포함) |
| **여러 플랫폼에서 영상 자료 가져오기(2.6.0)** | 사용 허가를 받은 영상의 링크를 [`scripts/fetch-ego-media.mjs`](scripts/fetch-ego-media.mjs)에 전달하면 플랫폼에 맞는 방식으로 자막이나 오디오를 가져옵니다. 로컬 파일도 불러올 수 있습니다. 자세한 내용은 [분책 28](references/28-video-flywheel-and-ab-roll-guide.md)을 참고하세요. |
| **로컬 음성 전사(선택)** | [`scripts/local-transcribe.mjs`](scripts/local-transcribe.mjs)로 실행 환경을 확인하고 오디오를 시간 정보가 포함된 텍스트로 변환합니다. 기본 모델은 `large-v3`(약 2.9 GB)이며 다운로드 전에 사용자 승인이 필요합니다. 설정과 시험 실행 방법은 [분책 29](references/29-local-transcription.md)를 참고하세요. |
| **원고 교정과 이미지 제작(2.7.0)** | 교정과 이미지 제작 기술 5개는 자동으로 설치할 수 있습니다. 나머지 5개는 사용자 승인이 필요합니다. 원고와 표지, 내레이션 대본 예시는 [분책 30](references/30-content-visual-skill-pack.md)을 참고하세요. |
| **6개 플랫폼의 임시 저장 글 확인(2.7.0)** | [분책 04j](references/04j-platform-visual-specs.md)에 따라 플랫폼별 표지를 준비하세요. [분책 31](references/31-draft-prefill-and-verify.md)의 절차대로 글을 임시 저장하고 새로고침한 뒤 본문과 이미지를 확인하세요. 최종 검토와 게시는 직접 진행하세요. |
| **비슷한 기술 선택하기(2.7.0)** | [분책 32](references/32-skill-collaboration-and-selection.md)에서 원고 수정은 한 가지 기술에 맡기고 검토에는 최대 한 가지 기술만 사용하는 방법을 소개합니다. 검사를 통과하지 못한 원고는 수정 단계로 돌려보냅니다. |
| **더우바오 CLI 추가 검토(2.8.0)** | [분책 33](references/33-doubao-cli-second-opinion.md)에서 로그인과 참고 영상 분석 후 검토 절차를 안내합니다. 기본값은 꺼짐이며 품질 판정에 사용하지 않습니다. |
| 글쓰기와 장면 선택(2.9.0) | [글쓰기 블록](references/34-copy-atomic-blocks.md), [더우인 원문 복원](references/35-douyin-video-deconstruct.md), [오프라인 전시관](templates/video-components/showcase/index.html). 구성 요소 46개와 장면 카드 157개를 직접 선택하거나 AI에 맡길 수 있습니다. |
| 로컬 에이전트 읽기 전용 권한 | [`local-cli-sandbox.mjs --probe`](references/36-local-cli-sandbox-readonly.md) |
| 수요 분석, 벤치마킹 대상 선정 및 성장 분석(필요시) | [제37장 및 템플릿 3종](references/37-demand-calibration-and-benchmark-gate.md) |
| 동영상 처리 환경 점검(2.9.1, 필요시) | [제38장 · 오프라인 재점검 및 선택적 문자 인식](references/38-video-extraction-deps.md) |
| **영상 QA 게이트·읽기 전용 추천 및 플라이휠(선택)** | 내장 `video-render-audio-qa` 출고 품질 게이트 SOP([`references/27-video-render-audio-qa.md`](references/27-video-render-audio-qa.md)), 제품 7박 A/B-Roll 추천 및 L0 오프라인 분석 가이드([`references/28-video-flywheel-and-ab-roll-guide.md`](references/28-video-flywheel-and-ab-roll-guide.md)) 및 상업적 호환 컴포넌트 라이브러리 `templates/video-components/`(46종 `v0.6.0` + Apache-2.0 샷 카드 인덱스 157장) |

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
├── references/               # 50개 분책(각 150줄 이하, 장문 절단 방지)
├── templates/                # 워크벤치 템플릿, Vault 골격, Bot 명부, 스케줄 레시피, 영상 컴포넌트 라이브러리
├── scripts/                  # 환경 탐지, 백업, 상태 점검, 릴리스 게이트
├── docs/images/              # README 이미지
└── CHANGELOG.md              # 버전 이력과 호환성
```

---

## 서드파티 의존성과 라이선스

이 저장소는 아래 프로젝트의 코드를 **포함하지 않습니다**. 직접 설치하고 각자의 라이선스를 따르세요.

### 실행 시 필수

| 프로젝트 | 용도 | 라이선스 |
|---|---|---|
| DeepSeek Harness | 기반 런타임(데스크톱 / CLI) | 공식 릴리스 기준 |
| [DS Bot](https://github.com/Fei-Craft/DS-Bot) ≥ **0.4.12** | 멀티 Bot 플러그인(기준 0.4.12) | 공식 저장소 기준 |
| Node.js ≥ 22.19 | 스크립트와 워크벤치 런타임 | MIT |
| Python 3.11 / 3.12 | 지식 베이스 도구 체인 | PSF |
| `obsidian-cli` 1.15.1 | 명령줄로 Obsidian 제어 | Obsidian에 포함 |

### 권장 조합(선택)

| 프로젝트 | 용도 | 라이선스 | 업스트림 |
|---|---|---|---|
| `obsidian-skills`(6종 자동 설치, `obsidian-headless`는 유료 구독 필요로 제외) | Obsidian 노트, Bases, Canvas, CLI, 본문 추출과 템플릿 | **MIT** | `obsidianmd/obsidian-skills` |
| `kelip-edit` | 토크·지식 영상 편집 계획 | **MIT** | `skJack/kelip-edit` |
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
| `restic`(선택 CLI) | 로컬 자동 백업(암호화 및 오프사이트 사본은 선택) | **BSD-2-Clause** | `restic/restic` |

### 명시적으로 포함하지 않음 (명시적 동의 후 공식 출처에서 선택 설치 가능)

아래는 **하나도 포함하지 않으며** `--all` / `--only` 로도 자동 설치하지 않습니다.

- **유료 / 구독형 도구**: 유료 클라우드 동기화·게시 서비스(`obsidian-headless` 등), 유료 CLI, 종량제 API 등. 필요하면 공식 방식으로 직접 개통하고 약관을 따르세요(대리 설치 불가).
- **재배포가 금지된 스킬**: `lieflat-less-ai-tone`(**CC BY-NC 4.0**, 비상업·`shiujan` 저작자 표시; 공식: `npx skills add larashero3-dotcom/lieflat-less-ai-tone`)과 `dbskill`(자체 조항·재배포/번들 금지; 공식: `npx -y skills add dontbesilent2025/dbskill -g --all`). 이 프로젝트는 포함도 재판매도 하지 않습니다. 라이선스를 확인하고 명시적으로 동의하면 메인 봇이 `node <스킬 디렉터리>/scripts/install-skills.mjs --install-restricted <이름 또는 소스ID> --user-authorized` 로 공식 업스트림에서 본인 기기에 설치해 드릴 수 있습니다(상세: `references/16-skill-attachment-matrix.md`).

> **미포함 ≠ 비추천**: 이러한 선택 스킬은 사용자의 명시적 동의와 설치를 거쳐야 전체 기능(작성자 환경과 동일)을 경험할 수 있으며, 설치하지 않아도 기반 구축과 일상 사용에는 영향이 없습니다.

---

## XPAN MCP(선택형 추가 서비스)

> **이 프로젝트 작성자가 직접 개발·운영하는 서비스이며 서드파티 제품이 아닙니다.**
> 이 스킬의 **다른 기능은 모두 무료**이고 유료 플랜과 묶여 있지 않습니다. XPAN MCP는 완전히 선택 사항이라 **없어도 기반 전체가 동작합니다**.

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

아니요. 이 스킬 자체가 무료이고 모든 기능이 무료입니다. 모델은 로컬 CLI나 본인의 API 한도로 돌릴 수 있습니다. XPAN MCP는 선택 사항입니다.
</details>

<details>
<summary><b>NAS나 외장 하드 드라이브가 필요한가요?</b></summary>

필요하지 않습니다. 지식 베이스, 워크벤치, 자동 백업 모두 기본적으로 로컬 폴더에 저장되어 일반 컴퓨터 한 대로 복원 훈련까지 완전히 동작합니다. 나중에 외장 드라이브나 네트워크 저장소가 생기면 경로 한 줄만 바꿔 오프사이트 사본을 추가할 수 있습니다.
</details>

<details>
<summary><b>Windows에서도 되나요?</b></summary>

됩니다. 스크립트에 `.ps1` 버전이 있고 워크벤치·지식 베이스는 크로스 플랫폼입니다. 시스템 드라이브와 한글·중문 디렉터리 이름은 피하세요.
</details>

<details>
<summary><b>작성자 환경과 기능이 다른 이유는?</b></summary>

작성자 환경에는 **패키지에 포함할 수 없는** 스킬이 설치되어 있습니다(라이선스가 재배포를 금지하거나 비공개 도구에 의존). **미포함 ≠ 비추천: 이러한 선택 스킬은 사용자의 명시적 동의와 설치를 거쳐야 전체 기능(작성자 환경과 동일)을 경험할 수 있으며, 설치하지 않아도 기반 구축과 일상 사용에는 영향이 없습니다.**

이 스킬은 모든 사용자에게 동일한 기능을 제공하며 **유료 버전 잠금 해제는 없습니다**. `dbskill`·`lieflat-less-ai-tone` 은 라이선스 확인과 명시적 동의 후 `install-skills.mjs --install-restricted <이름 또는 소스ID> --user-authorized` 로 공식 업스트림에서 로컬에 설치할 수 있고, 나머지는 각 공식 채널에서 설치하세요. 영상 결과물에 실제로 영향을 주는 것은 `ffmpeg`, `yt-dlp`, 그리고 선택한 렌더링 경로(`hyperframes` 또는 `remotion`)입니다.
</details>

<details>
<summary><b>프로젝트를 망가뜨리지 않나요?</b></summary>

스크립트는 기본적으로 읽기 전용 탐지만 하고, 쓰기 전에 백업하며, 삭제는 반드시 확인합니다. 팀 규칙에 "수정 전에 읽기, 이동 전에 절대 경로 확인"이 명시되어 있습니다.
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
