<div align="center">
  <img src="docs/images/banner-intl.svg" alt="dsbot-hive" width="100%">
</div>

<p align="center">
  <a href="README.md">简体中文</a> · <a href="README.en.md">English</a> · <b>日本語</b> · <a href="README.ko.md">한국어</a>
</p>

<p align="center">
  <a href="#deepseek-harness-での使い方ここから始める"><img alt="Quick Start" src="https://img.shields.io/badge/%E3%82%AF%E3%82%A4%E3%83%83%E3%82%AF%E3%82%B9%E3%82%BF%E3%83%BC%E3%83%88-3%E3%82%B9%E3%83%86%E3%83%83%E3%83%97-5663DC?style=flat-square"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-14161A?style=flat-square"></a>
  <a href="https://github.com/Fei-Craft/DS-Bot"><img alt="DS Bot" src="https://img.shields.io/badge/DS%20Bot-%E2%89%A5%200.4.12-D45044?style=flat-square"></a>
  <img alt="Node" src="https://img.shields.io/badge/Node-%E2%89%A5%2022.19-4B5563?style=flat-square">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-6E7681?style=flat-square">
</p>

<p align="center">
  <b>DeepSeek Harness + DS Bot に「本物の AI チーム」を</b><br>
  <sub>マルチ Bot の役割分担 · ナレッジベース · ワークベンチ · 自動バックアップとヘルスチェック — ひと言でセットアップ</sub>
</p>

---

## 🚀 ひと言インストール（エージェントに貼るだけ）

次の一文をそのまま AI に送ってください——DeepSeek Harness / Claude Code / Codex / agy のどれでも動きます。

> **AI チームの基盤を入れて（または更新して）：https://github.com/OldBulls/dsbot-hive をあなたのスキルディレクトリに入れて、README / SKILL.md に沿って順に設定して。まず環境を確認し（旧版が入っていれば入れ直さず増分アップグレードで）、次にどのオプション機能が欲しいか聞いて、最後にマルチ Bot チームを組み立てて。**

自動でやること：スキル導入 → DS Bot のバージョン確認（0.4.12 未満なら先に更新）→ オプション機能の確認 → Bot とグループの作成 → 検収チェックリストの提示 → いま何ができるかの説明。

