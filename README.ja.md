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

**dsbot-hive** は、DeepSeek Harness + [DS Bot](https://github.com/Fei-Craft/DS-Bot) のための**チーム構築ガイド**です。

単なるチャットボットではありません。「一人 + たくさんの AI アシスタント」を「役割分担があり、規律があり、相互レビューできるチーム」に変える仕組みです。

| 得られるもの | 内容 |
|---|---|
| 🐝 **チーム** | 主助理 + アーキテクト / 開発 / 監査 / ナレッジ管理、さらに 6 つのコンテンツ役割 |
| 🧠 **ナレッジベース** | Obsidian メイン + プライベート Vault、Web クリップ、暗号化コールドバックアップ、復元訓練 |
| 🖥 **ワークベンチ** | デスクトップとスマホで同じコード、固定 4 モジュール + ホットプラグ式の業務モジュール、アプリ化可能 |
| 🛠 **自動化** | 起動時自動開始、スケジュール、状態バックアップ、ヘルスチェック、週次の上流バージョン確認 |

---

## 目次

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

### ステップ 1 · スキルを入れる（30 秒）

**方法 1：コマンドライン**

```bash
git clone https://github.com/OldBulls/dsbot-hive.git
cp -R dsbot-hive ~/.agents/skills/dsbot-hive
```

**方法 2：git を使わない**

ZIP をダウンロードして展開し、`dsbot-hive` フォルダを丸ごと `~/.agents/skills/` に入れます（Windows は `%USERPROFILE%\.agents\skills\`）。

**方法 3：入ったか確認**

新しいチャットで「インストール済みのスキルを一覧して」と聞き、`dsbot-hive` が出れば成功です。

### ステップ 2 · DS Bot プラグインは入っていますか？

2 つのケースがあります。

#### ケース A：入っている → バージョンを確認し、0.4.12 未満なら必ず更新

1. DS Bot の「**設定 → バージョン情報**」でバージョンを確認；
2. **`0.4.12` 未満なら先に更新**——本スキルの基準は 0.4.12 で、**それ以前は非対応**です：
   - **デスクトップ版**：設定から更新を確認するか、[Releases](https://github.com/Fei-Craft/DS-Bot/releases) から新しいパッケージを取得して上書きインストール；
   - **プラグイン版**：`dsh plugin --profile <your-profile> add ds-bot@0.4.12`；
3. **プラグイン版は更新後に `dsh web` の再起動が必須**です。再起動しないと古いプロセスのまま動きます：
   ```bash
   launchctl kickstart -k gui/$(id -u)/com.chengzhen.dsh-web   # macOS
   ```
   他の OS では、それぞれのサービス管理方法で再起動してください。

#### ケース B：まだ入っていない → 先に DS Bot を入れてから戻ってくる

コマンドラインを使うかどうかで 2 ルート：

| ルート | 対象 | 方法 |
|---|---|---|
| **A · デスクトップ版インストーラ（推奨、約 90%）** | コマンドラインを使いたくない | [Releases](https://github.com/Fei-Craft/DS-Bot/releases) から該当 OS のパッケージを取得。**ランタイム同梱、Node 不要** |
| **B · CLI + プラグイン** | すでに DSH で開発している | Node ≥ 22.19 + pnpm、その後 `dsh plugin --profile <your-profile> add ds-bot` |

**ルート A で何を落とすか**（DS Bot 公式デスクトップ版。Electron 製でランタイム同梱。当プロジェクトは導線のみ提供）：

| 環境 | ダウンロード |
|---|---|
| Windows 10/11（64bit） | `DS-Bot-x.y.z-win-x64.exe`、ダブルクリックでインストール |
| macOS · Apple シリコン（M 系） | `DS-Bot-x.y.z-mac-arm64.zip` |
| macOS · Intel | `DS-Bot-x.y.z-mac-x64.zip` |
| Linux（汎用） | `DS-Bot-x.y.z-linux-x86_64.AppImage` |
| Linux（Debian / Ubuntu） | `DS-Bot-x.y.z-linux-amd64.deb` |
| Android（任意、リモート用） | `DS-Bot-x.y.z-android.apk` |

**動作要件**（満たさない場合は先に OS を更新）：Windows 10 **64bit Build ≥ 19041** または Win11、macOS **≥ 13.5 Ventura**、Linux は 64bit。Win7/8 と 32bit は非対応です。

### ステップ 3 · 起動して疎通確認

- **デスクトップ版**：アプリをダブルクリックし、メイン画面が出るまで待つ；
- **プラグイン版**：再起動後 `http://127.0.0.1:3100` を開く。

新しいチャットでこう言います。

```
AI チームの基盤を作って
```

環境確認を始め、ルート A か B を聞いてくれば疎通しています。その後 [`references/14-team-bootstrap-execution.md`](references/14-team-bootstrap-execution.md) に沿って Bot・グループ・ディレクトリ・グループ告知まで進みます。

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
  ├─ 🚨 Adversarial Auditor   ── 独立レッドチーム、P0/P1 を追及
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

<p align="center"><sub>モバイル：同一ファイルが 5 つのデバイス区分に自動対応、ホーム画面に追加可能</sub></p>

<p align="center"><sub>注：上の画像と録画は作者のプライベートなワークベンチ実例で、実際の運用データと作者名を含み、本人の許諾のもとで公開しています。<code>templates/workbench-shell/</code> をカスタマイズした一例であり、テンプレートの既定の外観ではありません。</sub></p>

> ワークベンチのテンプレートは 2 種類あります。用途が違うので取り違えないでください。
>
> - **`templates/workbench-starter/`** — 真の 3 点セット（`index.html` + `app.css` + `app.js`）。純静的なので **Node 不要**。
> - **`templates/workbench-shell/`** — フルスタック版（上の画像）。**Node ≥ 22.19** と `npm start` が必要。5 種のビュー部品、3 グループ以上でトップバー折りたたみ、PWA アイコン、業務キャッシュなしの `sw.js`、パストラバーサル三重防御を備えます。

---

## 含まれるもの

| モジュール | 内容 |
|---|---|
| **マルチ Bot チーム** | コア 5 役（アーキテクト / 開発 / 監査 / ナレッジ / 主助理）+ コンテンツ 6 役。モデル枠、権限推奨、行動指示付き |
| **グループ協働** | 1 グループ 1 プロジェクト、告知を戦況マップに、グループメモリ、Bot 同士の委任 |
| **ナレッジベース** | Obsidian メイン + プライベート、7 フォルダ規約、Web クリップ、暗号化コールドバックアップ、復元訓練 |
| **ワークベンチ** | 依存ゼロの単一ファイル版（PC とスマホ共通）、固定 4 モジュール + ホットプラグ業務モジュール + PWA |
| **自動化** | 起動時自動開始、スケジュール、状態バックアップ、ヘルスチェック、週次上流チェック |
| **品質ゲート** | 独立監査フロー、リリース前チェックリスト、UI 視覚検収ルール |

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
├── references/               # 21 分冊（各 150 行以内、長文切れ防止）
├── templates/                # ワークベンチ雛形、Vault 骨格、Bot 名簿、スケジュール配方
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
| `obsidian-skills`（7 種、うち 1 種は有料購読が必要で初期は無効） | Obsidian ノートと Bases | **MIT** | `obsidianmd/obsidian-skills` |
| `better-notes` | プロジェクト文書の整理 | **MIT** | `YTruman/better-notes` |
| `knap` | データから Markdown を生成 | **MIT** | `obsidian-skills` 経由（単独リポジトリ `obsidianmd/knap` も存在） |
| `defuddle` | Web ページから本文抽出 | **MIT** | `obsidian-skills` 経由（単独リポジトリ `kepano/defuddle` も存在） |
| `obsidian-clipper` | Web クリップ拡張 | **MIT** | `obsidianmd/obsidian-clipper` |
| `finesse-brief` | ひと言から施工可能な仕様へ | **MIT** | `mouse-lin/finesse-brief` |
| `finesse-ui` | 高品質な Web / モバイル / 管理画面 | **MIT** | `mouse-lin/finesse-skill` |
| `video-shotcraft` | 製品プロモと音の調整 | **Apache-2.0** | 上流参照（LICENSE / NOTICE の保持が必要） |
| `marketing-copy-psychology` | コンバージョンと心理構造 | **MIT**（上流を改変） | `coreyhaines31/marketingskills` |
| `yt-dlp` | 動画の字幕・音声・メタデータ | **Unlicense** | `yt-dlp/yt-dlp` |
| `restic`（任意 CLI） | 暗号化増分バックアップ | **BSD-2-Clause** | `restic/restic` |

### 明示的に同梱しないもの

以下はいずれも**含みません**。自動インストールも行いません。

- **有料 / サブスクリプション系ツール**：有料同期（Obsidian Sync / Publish）、有料 CLI、従量課金 API など。各自で公式の方法により契約してください。
- **再配布が許されないスキル**：`lieflat-less-ai-tone`（**CC BY-NC 4.0**）と `dbskill`（独自条項）。それぞれのライセンスの範囲で参照してください。本プロジェクトは同梱も再販も行いません。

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

導入手順の詳細：[`references/04g-xpan-mcp-setup.md`](references/04g-xpan-mcp-setup.md)。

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
<summary><b>Windows でも使えますか？</b></summary>

使えます。スクリプトには `.ps1` 版があり、ワークベンチとナレッジベースはクロスプラットフォームです。システムドライブと日本語・中国語のディレクトリ名は避けてください。
</details>

<details>
<summary><b>作者の環境と機能が違うのはなぜ？</b></summary>

作者の環境には、**パッケージに同梱できない**スキルが入っています（ライセンスが再配布を禁じている、または作者の私有ツールに依存）。多くは特定シーン向けの追加機能——効果音検索、デスクトップブラウザ自動化、マルチセッションのビルド制御などで、**基盤構築や日常利用には影響しません**。

本スキルの機能は全員同一で、**有料版による解放はありません**。必要なものは各プロジェクトの公式チャネルから導入してください。映像出力に実際に効くのは `koubo-lab`、`yt-dlp`、`ffmpeg` の 3 つだけです。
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
