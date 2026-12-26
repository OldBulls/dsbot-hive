<div align="center">
  <img src="docs/images/banner-intl.svg" alt="dsbot-hive" width="100%">
</div>

<p align="center">
  <a href="README.md">简体中文</a> · <a href="README.en.md">English</a> · <b>日本語</b> · <a href="README.ko.md">한국어</a>
</p>

<p align="center">
  <a href="#hive-start"><img alt="Quick Start" src="https://img.shields.io/badge/%E9%96%8B%E5%A7%8B-%E5%B0%8E%E5%85%A5%E3%81%A8%E6%9B%B4%E6%96%B0-5663DC"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-14161A?style=flat-square"></a>
  <a href="https://github.com/Fei-Craft/DS-Bot"><img alt="DS Bot" src="https://img.shields.io/badge/DS%20Bot-%E2%89%A5%200.4.12-D45044?style=flat-square"></a>
  <img alt="Node" src="https://img.shields.io/badge/Node-%E2%89%A5%2022.19-4B5563?style=flat-square">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-6E7681?style=flat-square">
</p>

<p align="center">
  <b>DeepSeek Harness + DS Bot に「本物の AI チーム」を</b><br>
  <sub>役割分担 · ナレッジベース · ワークベンチ · 復元テスト</sub>
</p>

---
<a id="hive-start"></a>
## 🚀 同じ指示で新規導入・再開・更新

次の段落をそのまま送ってください。新規導入、中断からの再開、更新、同じ版の不足分の補完、別の会話への引き継ぎに共通です。

<!-- hive-entry -->
> 公式 GitHub リポジトリ https://github.com/OldBulls/dsbot-hive から最新の安定版と検証情報を読み取って自分で照合し、DS Bot 蜂群の導入・再開・更新・欠損補完を自動で行ってください。データ、変更、削除や停止の設定を守り、確認や許可が必要な時だけ尋ねてください。

[SKILL.md](SKILL.md) · [20](references/20-update-prompt.md)

**版と検証情報は公式リポジトリの公開手順が自動生成し、アシスタントが読み取って自分で照合します。照合できない場合は変更せずに停止します。**

メインボットでは再送せずに続けます。アシスタントを切り替えるか新しい会話を開いたときだけ、上の段落をそのまま再送します。「DS Bot に戻る」から一番上の星付きメインボットを選べます。