> 2.0 の 2 段階ガイドプロンプト（事前チェック・自己修復・引き継ぎカード付き）は [`references/18a-prompt-stage1.md`](references/18a-prompt-stage1.md) をそのままコピーして使えます。手動で読む場合は [AI エージェント向けの説明](#ai-エージェント向けの説明これを読めばユーザーの代わりに導入できます) または [DeepSeek Harness での使い方](#deepseek-harness-での使い方ここから始める) へ。

---

**dsbot-hive** は、DeepSeek Harness + [DS Bot](https://github.com/Fei-Craft/DS-Bot) のための**チーム構築ガイド**です。

単なるチャットボットではありません。「一人 + たくさんの AI アシスタント」を「役割分担があり、規律があり、相互レビューできるチーム」に変える仕組みです。

| 得られるもの | 内容 |
|---|---|
| 🐝 **チーム** | 主助理 + アーキテクト / 開発 / 監査 / ナレッジ管理、さらに 6 つのコンテンツ役割 |
| 🧠 **ナレッジベース** | Obsidian メイン + プライベート Vault、Web クリップ、ローカル自動バックアップ（暗号化・オフサイトコピーは任意）、復元訓練 |
| 🖥 **ワークベンチ** | デスクトップとスマホで同じコード、固定 4 モジュール + ホットプラグ式の業務モジュール、アプリ化可能 |
| 🛠 **自動化** | ウィンドウ非表示の自動起動、ステージ 7 スケジュール、ローカル状態バックアップとヘルスチェック |

---

## AI エージェント向けの説明（これを読めばユーザーの代わりに導入できます）

> この節は**この README を読んでいる AI** に向けたものです。ユーザーはリポジトリの URL を貼っただけかもしれません。あなたから主体的に基盤を立ち上げてください。

**あなたのタスク**：順番に基盤を導入し、**ユーザーが判断すべきところでだけ**手を止める。

**ステップ 0（先に分岐）**：`~/.dsbot-hive/state.json` と `<ワークベンチディレクトリ>/.workbench/installed.json` を確認。**どちらかがあれば既存インストール**：最初から入れ直さず増分アップグレードへ（`node scripts/update.mjs check --json`、`references/20-update-prompt.md` / `references/08-incremental-upgrade.md`）。どちらも無い場合だけ下の 1–7 を実行。

**手順（2.0 単一路線 `references/18-install-v2-stages.md` に準拠）**

1. **モデル入手先を先に確認（必須）**：本スキルはモデル枠を含みません。API Key または契約済み AI CLI の有無を確認し、どちらも無ければ導入前に案内して停止します。
2. **ステージ 0 事前チェック**：`node <スキルディレクトリ>/scripts/preflight.mjs --stage 0 --json` を実行し、Node ≥ 22.19、実動作する **Git（`git --version`）**、DSH / `ds-bot`（≥ `0.4.12`）、二重導入（`W-SKILL-DUAL`）を確認します。
3. **単一順序で導入**：① ホスト（DeepSeek Harness デスクトップ版 + Node ≥ 22.19 + Git）→ ② `dsbot-hive`（ファイルシステムか DSH プラグインの**どちらか一方**）→ ③ DSH UI から `ds-bot` プラグイン導入／更新後、`node <スキルディレクトリ>/scripts/preflight.mjs --check-dsbot-runtime --json` で**動的に稼働状態を確認**（`active_ready` かつ再ログイン不要ならトレイ終了や再起動なしで続行、`restart_required` の場合のみ Windows のシステムトレイ右クリック終了を含め完全に終了して再起動後に再確認）→ ④ メインボットでステージ 2–7。
4. **後置項目の徹底**：ワークベンチ（ステージ 2）→ 依存ツール・スキル導入 + `scripts/init-kb-vault.mjs --bind-workbench` で Obsidian 7+1 構成と私密 Vault を一括初期化＆連携（ステージ 3）→ 任意 XPAN MCP（URL 先・`request_secret` 後、ステージ 4）→ チーム構築と 14 項目検収（ステージ 5–6）→ **最後にステージ 7**（スマホ連携、Bot 経由 ego-lite QR ログインで ID 自動取得、任意公開検出、初グループ、日次スケジュール `references/22`）。
5. **導入中の進捗タイマー禁止**：導入中に `schedule_create` で進捗報告タスクを作らず、短いテキストで都度報告します。

**やってはいけないこと**

- 有料・サブスクリプション系ツールを自動導入しない；
- 導入中に `schedule_create` で仮の進捗報告タスクを作らない；
- 「公開」ボタンを代理で押さない（下書きまで）；
- 既存ファイルは編集前に読み、削除・移動前に絶対パスを確認する；
- 許可なくユーザーの私的フォルダ・鍵・内部業務情報を公開物に書かない。

**導入すると増える能力**

| これを入れると | Bot に増える能力 | 主な担当 |
|---|---|---|
| `kelip-edit` | **編集判断**：どこで切るか、どんな画を当てるか、何フレーム先行か（plan.json + plan.md を出力） | 🎬 動画 |
| `hyperframes` | **計画を映像へレンダリング**：HTML/CSS/JS から mp4 を逐次生成、動画モデル不要 | 🎬 動画 |
| `remotion` | **もう一つのレンダリング経路**：React から mp4、モーションが最も滑らか（商用規模は Remotion ライセンスが必要） | 🎬 動画 |
| `watch` + `yt-dlp-watch` | **動画を「見る」**：フレーム抽出、字幕、競合の構成分析 | 📚 ナレッジ / 📝 コピー |
| `video-shotcraft` | **製品プロモ**：実ページ収録＋ショットカード＋音の同期 | 🎨 デザイン |
| `director-cut-studio`（A 類 MIT） | **動画ディレクションと品質ゲート**：参考動画の分解、コンテ、キーフレーム検証、コンポーネント選定（`references/25` 参照） | 🎬 動画 |
| `obsidian-markdown` / `obsidian-bases` / `obsidian-cli` | **ナレッジベース管理**：双方向リンク、データベースビュー、CLI 操作 | 📚 ナレッジ |
| `better-notes` | **長文整理**：フォルダ、番号付き分冊、切れ防止 | 📚 ナレッジ |
| `defuddle` / `knap` | **Web 本文抽出＋テンプレートでノート化** | 📚 ナレッジ |
| `finesse-brief` / `finesse-ui` | **高品質 UI**：ワークベンチ・管理画面・H5 の仕様と視覚 | 🎨 デザイン |
| `restic` | **ローカル自動バックアップ（暗号化・オフサイトコピーは任意）**：増分・保持・復元訓練 | 運用 |

**入れなくても**：基盤、マルチ Bot 連携、ナレッジベースの骨格、ワークベンチ、バックアップは**そのまま動きます**。上の表は担当 Bot を「文章を書く」から「動画を作る・資料を読む・ライブラリを管理する」へ引き上げるだけです。

---

## 目次

- [🚀 ひと言インストール](#-ひと言インストールエージェントに貼るだけ)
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

> ひと言で：このスキルは Markdown とスクリプトの集まりで、スキルディレクトリに入れれば DSH が読みます。**マルチ Bot 連携の機能は DS Bot プラグイン由来**で、なくてもナレッジベースとワークベンチの部分は使えます。

### ステップ 1 · ホスト基盤と前提ツール（DeepSeek Harness + Node + Git）

**道は 1 本だけ：DeepSeek Harness が公式の土台で、DS Bot はそのプラグインです。** 旧 DS-Bot 単体デスクトップクライアントは入れないでください。

1. **公式 DeepSeek Harness デスクトップ版を導入（推奨・90%+）**：公式ページ [https://www.deepseek.com/harness/](https://www.deepseek.com/harness/) より入手（直リンク：[macOS Apple Silicon `.dmg`](https://download.deepseek.com/desktop/dsh-latest-macos-arm64.dmg) · [macOS Intel `.dmg`](https://download.deepseek.com/desktop/dsh-latest-macos-x64.dmg) · [Windows 64bit `.exe`](https://download.deepseek.com/desktop/dsh-latest-windows-x64.exe)；Windows は `D:\tools\` など非 C ドライブへ）；
   - *デスクトップなしの Linux / CLI 専用環境*のみ `npm i -g @deepseek-ai/dsh`。デスクトップ版と CLI 版は混在させないこと。
2. **ローカル前提ツール（デスクトップ版でもワークベンチ・スキル導入・自己診断に必須）**：**Node.js ≥ 22.19**（`node -v`）と実動作する **Git**（`git --version`）。

**動作要件**（満たさない場合は先に OS を更新）：Windows 10 **64bit Build ≥ 19041** または Win11、macOS **≥ 13.5 Ventura**、Linux は 64bit。Win7/8 と 32bit は非対応です。

### ステップ 2 · `dsbot-hive` スキルを入れる（方法 1 と方法 2 はどちらか一方）

**方法 1：ファイルシステム（`git clone` または ZIP 展開）**

```bash
git clone https://github.com/OldBulls/dsbot-hive.git
cp -R dsbot-hive ~/.agents/skills/dsbot-hive
# Windows：%USERPROFILE%\.agents\skills\dsbot-hive\
```

**方法 2：DeepSeek Harness「プラグイン → 発見 → インデックスソースを追加」（DSH ≥ 0.3.0-rc.2 対応）**

1. DeepSeek Harness を開き、左の **プラグイン**（DS Bot 画面にいる場合は左下の **`⚙ → クラシック Agent モード`** で DSH 本体へ戻る）→ **実験的プラグイン** → **カスタムプラグインインデックス** をオン；
2. **発見** タブ → **インデックスソースを追加** → 次の URL を入力：
   ```text
   https://oldbulls.github.io/dsbot-hive/plugin-index/index.json
   ```
3. **dsbot-hive 個人 AI チーム基盤** を選んで **インストール**（リポジトリとコミットを確認）。導入後、新しいチャットで「インストール済みのスキルを一覧して」と動的に確認し、すでに反映済みなら再起動せず続行；未反映のときのみ **DeepSeek Harness を完全に終了（Windows は右下システムトレイ右クリックから終了、`×` のみ不可）して開き直す**。
4. **CLI / Linux 版のみの同等コマンド**（デスクトップ版は PATH に `dsh` を登録しないため上の UI を使用；SHA は `docs/plugin-index/index.json` 参照）：
   ```bash
   dsh plugin --profile <your-profile> add git+https://github.com/OldBulls/dsbot-hive.git#<commit-sha>
   ```

> ⚠️ **方法 1 と方法 2 はどちらか一方を選択**：プラグイン導入後、2.0 二段階プロンプトの `<スキルディレクトリ>` は `<DSH_HOME>/profiles/<profile>/node_modules/dsbot-hive`（DSH が自動で Base directory として公開）になります。`~/.agents/skills/dsbot-hive` へ重ねて `git clone` しないでください（ファイルシステム版 `rank=500` がプラグイン版 `rank=600` を上書きし、更新が反映されなくなります）。

**入ったか確認**：新しいチャットで「インストール済みのスキルを一覧して」と聞き、`dsbot-hive` が出れば成功です。

### ステップ 3 · DS Bot プラグインの導入・バージョン確認（基準 ≥ `0.4.12`）

#### ケース A：まだ入っていない → DSH 画面で 3 クリック

1. DeepSeek Harness 左の「プラグイン」（DS Bot 内なら左下 **`⚙ → クラシック Agent モード`**）を開く：

   <img src="docs/images/dsh-plugin-menu.png" width="300" alt="DSH 左侧的插件入口（红框处）">

2. 右上の「＋ プラグインを追加」をクリック（アンインストール時は「インストール済みプラグイン」から対象をクリック）：

   <img src="docs/images/dsh-plugin-page.png" width="760" alt="插件页右上角的添加插件按钮（红框处）">

3. `ds-bot` と入力してインストール（`plugin_manager` の既定権限確認が出たら許可）：

   <img src="docs/images/dsh-plugin-add-dialog.png" width="620" alt="添加插件弹窗，输入 ds-bot 后点安装">

   *（デスクトップ版では `dsh plugin` 不要。CLI / Linux 版のみ `dsh plugin --profile web add ds-bot@0.4.12`。導入・更新後は「再起動不要」とも「必ず再起動」とも決めつけず、下の動的チェックを実行してください。）*

   **導入／更新後の動的稼働チェック**：
   ```bash
   node <スキルディレクトリ>/scripts/preflight.mjs --check-dsbot-runtime --json
   ```
   - **`status: "active_ready"`**（`needsRestart: false, needsRelogin: false`）→ すでに有効で再ログイン不要。**トレイ終了や再起動は不要で、そのままステップ 4 へ進めます**；
   - **`status: "restart_required"`**（`needsRestart: true`）→ **DeepSeek Harness を完全に終了して開き直し**（Windows はウィンドウ右上の `×` ではなく、タスクバー右下の**システムトレイアイコンを右クリックして終了**）、再起動後に再実行して `active_ready` を確認します。

#### ケース B：入っている → バージョン確認とアップグレード順序の鉄則（≥ `0.4.12`）

> ⚠️ **アップグレード順序の鉄則（旧プラグイン混在によるクラッシュ防止）**：**まず DeepSeek Harness を最新版へ更新して再起動 → すぐ続けて `ds-bot` プラグインを互換最新版（現行 `0.4.13`、最低 `>= 0.4.12`）へ更新 → その他のサードパーティプラグイン（`dshmarket`、`dsh-growth-workbench` 等）も互換版へ更新またはアンインストール → ホスト／プラグインのバージョンと稼働状態を確認**。旧 DSH 上に新版プラグインを先に入れたり、新 DSH と旧プラグイン（特に `ds-bot 0.3.x` のような `*` peer 旧版）を混在させ続けないでください（スキップまたは起動時クラッシュの原因になります）。DSH 更新直後に旧プラグインでクラッシュした場合は、公式のリカバリ手順で旧プラグインを整理／無効化してからプラグイン画面で順に最新版を入れ直してください。

1. DS Bot の **設定 → `About DS Bot`** と `node <スキルディレクトリ>/scripts/preflight.mjs --check-plugin-compat --json` でバージョンと互換性を確認；
2. **`0.4.12` 以上かつ互換チェック通過** → ステップ 4 へ；
3. **`0.4.12` 未満または非互換プラグイン検出** → 上の順序どおり DSH を先に更新したあと、Bot リスト左上の小さな雲または `⚙ → クラシック Agent モード → プラグイン` から更新／削除（CLI 版のみ `dsh plugin --profile <your-profile> add ds-bot@0.4.13`）：

<img src="docs/images/dsbot-update-cloud.png" width="300" alt="DS Bot 列表顶部的云朵升级图标（红框处）">

4. **更新後も動的チェック（`preflight.mjs --check-dsbot-runtime --json` と `--check-plugin-compat --json`）を実行**：`active_ready` かつ再ログイン不要・互換通過ならそのまま続行、`restart_required` のときのみ **DeepSeek Harness を完全に終了（Windows はシステムトレイ右クリック終了、`×` のみ不可）して開き直し**、再チェックしてください。

### ステップ 4 · メインボットで 2.0・7 段階セットアップを開始

DeepSeek Harness のメイン画面が表示されたら左下の「DS Bot に戻る」をクリック：

<img src="docs/images/dsbot-return-button.png" width="760" alt="DeepSeek Harness 左下角的「返回 DS Bot」按钮（红框处）">

Bot リスト一番上の星付きクジラが **Main Bot** です。[`references/18a-prompt-stage1.md`](references/18a-prompt-stage1.md)（既に Main Bot 内なら [`references/18b-prompt-stage2.md`](references/18b-prompt-stage2.md)）を貼るか「AI チームの基盤を作って」と送ると、ワークベンチ→依存・スキル＆Obsidian 一括初期化→チーム構築→最後にスマホ連携・ego-lite 自動 ID 取得・スケジュール設定の順で完了します。

<img src="docs/images/dsbot-main-bot.png" width="330" alt="DS Bot 列表里最上面的主 Bot（小鲸鱼头像）">

### モバイルリモート接続（任意）

外出先からスマホで AI チームに触りたい？**DS Bot 公式スマホアプリ（Phone link）**を使います。公式リレー（`wss://relay.dsbot.app/v1/link`）経由のエンドツーエンド暗号化で、PC 側は外向き接続のみ——ポート開放も SSH トンネルも不要です。

1. **公式アプリをダウンロード（Android beta、約 59 MB、iOS 版は未提供）**：[DS-Bot-0.4.12-alpha.1-android.apk](https://github.com/Fei-Craft/DS-Bot/releases/download/v0.4.12-alpha.1/DS-Bot-0.4.12-alpha.1-android.apk)
2. **PC 側でペアリングコードを出す**：DS Bot の「**設定 → 接続 → モバイル**」で「**モバイルアクセス**」をオン →「**スマホをペアリング**」→「**QR コードを表示**」（使い捨てコード・数分で失効。公開チャットに送らないこと）。
3. **QR を読み取るだけ**：スマホの DS Bot アプリで一度読み取れば、以後は自動接続。前提は PC の DS Bot デスクトップ版が起動し、インターネットに接続していること。

> 詳しい手順と安全注意：[`references/04d-mobile-remote-access.md`](references/04d-mobile-remote-access.md)。

### 他の Agent で使う（Claude Code / Codex / agy / OpenCode）

本スキルはテキストとスクリプトのみで **DSH に縛られません**。各 Agent のスキルディレクトリに入れてください。

| Agent | 置き場所 |
|---|---|
| Antigravity（`agy`） | `~/.agents/skills/dsbot-hive/`（このディレクトリを自動走査） |
| Claude Code | `~/.claude/skills/dsbot-hive/` またはプロジェクト内 `.claude/skills/` |
| Codex CLI | `~/.codex/skills/dsbot-hive/` |
| OpenCode / `SKILL.md` を読むその他の Agent | 各 Agent のスキルディレクトリ |

**能力差は明示します**：これらの Agent には `create_bot` / `create_group` がないため、**Bot は作成できません**。その場合は `references/14` に沿って手動チェックリストを出力するので、DS Bot の画面で順にクリックしてください。ナレッジベース・ワークベンチ・バックアップ・スクリプトはそのまま使えます。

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

<p align="center"><sub>上の 2 つの録画：上部タブの切り替え &rarr; 各画面をスクロールして数値と進行中項目を確認 &rarr; 今日の作戦台 / コンテンツ管理 / 投稿スケジュール / ネタ帳 / Q&amp;A・リード / 運用</sub></p>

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
| **ナレッジベース** | Obsidian メイン + プライベート、7 フォルダ規約、Web クリップ、ローカル自動バックアップ（暗号化・オフサイトコピーは任意）、復元訓練 |
| **ワークベンチ** | 依存ゼロの単一ファイル版（PC とスマホ共通）、固定 4 モジュール + ホットプラグ業務モジュール + PWA。公開自動検出（ワンタップで公開済みを確認）、縦横両方のカバー、トピック配信キュー、複数プラットフォームのフォロワー推移ボードとクロスプラットフォーム CLI スナップショット取り込み付き（ログイン後に任意有効化：[`references/26-follower-snapshot-guide.md`](references/26-follower-snapshot-guide.md)） |
| **自動化** | ウィンドウ非表示の自動起動、ステージ 7 スケジュール、`wb.mjs heartbeat` 定期タスク心拍ウォッチドッグ（26 時間超過アラートと自動復旧）、ローカル状態バックアップとヘルスチェック；コンテンツ機能有効時は 09:30 選定 → 09:45 配信に対応 |
| **経験ライブラリ** | `references/17-playbook/`：各プラットフォームの制限・折り畳み、ナレッジベースの落とし穴、DS Bot の権限とセッションリセット、コンテンツ制作ループの実体験。毎週自動スキャンし、リリースごとに更新 |
| **品質ゲート** | 独立監査フロー、リリース前チェックリスト、UI 視覚検収ルール |
| **自作クローン音声（任意）** | 10〜15 秒の参考音声を録音し、ローカル音声クローンをナレーションに組み込む手順は [`references/23-voice-cloning-optional-guide.md`](references/23-voice-cloning-optional-guide.md) を参照（任意導入、未導入でも基盤はそのまま稼働） |
| **カバーテンプレート庫（任意）** | 自社ブランド向けの 3〜5 種のカバー雛形を構築し、クロスプラットフォーム `wb.mjs cover` CLI（90/10 既定振り分け・ローテーション・ヘッドレス描画・好成績カバーのテンプレ化）で運用するガイドは [`references/24-cover-template-library-guide.md`](references/24-cover-template-library-guide.md) を参照（任意導入、作者の素材・作例画像は同梱しません） |
| **複数のプラットフォームから動画素材を取得（2.6.0）** | 利用許可のある動画のリンクを [`scripts/fetch-ego-media.mjs`](scripts/fetch-ego-media.mjs) に渡すと、プラットフォームに応じた方法で字幕または音声を取得します。ローカルファイルも取り込めます。詳しくは[分冊 28](references/28-video-flywheel-and-ab-roll-guide.md)をご覧ください。 |
| **ローカル文字起こし（任意）** | [`scripts/local-transcribe.mjs`](scripts/local-transcribe.mjs) で環境を確認し、音声をタイムスタンプ付きで文字に起こします。標準モデルは `large-v3`（約 2.9 GB）です。ダウンロードには事前の許可が必要です。設定と動作確認は[分冊 29](references/29-local-transcription.md)をご覧ください。 |
| **文章の校正と画像制作（2.7.0）** | 校正と画像制作のスキル5件は自動で導入できます。ほかの5件には個別の許可が必要です。文章・表紙・ナレーション原稿の例は[分冊 30](references/30-content-visual-skill-pack.md)をご覧ください。 |
| **6つのプラットフォームでの下書き確認（2.7.0）** | [分冊 04j](references/04j-platform-visual-specs.md)に沿って媒体別の表紙を準備します。[分冊 31](references/31-draft-prefill-and-verify.md)の手順で下書きを保存し、再読み込みして本文と画像を確認します。最終確認と公開はご本人が行います。 |
| **似たスキルの選び方（2.7.0）** | [分冊 32](references/32-skill-collaboration-and-selection.md)では、原稿を修正するスキルを一つに絞り、確認役を最大一つだけ選ぶ方法を紹介します。検査に通らなければ修正に戻します。 |
| **豆包 CLI による再確認（2.8.0）** | [分冊 33](references/33-doubao-cli-second-opinion.md)でログインと参考動画の分析後の確認手順を紹介します。初期設定はオフで、品質判定には使用しません。 |
| 執筆とカット選択（2.9.0）| [文章の組み立て](references/34-copy-atomic-blocks.md)・[抖音の文字起こしと分析](references/35-douyin-video-deconstruct.md)・[オフライン展示室](templates/video-components/showcase/index.html)。46 個の部品と 157 枚のカットカードを手動または AI で選択。 |
| ローカルエージェントの読み取り専用設定 | [`local-cli-sandbox.mjs --probe`](references/36-local-cli-sandbox-readonly.md) |
| 需要の見極め、比較対象の選定と成長の振り返り（必要時のみ） | [第37章と3つのテンプレート](references/37-demand-calibration-and-benchmark-gate.md) |
| 動画の処理環境を確認（2.9.1、必要時のみ） | [第38章 · オフラインでの再確認と任意の文字認識](references/38-video-extraction-deps.md) |
| **動画 QA ゲート・読取専用推薦＆深掘りフライホイール（任意）** | 内蔵 `video-render-audio-qa` 出稿品質ゲート SOP（[`references/27-video-render-audio-qa.md`](references/27-video-render-audio-qa.md)）、製品 7 拍 A/B-Roll 推薦＆L0 オフライン深掘りガイド（[`references/28-video-flywheel-and-ab-roll-guide.md`](references/28-video-flywheel-and-ab-roll-guide.md)）および商用準拠コンポーネント庫 `templates/video-components/`（46 件 `v0.6.0` + Apache-2.0 ショットカード索引 157 枚） |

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
├── references/               # 50 分冊（各 150 行以内、長文切れ防止）
├── templates/                # ワークベンチ雛形、Vault 骨格、Bot 名簿、スケジュール配方、動画コンポーネント庫
├── scripts/                  # 環境調査、バックアップ、ヘルスチェック、リリースゲート
├── docs/images/              # README 用画像
└── CHANGELOG.md              # バージョン履歴と互換性
```

---

## サードパーティ依存とライセンス

本リポジトリは下記プロジェクトのコードを**含みません**。各自で導入し、それぞれのライセンスに従ってください。

### 実行時に必要

| プロジェクト | 用途 | ライセンス |
|---|---|---|
| DeepSeek Harness | 基盤ランタイム（デスクトップ / CLI） | 公式リリースに準拠 |
| [DS Bot](https://github.com/Fei-Craft/DS-Bot) ≥ **0.4.12** | マルチ Bot プラグイン（基準 0.4.12） | 公式リポジトリに準拠 |
| Node.js ≥ 22.19 | スクリプトとワークベンチのランタイム | MIT |
| Python 3.11 / 3.12 | ナレッジベースのツール群 | PSF |
| `obsidian-cli` 1.15.1 | コマンドラインから Obsidian を操作 | Obsidian に同梱 |

### 推奨の組み合わせ（任意）

| プロジェクト | 用途 | ライセンス | 上流 |
|---|---|---|---|
| `obsidian-skills`（6 種自動導入、`obsidian-headless` は有料購読のため除外） | Obsidian ノート、Bases、Canvas、CLI、本文抽出とテンプレート | **MIT** | `obsidianmd/obsidian-skills` |
| `kelip-edit` | トーク・知識系動画の編集計画 | **MIT** | `skJack/kelip-edit` |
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
| `restic`（任意 CLI） | ローカル自動バックアップ（暗号化・オフサイトコピーは任意） | **BSD-2-Clause** | `restic/restic` |

### 明示的に同梱しないもの（明示的同意のうえ公式ソースから任意導入可能）

以下はいずれも**含みません**。`--all` / `--only` でも自動導入しません。

- **有料 / サブスクリプション系ツール**：有料クラウド同期・公開サービス（`obsidian-headless` など）、有料 CLI、従量課金 API など。各自で公式の方法により契約してください（代理導入不可）。
- **再配布が許されないスキル**：`lieflat-less-ai-tone`（**CC BY-NC 4.0**、非商用・`shiujan` 帰属表示；公式：`npx skills add larashero3-dotcom/lieflat-less-ai-tone`）と `dbskill`（独自条項・再配布／同梱禁止；公式：`npx -y skills add dontbesilent2025/dbskill -g --all`）。本プロジェクトは同梱も再販も行いません。ライセンスを確認して明示的に同意したあと、メインボットが `node <スキルディレクトリ>/scripts/install-skills.mjs --install-restricted <名前またはソースID> --user-authorized` で公式上流からご自身の端末へ導入できます（詳細：`references/16-skill-attachment-matrix.md`）。

> **同梱しない ≠ 非推奨**：これらの任意スキルは、あなたの明示的な同意と導入を行うことで完全な機能（作者の環境と同等）を体験できます。入れなくても基盤構築や日常利用には影響しません。

---

## XPAN MCP（任意の追加サービス）

> **本プロジェクトの作者が開発・運営するサービスであり、サードパーティ製品ではありません。**
> 本スキルの**他の機能はすべて無料**で、有料プランとの抱き合わせはありません。XPAN MCP は完全に任意で、**なくても基盤全体が動作します**。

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

かかりません。本スキルは無料で、すべての機能が無料です。モデルはローカル CLI やご自身の API 枠でも動きます。XPAN MCP は任意です。
</details>

<details>
<summary><b>NAS や外付けハードディスクは必要ですか？</b></summary>

不要です。ナレッジベース・ワークベンチ・自動バックアップはすべて既定でローカルフォルダに保存され、普通のパソコン 1 台だけで復元訓練まで完結します。将来外付けディスクやネットワークストレージを用意したときは、パスを 1 行変えるだけでオフサイトコピーを追加できます。
</details>

<details>
<summary><b>Windows でも使えますか？</b></summary>

使えます。スクリプトには `.ps1` 版があり、ワークベンチとナレッジベースはクロスプラットフォームです。システムドライブと日本語・中国語のディレクトリ名は避けてください。
</details>

<details>
<summary><b>作者の環境と機能が違うのはなぜ？</b></summary>

作者の環境には、**パッケージに同梱できない**スキルが入っています（ライセンスが再配布を禁じている、または私有ツールに依存）。**同梱しない ≠ 非推奨：これらの任意スキルは、あなたの明示的な同意と導入を行うことで完全な機能（作者の環境と同等）を体験できます。入れなくても基盤構築や日常利用には影響しません。**

本スキルの機能は全員同一で、**有料版による解放はありません**。`dbskill`・`lieflat-less-ai-tone` はライセンス確認と明示的同意のあと `install-skills.mjs --install-restricted <名前またはソースID> --user-authorized` で公式上流から端末へ導入でき、その他は各公式チャネルから導入してください。映像出力に実際に効くのは `ffmpeg`、`yt-dlp`、そして選んだレンダリング経路（`hyperframes` か `remotion`）です。
</details>

<details>
<summary><b>プロジェクトを壊しませんか？</b></summary>

スクリプトは既定で読み取り専用の調査のみ、書き込み前にバックアップ、削除は必ず確認します。チームルールでは「編集前に読む・移動前に絶対パスを確認する」を定めています。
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