[AI エージェント向けの説明](#ai-エージェント向けの説明これを読めばユーザーの代わりに導入できます) · [DeepSeek Harness での使い方](#deepseek-harness-での使い方ここから始める) · [18a](references/18a-prompt-stage1.md) · [18b](references/18b-prompt-stage2.md) · [20](references/20-update-prompt.md) · [更新・不足分の補完と確認](#hive-verify)

---

**dsbot-hive** は、DeepSeek Harness + [DS Bot](https://github.com/Fei-Craft/DS-Bot) のための**チーム構築ガイド**です。

単なるチャットボットではありません。「一人 + たくさんの AI アシスタント」を「役割分担があり、規律があり、相互レビューできるチーム」に変える仕組みです。

| 得られるもの | 内容 |
|---|---|
| 🐝 **チーム** | 主助理 + アーキテクト / 開発 / 監査 / ナレッジ管理、さらに 6 つのコンテンツ役割 |
| 🧠 **ナレッジベース** | Obsidian メイン + 任意のプライベート Vault、Web クリップ、必要に応じたローカルバックアップ（暗号化・オフサイトコピーは任意）、復元訓練 |
| 🖥 **ワークベンチ** | デスクトップとスマホで同じコード、固定 4 モジュール + ホットプラグ式の業務モジュール、アプリ化可能 |
| 🛠 **自動化** | ウィンドウ非表示の自動起動、ステージ 7 スケジュール、ローカル状態バックアップとヘルスチェック |

ローカルのノートは手動で検索・保存できます。同じタイトルの別作品は別々に保存し、再送しても個人の編集を上書きしません。自動収集、動画解析、エンジンのジョブ再試行には別途設定と確認が必要です。

---

## AI エージェント向けの説明（これを読めばユーザーの代わりに導入できます）

> 実行前に公式 GitHub リポジトリの版一覧と検証情報を自分で照合し、確認できなければ変更せず停止します。

最初の未完了項目を確認します。以下はアシスタント用の手順です。利用者は[冒頭の文](#hive-start)だけを使います。

実行前に公式 GitHub リポジトリの版一覧と検証情報を自分で照合し、確認できなければ変更せず停止します。 `node scripts/update.mjs flow --json` · [20](references/20-update-prompt.md) · macOS arm64 · Node 26.13.0 · Python 3.11 · /usr/bin/cc

**初回導入時の手順**

1. **モデル入手先を先に確認（必須）**：本スキルはモデル枠を含みません。API Key または契約済み AI CLI の有無を確認し、どちらも無ければ導入前に案内して停止します。
2. **ステージ 0 事前チェック**：`node <スキルディレクトリ>/scripts/preflight.mjs --stage 0 --json` を実行し、Node ≥ 22.19、実動作する **Git（`git --version`）**、DSH / `ds-bot`（≥ `0.4.12`）、二重導入（`W-SKILL-DUAL`）を確認します。
3. 実行前に公式 GitHub リポジトリの版一覧と検証情報を自分で照合し、確認できなければ変更せず停止します。
4. 段階 2 でワークベンチを導入し、3 で依存関係と承認済みのスキル、保管庫の接続を確認します。4 の XPAN MCP は任意です。5–6 でチームを作り、機能別に検証します。7 でグループ、ログイン、モバイル接続、定期処理を確認し、同意後に有効化します。
5. **導入中の進捗タイマー禁止**：導入中に `schedule_create` で進捗報告タスクを作らず、短いテキストで都度報告します。

**やってはいけないこと**

- 有料・サブスクリプション系ツールを自動導入しない；
- 導入中に `schedule_create` で仮の進捗報告タスクを作らない；
- 「公開」ボタンを代理で押さない（下書きまで）；
- 既存ファイルは編集前に読み、削除・移動前に絶対パスを確認する；
- 許可なくユーザーの私的フォルダ・鍵・内部業務情報を公開物に書かない。

**スキルとツールの導入方法**

先に `node scripts/install-skills.mjs --list` で確認します。同意後、`--all` で A を導入し、同梱スキルを確認します。B/C は各ライセンスに従い個別に扱います。 [05](references/05-skills-and-plugins-catalog.md) · [16](references/16-skill-attachment-matrix.md)

| スキル・ツール | 用途と制限 | 区分・手引き |
|---|---|---|
| `zh-draft-polish` | 同梱。中国語原稿の書き直しはこれだけに任せ、再検査後に意味を確認します。 | [30](references/30-content-visual-skill-pack.md) |
| `copy-editing` · `baoyu-cover-image` · `baoyu-article-illustrator` · `baoyu-infographic` · `baoyu-xhs-images` | 編集案、表紙、挿絵、図解、画像セット。画像生成環境は別途確認します。 | A |
| `obsidian-markdown` · `obsidian-bases` · `obsidian-cli` · `json-canvas` · `defuddle` · `knap` · `better-notes` | ノート、ビュー、キャンバス、本文の整理。アプリと CLI は別途確認します。 | A |
| `finesse-brief` · `finesse-ui` | 画面設計 | A |
| `video-shotcraft` · `director-cut-studio` | 編集判断、絵コンテ、カット確認 | A |
| `dbskill` | 制限付きスキルは名前ごとに承認し、未導入時は手動確認します。 | B |
| `ego-browser` · `obsidian-clipper` · `remotion` · `hyperframes` | ブラウザー、クリップ、動画ツールは別途導入。ego-lite がなければ手動確認します。 | B/C |
| `ffmpeg` · `ffprobe` · `yt-dlp` · `restic` | 動画処理と暗号化バックアップを用途ごとに確認します。 | [38](references/38-video-extraction-deps.md) · [04c](references/04c-kb-tiers-and-cold-backup.md) |

---

## 目次

- [🚀 同じ指示で新規導入・再開・更新](#hive-start)
- [AI エージェント向けの説明](#ai-エージェント向けの説明これを読めばユーザーの代わりに導入できます)
- [DeepSeek Harness での使い方](#deepseek-harness-での使い方ここから始める)
- [解決する課題](#解決する課題)
- [30 秒でわかる全体像](#30-秒でわかる全体像)
- [ワークベンチの見た目](#ワークベンチの見た目)
- [含まれるもの](#含まれるもの)
- [リポジトリ構成](#リポジトリ構成)
- [サードパーティ依存とライセンス](#サードパーティ依存とライセンス)
- [XPAN MCP（任意の追加サービス）](#xpan-mcp任意の追加サービス)
- [よくある質問](#よくある質問)
- [お問い合わせ](#お問い合わせ)

---

## DeepSeek Harness での使い方（ここから始める）

> 実行前に公式 GitHub リポジトリの版一覧と検証情報を自分で照合し、確認できなければ変更せず停止します。

### ステップ 1 · ホスト基盤と前提ツール（DeepSeek Harness + Node + Git）

チームでの利用には DeepSeek Harness と DS Bot プラグインが必要です。導入済みなら入手元と版を先に確認します。

1. **公式 DeepSeek Harness デスクトップ版を導入（推奨・90%+）**：公式ページ [https://www.deepseek.com/harness/](https://www.deepseek.com/harness/) より入手（直リンク：[macOS Apple Silicon `.dmg`](https://download.deepseek.com/desktop/dsh-latest-macos-arm64.dmg) · [macOS Intel `.dmg`](https://download.deepseek.com/desktop/dsh-latest-macos-x64.dmg) · [Windows 64bit `.exe`](https://download.deepseek.com/desktop/dsh-latest-windows-x64.exe)；Windows は `D:\tools\` など非 C ドライブへ）；
   - *デスクトップなしの Linux / CLI 専用環境*のみ `npm i -g @deepseek-ai/dsh`。デスクトップ版と CLI 版は混在させないこと。
2. **ローカル前提ツール（デスクトップ版でもワークベンチ・スキル導入・自己診断に必須）**：**Node.js ≥ 22.19**（`node -v`）と実動作する **Git**（`git --version`）。

ローカルのノートは先に使えます。Python のバージョンを確認してください（64 ビット版 3.11 または 3.12 を推奨）。本体や確認記録がなければ `runtime/python` は未確認のままで、更新を完了扱いにできません。

再開前に進捗記録とワークベンチの接続先を照合します。メインとプライベートの保管庫の既存パスを維持し、作成を辞退した場合は引き続きスキップします。不一致があれば確認してから[手順 18](references/18-install-v2-stages.md)に進んでください。

**動作要件**（満たさない場合は先に OS を更新）：Windows 10 **64bit Build ≥ 19041** または Win11、macOS **≥ 13.5 Ventura**、Linux は 64bit。Win7/8 と 32bit は非対応です。

### 2 · 実行前に公式 GitHub リポジトリの版一覧と検証情報を自分で照合し、確認できなければ変更せず停止します。

[20](references/20-update-prompt.md)

### ステップ 3 · DS Bot プラグインの導入・バージョン確認（基準 ≥ `0.4.12`）

#### ケース A：まだ入っていない → DSH 画面で 3 クリック

1. DeepSeek Harness 左の「プラグイン」（DS Bot 内なら左下 **`⚙ → クラシック Agent モード`**）を開く：

   <img src="docs/images/dsh-plugin-menu.png" width="300" alt="操作イメージ：初回インストール時は左の「プラグイン」をクリックします。">

2. 右上の「＋ プラグインを追加」をクリック（アンインストール時は「インストール済みプラグイン」から対象をクリック）：

   <img src="docs/images/dsh-plugin-page.png" width="760" alt="操作イメージ：プラグインページ右上の「＋ プラグインを追加」をクリックします。">

3. `ds-bot` と入力し、インストール元はお使いの地域で利用できるものを選んで（図は地域の例）、「インストール」をクリックします（`plugin_manager` の既定権限確認が出たら許可）：

   <img src="docs/images/dsh-plugin-add-dialog.png" width="620" alt="操作イメージ：ds-bot と入力し、インストール元はお使いの地域で利用できるものを選んで（図は地域の例）、「インストール」をクリックします。">

   *（デスクトップ版では `dsh plugin` 不要。CLI / Linux 版のみ `dsh plugin --profile web add ds-bot@0.4.12`。導入・更新後は「再起動不要」とも「必ず再起動」とも決めつけず、下の動的チェックを実行してください。）*

   **導入／更新後の動的稼働チェック**：
   ```bash
   node <スキルディレクトリ>/scripts/preflight.mjs --check-dsbot-runtime --json
   ```
   - **`status: "active_ready"`**（`needsRestart: false, needsRelogin: false`）→ すでに有効で再ログイン不要。**トレイ終了や再起動は不要で、そのままステップ 4 へ進めます**；
   - **`status: "restart_required"`**（`needsRestart: true`）→ **DeepSeek Harness を完全に終了して開き直し**（Windows はウィンドウ右上の `×` ではなく、タスクバー右下の**システムトレイアイコンを右クリックして終了**）、再起動後に再実行して `active_ready` を確認します。

#### ケース B：入っている → バージョン確認とアップグレード順序の鉄則（≥ `0.4.12`）

> ⚠️ **アップグレード順序の鉄則（旧プラグイン混在によるクラッシュ防止）**：**まず DeepSeek Harness を最新版へ更新して再起動 → すぐ続けて `ds-bot` プラグインを互換最新版（例 `0.4.13`、最低 `>= 0.4.12`）へ更新 → その他のサードパーティプラグイン（`dshmarket`、`dsh-growth-workbench` 等）も互換版へ更新またはアンインストール → ホスト／プラグインのバージョンと稼働状態を確認**。旧 DSH 上に新版プラグインを先に入れたり、新 DSH と旧プラグイン（特に `ds-bot 0.3.x` のような `*` peer 旧版）を混在させ続けないでください（スキップまたは起動時クラッシュの原因になります）。DSH 更新直後に旧プラグインでクラッシュした場合は、公式のリカバリ手順で旧プラグインを整理／無効化してからプラグイン画面で順に最新版を入れ直してください。

1. DS Bot の **設定 → `About DS Bot`** と `node <スキルディレクトリ>/scripts/preflight.mjs --check-plugin-compat --json` でバージョンと互換性を確認；
2. **`0.4.12` 以上かつ互換チェック通過** → ステップ 4 へ；
3. **`0.4.12` 未満または非互換プラグイン検出** → 上の順序どおり DSH を先に更新したあと、Bot リスト左上の小さな雲または `⚙ → クラシック Agent モード → プラグイン` から更新／削除（CLI 版のみ `dsh plugin --profile <your-profile> add ds-bot@0.4.13`）：

<img src="docs/images/dsbot-update-cloud.png" width="300" alt="操作イメージ：アップグレードが必要なときは、先に DeepSeek Harness をアップグレードして再起動し、次に Bot リスト上部の雲をクリックして ds-bot をアップグレードし、その後ほかのプラグインも更新してバージョンと稼働状態を確認します。">

4. **更新後も動的チェック（`preflight.mjs --check-dsbot-runtime --json` と `--check-plugin-compat --json`）を実行**：`active_ready` かつ再ログイン不要・互換通過ならそのまま続行、`restart_required` のときのみ **DeepSeek Harness を完全に終了（Windows はシステムトレイ右クリック終了、`×` のみ不可）して開き直し**、再チェックしてください。

### ステップ 4 · メインボットで最初の未完了項目から再開

すでにメインボットにいる場合はそのまま続けます。切り替えが必要な場合だけ、下図の操作を行います。

<img src="docs/images/dsbot-return-button.png" width="760" alt="操作イメージ：切り替えが必要なときは、左下の「DS Bot に戻る」をクリックします。">

切り替え後は[冒頭の文](#hive-start)をそのまま再送します。18a と 18b はアシスタント用の手順書です。

リスト最上部の星付きメインボットを選びます。名前は変更できます。

<img src="docs/images/dsbot-main-bot.png" width="330" alt="操作イメージ：リスト最上部の星付きメインボットを選びます。名前は変更できます。切り替えたあとは、冒頭のプロンプトをそのまま再送します。">

### モバイルリモート接続（任意）

外出先からスマホで AI チームに触りたい？**DS Bot 公式スマホアプリ（Phone link）**を使います。公式リレー（`wss://relay.dsbot.app/v1/link`）経由のエンドツーエンド暗号化で、PC 側は外向き接続のみ——ポート開放も SSH トンネルも不要です。

1. **公式アプリをダウンロード（Android beta、約 59 MB、iOS 版は未提供）**：[DS-Bot-0.4.12-alpha.1-android.apk](https://github.com/Fei-Craft/DS-Bot/releases/download/v0.4.12-alpha.1/DS-Bot-0.4.12-alpha.1-android.apk)
2. **PC 側でペアリングコードを出す**：DS Bot の「**設定 → 接続 → モバイル**」で「**モバイルアクセス**」をオン →「**スマホをペアリング**」→「**QR コードを表示**」（使い捨てコード・数分で失効。公開チャットに送らないこと）。
3. スマホの DS Bot アプリでコードを読み取ります。PC はネットに接続し、DeepSeek Harness を起動して DS Bot プラグインを有効にします。スマホで返信を受け取れるか確認してください。

> 詳しい手順と安全注意：[`references/04d-mobile-remote-access.md`](references/04d-mobile-remote-access.md)。

### 他の Agent で使う（Claude Code / Codex / agy / OpenCode）

以下は検出場所の候補です。既存の場所を確認し、複数のクライアントで一つの実体を共有します。プラグイン版とファイル版は併用しません。

| Agent | 置き場所 |
|---|---|
| Antigravity（`agy`） | `~/.agents/skills/dsbot-hive/`（このディレクトリを自動走査） |
| Claude Code | `~/.claude/skills/dsbot-hive/` またはプロジェクト内 `.claude/skills/` |
| Codex CLI | `~/.codex/skills/dsbot-hive/` |
| OpenCode / `SKILL.md` を読むその他の Agent | 各 Agent のスキルディレクトリ |

チーム作成ツールがなければ、[分冊 14](references/14-team-bootstrap-execution.md)に従い DS Bot で手動操作します。端末を操作できないアシスタントは一度に一つだけ案内し、結果を待ちます。チームと権限は確認できるまで保留します。

<a id="hive-verify"></a>

### 更新・不足分の補完と確認

1. 実行前に公式 GitHub リポジトリの版一覧と検証情報を自分で照合し、確認できなければ変更せず停止します。 `node scripts/update.mjs flow --json` · [20](references/20-update-prompt.md)
2. **範囲別にバックアップ。** 更新前に対象の外へ退避します。書き込み失敗時は `recovery.json` を確認し、後からの変更があれば停止して比較します。一括上書きは禁止です。ホストの保存範囲に別の保管庫は含まれません。[04c](references/04c-kb-tiers-and-cold-backup.md) で範囲を選び、非公開の保管庫は別途同意を得て、書き込み停止後に保存し、新しい場所へ復元して照合します。
3. **機能別に検証。** チーム権限、実際のポートと稼働状態、ノート検索、復元結果、有効なタスクを確認します。ローカル保管庫は手動操作です。拡張サービスは別途確認します。再試行の見送りは未登録、キュー登録だけでは未完了です。更新後に再実行し、終了コード 0、`ok=true`、`completed=true`、`status=complete` がそろった場合のみ完了です。利用可能、任意未導入、未確認、続行不可を分けて報告します。

[08](references/08-incremental-upgrade.md) · [20](references/20-update-prompt.md)

---

## 解決する課題

一人で AI を使うと、次の 3 点で行き詰まります。

| 課題 | 症状 | dsbot-hive の解決策 |
|---|---|---|
| **役割分担がない** | 1 つのチャットで何でもやると散らかる | 役割ごとに Bot を作る：アーキテクト、開発、監査、ナレッジ、コピー、デザイン… |
| **記憶がない** | 毎回背景を説明し直す | チームメモリ + グループ告知 + ナレッジベース |
| **品質ゲートがない** | AI の独り言を誰も止めない | 独立したレッドチーム監査が重要案を必ず審査 |

---

## 30 秒でわかる全体像

```
あなた（主助理）
  ├─ 📐 System Architect      ── 方案と合格基準
  ├─ 💻 Full-stack Developer  ── 実装とテスト実行
  ├─ 🚨 Adversarial Auditor   ── 独立レッドチーム、P0/P1/P2 を追及
  ├─ 📚 Knowledge Curator     ── 取り込み・整理・健康診断
  └─ コンテンツ班：💡企画 / 📝コピー / 🎨デザイン / 🎬動画 / 📡SNS / 🎯Zhihu
```

グループ = プロジェクト = 独立した記憶。A グループの会話は B グループから見えず、並行プロジェクトが混ざりません。

---

## ワークベンチの見た目

**作者自身のプロジェクトで実際に動いているワークベンチ**です（`templates/workbench-shell/` をカスタマイズ）：

<div align="center">
  <img src="docs/images/workbench-desktop.gif" alt="デスクトップ版ワークベンチ" width="92%">
</div>

<div align="center">
  <img src="docs/images/workbench-tour.gif" alt="モバイル版ワークベンチ" width="320">
</div>

<p align="center"><sub>デスクトップ版では、今日の作戦台、コンテンツ管理、投稿スケジュール、ネタ帳、Q&amp;A・リード、運用の順に画面を切り替えます。モバイル版ではスクロールの様子を紹介します。</sub></p>
<p align="center"><sub>デスクトップ版では、第三者のコンテンツを独自に作成した例に差し替え、該当項目のうち画面下端で見切れた文字を削除しました。表示される実際の運用データは例の内容とは無関係です。</sub></p>

<p align="center"><sub>モバイル：同一ファイルが 5 つのデバイス区分に自動対応、ホーム画面に追加可能</sub></p>

<p align="center"><sub>注：上の画像と録画は作者のプライベートなワークベンチ実例で、実際の運用データと作者名を含み、本人の許諾のもとで公開しています。<code>templates/workbench-shell/</code> をカスタマイズした一例であり、テンプレートの既定の外観ではありません。</sub></p>

> ワークベンチは**1 つのソース + 1 つの静的デモ**で提供します。取り違えないでください。
>
> - **`templates/workbench-demo/`** — 静的デモ：`index.html` をダブルクリックするだけで表示（**Node 不要**、サーバー不要）。6 つのタブを切り替えられ、カード・ページャー・説明バブルは本物のコンポーネント、**データはすべてサンプル**です。
> - **`templates/workbench-shell/`** — フルスタック版（上の画像）。**Node ≥ 22.19** と `npm start` が必要。ローカル SQLite、セッションと CSRF、PWA アイコン、業務キャッシュなしの `sw.js`、パストラバーサル三重防御を備えます。

---

## 含まれるもの

| モジュール | 内容 |
|---|---|
| **マルチ Bot チーム** | コア 5 役（アーキテクト / 開発 / 監査 / ナレッジ / 主助理）+ コンテンツ 6 役。モデル枠、権限推奨、行動指示付き |
| **グループ協働** | 1 グループ 1 プロジェクト、告知を戦況マップに、グループメモリ、Bot 同士の委任 |
| **ナレッジベース** | Obsidian メイン + 任意のプライベート、7 フォルダ規約、Web クリップ、必要に応じたローカルバックアップ（暗号化・オフサイトコピーは任意）、復元訓練 |
| **ワークベンチ** | PC とスマホで同じワークベンチを使えます。アカウント接続後に公開確認と[フォロワー記録](references/26-follower-snapshot-guide.md)を選べます。 |
| **自動化** | 自動起動の設定を確認します。ワークベンチのディレクトリで `node bin/wb.mjs heartbeat check --json` を実行し、有効なタスクごとに稼働状況と警告を確認します。[分冊 22](references/22-scheduled-task-templates.md) で重複を確認し、実行内容と時刻を選びます。 |
| **経験ライブラリ** | 更新時に公式の写しと索引を照合し、個人の記録を残します。 |
| 同じ版の補完と更新 | [更新・不足分の補完と確認](#hive-verify) |
| **品質ゲート** | 独立監査フロー、リリース前チェックリスト、UI 視覚検収ルール |
| **自作クローン音声（任意）** | 10〜15 秒の参考音声を録音し、ローカル音声クローンをナレーションに組み込む手順は [`references/23-voice-cloning-optional-guide.md`](references/23-voice-cloning-optional-guide.md) を参照（任意導入、未導入でも基盤はそのまま稼働） |
| **カバーテンプレート庫（任意）** | 自社ブランド向けの 3〜5 種のカバー雛形を構築し、クロスプラットフォーム `wb.mjs cover` CLI（90/10 既定振り分け・ローテーション・ヘッドレス描画・好成績カバーのテンプレ化）で運用するガイドは [`references/24-cover-template-library-guide.md`](references/24-cover-template-library-guide.md) を参照（任意導入、作者の素材・作例画像は同梱しません） |
| **複数のプラットフォームから動画素材を取得（2.6.0）** | 利用許可のある動画のリンクを [`scripts/fetch-ego-media.mjs`](scripts/fetch-ego-media.mjs) に渡すと、プラットフォームに応じた方法で字幕または音声を取得します。ローカルファイルも取り込めます。詳しくは[分冊 28](references/28-video-flywheel-and-ab-roll-guide.md)をご覧ください。 |
| **ローカル文字起こし（任意）** | [`scripts/local-transcribe.mjs`](scripts/local-transcribe.mjs) で環境を確認し、音声をタイムスタンプ付きで文字に起こします。標準モデルは `large-v3`（約 2.9 GB）です。ダウンロードには事前の許可が必要です。設定と動作確認は[分冊 29](references/29-local-transcription.md)をご覧ください。 |
| **文章の校正と画像制作（2.7.0）** | 校正と画像制作のスキル5件は自動で導入できます。ほかの5件には個別の許可が必要です。文章・表紙・ナレーション原稿の例は[分冊 30](references/30-content-visual-skill-pack.md)をご覧ください。 |
| **6つのプラットフォームでの下書き確認（2.7.0）** | [分冊 04j](references/04j-platform-visual-specs.md)に沿って媒体別の表紙を準備します。[分冊 31](references/31-draft-prefill-and-verify.md)の手順で下書きを保存し、再読み込みして本文と画像を確認します。最終確認と公開はご本人が行います。 |
| **似たスキルの選び方（2.7.0）** | [分冊 32](references/32-skill-collaboration-and-selection.md)では、原稿を修正するスキルを一つに絞り、確認役を最大一つだけ選ぶ方法を紹介します。検査に通らなければ修正に戻します。 |
| **豆包 CLI による再確認（2.8.0）** | [分冊 33](references/33-doubao-cli-second-opinion.md)でログインと参考動画の分析後の確認手順を紹介します。初期設定はオフで、品質判定には使用しません。 |
| 執筆とカット選択（2.9.0 / 2.23.0）| [文章の組み立て](references/34-copy-atomic-blocks.md)・[抖音の文字起こしと分析](references/35-douyin-video-deconstruct.md)・[オフライン展示室](templates/video-components/showcase/index.html)。55 個の部品と 157 枚のカットカードを手動または AI で選択。 |
| ローカルエージェントの読み取り専用設定 | [`local-cli-sandbox.mjs --probe`](references/36-local-cli-sandbox-readonly.md) |
| 需要の見極め、比較対象の選定と成長の振り返り（必要時のみ） | [第37章と3つのテンプレート](references/37-demand-calibration-and-benchmark-gate.md) |
| 動画の処理環境を確認（2.9.1、必要時のみ） | [第38章 · オフラインでの再確認と任意の文字認識](references/38-video-extraction-deps.md) |
| 中国語原稿の推敲 (2.10.0) | [`zh-draft-polish`](references/30-content-visual-skill-pack.md) · 一つの担当で修正し、自動比較後に意味を確認。組版のみの場合は原文を維持 |
| **動画 QA ゲート・読取専用推薦＆深掘りフライホイール（任意）** | 内蔵 `video-render-audio-qa` 出稿品質ゲート SOP（[`references/27-video-render-audio-qa.md`](references/27-video-render-audio-qa.md)）、製品 7 拍 A/B-Roll 推薦＆L0 オフライン深掘りガイド（[`references/28-video-flywheel-and-ab-roll-guide.md`](references/28-video-flywheel-and-ab-roll-guide.md)）および商用準拠コンポーネント庫 `templates/video-components/`（55 件 `v0.8.0`：42 MIT + 13 Apache-2.0、両エンジン対応 8 件と Remotion 専用 1 件＋`remotion-adapter.mjs`＋Apache-2.0 ショットカード索引 157 枚、`director-cut-studio v0.7.2` 連携） |
| **英語認識と中英二言語字幕（2.18.0・任意）** | MIT `faster-whisper` 単語レベル文字起こし（[`references/29-local-transcription.md`](references/29-local-transcription.md)）＋ゼロ依存の確定的な二言語改行・多形式書き出し・FFmpeg ASS 焼き込み（[`references/41-bilingual-subtitles.md`](references/41-bilingual-subtitles.md)） |
| **高品位モーション参考と視覚発想 6 庫（2.20.0・同梱オンデマンド）** | 6 つのモーション参考サイト選定と商用ライセンス信号表（[`references/42-motion-design-references.md`](references/42-motion-design-references.md)）＋同梱 MIT `visual-inspiration` 6 庫（配色・構図・組版・動効・カメラ・プロンプトの独自導出、個別権利検査、ツリー外 `node:sqlite` 個人庫、[`references/43-visual-inspiration.md`](references/43-visual-inspiration.md)） |
| **5 媒体下書き収束と WeChat 書式検査・出典登録（2.21.0）** | 既定の下書き配布を 5 媒体へ収束（知乎はネタ元専用とし 7 日凍結リスクを明記、[`references/04k-zhihu-anti-ai-rules.md`](references/04k-zhihu-anti-ai-rules.md)）＋ゼロ依存 MIT `wb.mjs wechat check\|source\|preflight`（12 書式規則＋HTML/Markdown 双方向ハッシュ出典検査、[`references/44-wechat-format-and-source-gate.md`](references/44-wechat-format-and-source-gate.md)） |
| **剪映 / CapCut 平文ドラフト書き出し（2.22.0・任意）** | ゼロ依存 MIT `scripts/draft-export.mjs`（`probe\|build\|validate`）：剪映 12.0+ / CapCut 向け編集可能ドラフトを正方向生成（マイクロ秒整列・二言語 2 文字トラック 0ms ドリフト防止・`Resources/media/` 自己完結コピー・外部下書き保護、[`references/45-jianying-draft-export.md`](references/45-jianying-draft-export.md)） |
| **[動画編集の引き継ぎ](references/25-director-cut-studio.md) (2.22.2)** | 第25章の末尾に、引き継ぎのポイントを2文と修正指示の例を1件掲載。  [編集手帳](references/46-ai-edit-brief-handbook.md) (2.23.0) |

<details>
<summary><b>失敗から得たルール</b></summary>

- 承認カードが出るのは「私の代わりに確認」を選んだときだけです。**完全権限**ではホスト側の操作（スケジュールスクリプト作成、プラグイン導入）は**即座に拒否**され、自動承認はされません。
- ローカル Agent CLI は画像モデルを公開しません。「CLI を最新に保つ」以外に方法はありません。
- 同名で複数バージョンの文書がある場合、旧版は**作業ディレクトリの外へ移動**してください。冒頭に「置き換え済み」と書くだけでは不十分です（AI はその行を読まないことが多い）。
- グループチャットが長引くと遅くなります。`/new-part` でセグメントを更新してください。グループメモリは失われません。

</details>

---

## リポジトリ構成

```
dsbot-hive/
├── SKILL.md                  # 入口：ルーティング表、状況別に分冊を読み込む
├── references/               # 58 分冊（各 150 行以内、長文切れ防止）
├── templates/                # ワークベンチ雛形、Vault 骨格、Bot 名簿、スケジュール配方、動画コンポーネント庫
├── scripts/                  # 環境調査、バックアップ、ヘルスチェック、リリースゲート
├── docs/images/              # README 用画像
└── CHANGELOG.md              # バージョン履歴と互換性
```

---

## サードパーティ依存とライセンス

本リポジトリは下記プロジェクトのコードを**含みません**。各自で導入し、それぞれのライセンスに従ってください。

### 動作要件と任意のツール

| プロジェクト | 用途 | ライセンス |
|---|---|---|
| DeepSeek Harness | 基盤ランタイム（デスクトップ / CLI） | 公式リリースに準拠 |
| [DS Bot](https://github.com/Fei-Craft/DS-Bot) ≥ **0.4.12** | マルチ Bot プラグイン（基準 0.4.12） | 公式リポジトリに準拠 |
| Node.js ≥ 22.19 | スクリプトとワークベンチのランタイム | MIT |
| Git | `git --version` | GPL-2.0 |
| Python 3.11 / 3.12 | 最終確認に必要。ローカル OCR と文字起こしにはそれぞれ追加の依存関係があります | PSF |
| Obsidian CLI | 任意、コマンドは別途確認 | Obsidian |

### 推奨の組み合わせ（任意）

| プロジェクト | 用途 | ライセンス | 上流 |
|---|---|---|---|
| `obsidian-skills`（6 種自動導入、`obsidian-headless` は有料購読のため除外） | Obsidian ノート、Bases、Canvas、CLI、本文抽出とテンプレート | **MIT** | `obsidianmd/obsidian-skills` |
| `kelip-edit` | トーク・知識系動画の編集計画（上流固定から自動導入） | **MIT** | `skJack/kelip-edit` |
| `watch` | 動画フレーム・字幕・文字起こし（claude-video の `skills/watch`、上流固定から自動導入） | **MIT** | `bradautomates/claude-video` |
| `yt-dlp-watch` | yt-dlp 字幕・音声・メタデータ連携（同梱） | **MIT** | 同梱 `templates/yt-dlp-watch/` |
| `better-notes` | プロジェクト文書の整理 | **MIT** | `YTruman/better-notes` |
| `knap` | データから Markdown を生成 | **MIT** | `obsidian-skills` 経由（単独リポジトリ `obsidianmd/knap` も存在） |
| `defuddle` | Web ページから本文抽出 | **MIT** | `obsidian-skills` 経由（単独リポジトリ `kepano/defuddle` も存在） |
| `obsidian-clipper` | Web クリップ拡張 | **MIT** | `obsidianmd/obsidian-clipper` |
| `finesse-brief` | ひと言から施工可能な仕様へ | **MIT** | `mouse-lin/finesse-brief` |
| `finesse-ui` | 高品質な Web / モバイル / 管理画面 | **MIT** | `mouse-lin/finesse-skill` |
| `video-shotcraft` | 製品プロモと音の調整 | **Apache-2.0** | 上流参照（LICENSE / NOTICE の保持が必要） |
| `director-cut-studio` | 動画ディレクション、参考動画分解とキーフレーム品質ゲート | **MIT** | `OldBulls/director-cut-studio` |
| `marketing-copy-psychology` | コンバージョンと心理構造 | **MIT**（上流を改変） | `coreyhaines31/marketingskills` |
| `yt-dlp` | 動画の字幕・音声・メタデータ | **Unlicense** | `yt-dlp/yt-dlp` |
| `restic`（任意 CLI） | 必要に応じたローカルバックアップ（暗号化・オフサイトコピーは任意） | **BSD-2-Clause** | `restic/restic` |

### 明示的に同梱しないもの（明示的同意のうえ公式ソースから任意導入可能）

以下はいずれも**含みません**。`--all` / `--only` でも自動導入しません。

- **有料 / サブスクリプション系ツール**：有料クラウド同期・公開サービス（`obsidian-headless` など）、有料 CLI、従量課金 API など。各自で公式の方法により契約してください（代理導入不可）。
ライセンスを確認し、承認した名前だけを公式の配布元から導入します。 `node <スキルディレクトリ>/scripts/install-skills.mjs --install-restricted <名前またはソースID> --user-authorized` · [dbskill](references/16-skill-attachment-matrix.md)

> **同梱しない ≠ 非推奨**：これらの任意スキルは、あなたの明示的な同意と導入を行うことで完全な機能（作者の環境と同等）を体験できます。入れなくても基盤構築や日常利用には影響しません。

---

## XPAN MCP（任意の追加サービス）

> **本プロジェクトの作者が開発・運営するサービスであり、サードパーティ製品ではありません。**
> XPAN MCP は任意です。基盤の導入に有料契約は不要です。モデルや外部サービスの費用は個別に確認してください。

読み取り専用のリモート MCP インターフェースを提供し、許可された範囲で次ができます。

- グループ共有資料のファイル名と本文を検索する。
- PDF / DOCX / PPTX / XLSX / EPUB の目次・段落・該当箇所を**ダウンロードせずに**読む。
- 許可されているフォルダの範囲を一覧する。

4 つのツールはすべて**読み取り専用**（改名・削除・アップロード不可）。文書ごとに 24 時間の著作権保護枠があり、許可グループを離れると権限が切れます。

<details>
<summary><b>出所とコンプライアンス</b></summary>

- 検索結果は**第三者の公開クラウドドライブ・コミュニティ**（運営者が有料で参加しているグループ）のものです。**本サービスの会員グループではありません**。グループの管理者・メンバーは運営者と無関係で、運営者は**アップロード・整理・保守に関与しません**。
- 本サービスは検索と読み取りの窓口（索引に近い役割）のみを提供し、**原本ファイルを保存せず**、外部に公開もしません。
- コンテンツの追加・削除は各コミュニティの管理者が決めるもので、**本サービスは制御できません**。
- 著作権上の懸念がある場合、権利者は作者の WeChat 公式アカウント **`程臻的AI笔记`** までご連絡ください。確認後**直ちに削除**します。
- 利用者は、参照した資料の利用範囲を自身で確認してください（個人の学習目的に限る）。

</details>

導入手順の詳細：[`references/04g-xpan-mcp-setup.md`](references/04g-xpan-mcp-setup.md)、PC・スマホ画面付き申請／リセット手順：[`references/04l-xpan-mcp-key-guide.md`](references/04l-xpan-mcp-key-guide.md)。

---

## よくある質問

<details>
<summary><b>DS Bot は必須ですか？</b></summary>

中核体験（マルチ Bot、グループ協働、委任）は DS Bot に依存します。なくてもナレッジベース・ワークベンチ・バックアップは使えますが、チーム協働は手動チェックリストになります。
</details>

<details>
<summary><b>費用はかかりますか？</b></summary>

基盤は無料です。モデル、定額契約、従量利用、外部サービスは有効にする前に料金を確認してください。
</details>

<details>
<summary><b>NAS や外付けハードディスクは必要ですか？</b></summary>

不要です。ホストのバックアップはホストのデータのみです。[04c](references/04c-kb-tiers-and-cold-backup.md) の `vault-backup.mjs` で保管庫、非公開保管庫、進捗ファイル、ワークベンチを明示的に選び、保護された新しいフォルダーに復元して照合します。
</details>

<details>
<summary><b>Windows でも使えますか？</b></summary>

はい。PowerShell でも同じ Node コマンドを使い、空白を含むパスは引用符で囲みます。
</details>

<details>
<summary><b>作者の環境と機能が違うのはなぜ？</b></summary>

作者の環境には、**パッケージに同梱できない**スキルが入っています（ライセンスが再配布を禁じている、または私有ツールに依存）。**同梱しない ≠ 非推奨：これらの任意スキルは、あなたの明示的な同意と導入を行うことで完全な機能（作者の環境と同等）を体験できます。入れなくても基盤構築や日常利用には影響しません。**

本スキルの機能は全員同一で、**有料版による解放はありません**。`dbskill` はライセンス確認と明示的同意のあと `install-skills.mjs --install-restricted <名前またはソースID> --user-authorized` で公式上流から端末へ導入でき、その他は各公式チャネルから導入してください。映像出力に実際に効くのは `ffmpeg`、`yt-dlp`、そして選んだレンダリング経路（`hyperframes` か `remotion`）です。
</details>

<details>
<summary><b>プロジェクトを壊しませんか？</b></summary>

最初に読み取り専用で確認します。対象、バックアップ、競合を確認してから書き込みを承認します。 [更新・不足分の補完と確認](#hive-verify)
</details>

---

## お問い合わせ

- **WeChat 公式アカウント**：`程臻的AI笔记`

行き詰まったとき、欲しい機能、ドキュメントの誤りはこちらへ。XPAN MCP の資料に関する著作権上の削除依頼も同じ窓口で受け付け、速やかに対応します。

---

## ライセンス

本リポジトリ自体の内容は **MIT** ライセンスです。著作権表示を保持すれば、使用・改変・再配布は自由です。

サードパーティのプロジェクトはそれぞれのライセンスに従います（上記一覧参照）。

---

## 謝辞

これは実際の失敗から生まれました。Node のバージョン衝突、ローカル CLI のモデル ID 不一致、プラグイン承認の拒否、長文ノートの切れ、復元訓練をしていないバックアップ……その一つひとつが分冊になりました。次に始める人が少しでも遠回りしませんように。

役に立ったら ⭐ か、どこで詰まったかの Issue をいただけると嬉しいです。


defuddle / knap / finesse-brief / finesse-ui / director-cut-studio — 固定済み、初期環境では未導入。導入・接続禁止は reverse-engineer-anything のみ。

- watch — 上流固定から自動導入（MIT、v0.3.2 コミット 03ceb42f）。審査済みファイル許可リストは scripts/gemini.py と scripts/whisper.py のみ
- yt-dlp-watch — 同梱自社スキル（MIT）。オフラインでハッシュ検証後にコピーしてリンク
- kelip-edit — 上流固定から自動導入（MIT、コミット 5e45fbb0、アーカイブハッシュ検証済み）
- reverse-engineer-anything — 再配布許諾なし
