# SingLink Web 開発・ローカル実行ガイド

ルートの [README](../README.md) はアプリ全体の概要です。この文書は、Web版を実装・検証する開発者向けです。

既存のC++ / Siv3D版を参照して構築した独立Web版で、Build Weekの主な審査対象は `web/` 以下です。C++版はWeb版のビルド・実行に使いません。

現在の実証実験用UIは日本語のみです。以前に英語を選んだブラウザも日本語で開き、保存済みの曲・教材データとの互換性は保ちます。教材の仕様や保存・接続に関する技術説明はこの文書に残し、画面では操作に必要なラベルと状態だけを表示します。

タイトルと結果画面は文書の縦スクロールを使います。ブラウザを拡大した場合も文字を無理に縮小せず、下部の操作へ移動できます。`title_logo_trimmed.png` は元の `title_logo.png` の非透明画素の境界だけで切り取ったコピーで、元画像と画素の内容は変更していません。

操作・正解・不正解の効果音は、タイトル・問題・結果画面の右上にあるスピーカーアイコンで切り替えられます。設定はブラウザに保存され、歌声と伴奏の音量には影響しません。初回のクリックまたはキー操作で音声を有効にし、音源の取得・再生に失敗してもクイズは続行します。BGMはありません。使用したCC0素材・音量設定は [効果音の出典](assets/sfx/SOURCES.md) を参照してください。

## 必要環境

- Windows
- Node.js `^20.19.0` または `>=22.12.0`（Vite 8の要件。Node.js 22推奨）
- npm
- ChromeまたはEdge
- 歌声合成を確認する場合はローカル [VOICEVOX](https://voicevox.hiroshiba.jp/)

VOICEVOX 0.25.1で実音声確認済みです。アプリ実行にOpenAI APIキー、デモアカウント、`.env` は不要です。

タイトルの「固定問題デモを遊ぶ」は、順序固定の自作4問に答えた後、プロジェクト内の「幸せなら手をたたこう」の楽譜で事前生成したずんだもんの替え歌と、同曲の伴奏を結果画面で再生します。実行時のVOICEVOX接続は不要です。回答内容はクイズ表示に使われますが、再生する歌唱は入力に応じて生成し直さない固定サンプルです。`http://127.0.0.1:5173/?demo=1` でも同じ問題フローを開始します。画面には、通常モードがクイズ回答からリアルタイム生成することとの違いを明記しています。

公開審査用の最短導線は [GitHub Pagesの固定4問デモ](https://hachi-mori.github.io/SingLink-Parody-Song-Maker/openai-build-week/?demo=1) です。タイトルの[公開ページ](https://hachi-mori.github.io/SingLink-Parody-Song-Maker/openai-build-week/)から「固定問題デモを遊ぶ」を押しても開始できます。公開版で回答から歌声を生成する場合は、[公開版からVOICEVOXに接続する](#公開版からvoicevoxに接続する)を参照してください。

## インストールと起動

リポジトリルートから:

```powershell
cd web
npm ci
npm.cmd run dev
```

次を開きます。

```text
http://127.0.0.1:5173/
```

`npm.cmd run dev` はFastifyとViteを同時に起動します。

| サービス | URL |
| --- | --- |
| Vite client | `http://127.0.0.1:5173/` |
| Fastify server | `http://127.0.0.1:5174/` |
| VOICEVOX default | `http://localhost:50021/` |

VOICEVOX接続先をサーバー側で上書きする場合:

```powershell
$env:VOICEVOX_BASE_URL = "http://localhost:50021"
npm.cmd run dev
```

タイトル画面のURL欄からも接続先を変更できます。

## 構成

```text
web/
├─ client/                 React / Vite UI
├─ server/                 Fastify APIとVOICEVOX代理接続
├─ shared/                 教材、かな・モーラ、Score、WAV、型
├─ scripts/                アセットコピー、読み生成、英語字幕監査
├─ assets/
│  ├─ demo/                既存曲メロディーの事前生成歌唱、字幕・同期manifest
│  ├─ dict/                335件の日本語・読み・英語教材
│  ├─ inst/                5曲の伴奏WAV
│  ├─ score/               5曲の基礎Scoreとvvproj
│  └─ texture/             UI画像・GIF・フォント
└─ dist/client/            本番ビルド出力
```

### 実行経路

通常の開発経路:

```text
Browser :5173 -> /api proxy -> Fastify :5174 -> VOICEVOX :50021
```

事前生成デモ経路:

```text
Browser -> /assets/demo（VOICEVOXへの実行時通信なし）
```

GitHub PagesではGoogle Cloud Runで歌声を生成します。タイトル画面で「このPCのVOICEVOX」も選べます。両経路は `createMemorizationScore` と `buildMemorizationSynthesisPlan` を共有します。リアルタイム生成の審査経路はFastifyとVOICEVOXを含むローカル起動です。

### 公開版で歌声を生成する

通常は準備不要です。クイズ開始時にSingLink専用のCloudflare WorkerがCloud Runの接続を確認し、歌声生成時に各区間の楽譜を送ります。Workerの設定は `web/worker/wrangler.jsonc` です。専用サービスアカウントには対象のCloud Runサービスの `roles/run.invoker` を付与し、そのJSON鍵をWorkerのSecret `GOOGLE_SERVICE_ACCOUNT` に設定します。Workerの変更はリポジトリルートから `npx wrangler@4 deploy --config web/worker/wrangler.jsonc` で公開します。

#### このPCのVOICEVOXを使う場合

1. タイトル画面で「このPCのVOICEVOX」を選び、SingLinkを使うPCでVOICEVOXを起動します。
2. 同じPCのブラウザで [VOICEVOXのバージョン確認ページ](http://127.0.0.1:50021/version) を開き、バージョン番号が表示されることを確認します。
3. VOICEVOX EngineのCORS設定で `https://hachi-mori.github.io` を許可します。エンジンをコマンドから起動する場合は `--allow_origin https://hachi-mori.github.io` を指定できます。詳しくは [VOICEVOX Engineの説明](https://github.com/VOICEVOX/voicevox_engine#readme) を参照してください。
4. Chrome / EdgeでSingLinkを開きます。以前にアクセスを拒否した場合は、アドレスバー左側のサイト設定で「ローカルネットワーク」または「ループバックネットワーク」へのアクセスを許可します。初回の許可ダイアログは次の操作で表示される場合があります。
5. SingLinkのタイトル画面で「スタート」を押し、ブラウザからアクセスの許可を求められたら「許可」を選びます。「VOICEVOXに接続」を押して、クイズの前に接続を確認することもできます。
6. `localhost` でつながらない場合は「127.0.0.1を試す」を押します。失敗が続く場合は、手順2で起動を確認したうえで、ブラウザのサイト設定とVOICEVOXのCORS設定を見直してください。バージョン確認ページを直接開ける場合でも、SingLinkからの接続には両方の設定が必要です。

「スタート」または「VOICEVOXに接続」を押すと選択先に接続します。URL欄からフォーカスを外しても通信は発生しません。接続できなくてもクイズは続けられ、結果画面の「歌を作り直す」から再試行できます。

## 教材

- `assets/dict/cards_text_data.json`: 所有者提供の語彙順と、新規作成した335件の問題・例文・意味
- `assets/dict/cards_singing_readings.json`: 335件の歌唱用ひらがな読み
- `assets/dict/cards_english_data.json`: 335件の英訳例文・英語意味

3ファイルはオノマトペをキーに結合し、英語データは日本語例文の完全一致も確認します。クイズは毎回4件をランダム抽出します。

### 端末内で使うローカル教材

公開版には自作335問だけを同梱します。タイトル画面から単体の教材JSONを選ぶと、そのタブのメモリに読み込みます。書籍教材100問はGit管理外の `local-only/legacy-web-assets/dict/` に保管します。公開教材や `dist/` にコピーしません。

複数の体験セットをまとめる場合は、1つのJSONに `format: "singlink-experience-set-bundle"`、`version: 1`、`sets` を指定します。`sets` は既存の体験セットJSONそのものを並べた配列で、各セットには異なる `setId` が必要です。ファイル全体の上限は2 MiBです。一度読み込むと、同じブラウザで次回も「教材」から好きなセットを選べます。別の教材を読み込むと入れ替わり、「教材を外す」で保存したセットを削除できます。

旧形式の `records` 配列に加え、独自形式の `entries` 配列（`answer`、`explanation`、`questionText` に穴埋め記号 `○○`、任意の `displayText`、`singingReading`）を読めます。旧形式で歌生成する場合は、同じJSONの `readings` に答えをキーとした歌唱用ひらがな読みを含めます。既存の書籍教材と読みを結合した `book100.local.json` はローカル保管用で、Gitへ追加しません。

2 MiB以下、4〜1000件、答えの重複、型、各文字列の長さなどを読み込み時に検証します。HTMLのような文字列もHTMLとして実行しません。失敗時は現在の教材を維持します。

インポート教材の歌詞・楽譜はブラウザ内で生成し、合成に必要な区間の音符・読みを選択した接続先に送ります。ローカルを選択した場合、インポート教材で使える接続先は同じPCのポート50021に限定されます。教材に歌唱読みがない場合はクイズを利用でき、歌声は読み不足を案内します。

公開HTTPSページからloopbackへ接続すると、ブラウザのローカルネットワーク許可やVOICEVOXのCORS設定により接続が制限されることがあります。接続できない場合は音声なしで結果を確認するか、このWeb版をlocalhostで起動してください。接続制限を回避する外部サービスは使いません。規約への適合をこの実装だけで保証するものではありません。

生成したWAV・歌詞・回答は、このブラウザのIndexedDBに保存できます。クラウド同期・外部バックアップ処理はありません。「保存した曲」から再生・端末へのダウンロード・削除ができます。教材の解除や再読み込みはメモリ内教材を破棄しますが、保存済みの履歴は別途削除してください。OSや利用者自身による端末バックアップとは別の話です。IndexedDBはURLのパス別ではなくorigin単位のため、ルート版とBuild Week版の履歴は共有されます。同じ `hachi-mori.github.io` 上の別アプリからの隔離や暗号化を保証するものではありません。

旧 `SINGLINK_ENABLE_LOCAL_BOOK_DATA` / `SINGLINK_LOCAL_BOOK_DATA_ROOT` 設定と書籍教材APIは撤去しました。インポート利用にFastifyサーバーは不要です。

英語字幕の監査:

```powershell
npm.cmd run audit:english-subtitles
node scripts/audit-english-subtitles.mjs --all
```

前者は件数と要レビュー項目、後者は全335件のMarkdown表を標準出力へ出します。

## Scoreとカラオケ同期

1. `shared/src/memorizationSongs.ts` の5曲から基礎Scoreを選ぶ。
2. `createMemorizationScore` が4例文を割り当て、4つの `phraseRanges` を返す。
3. `buildKaraokeLineTimings` が各音符の `frame_length` を93.75 fpsで秒へ変換する。
4. 休符中は文字位置を保ち、歌唱音符の区間だけ日本語文字の着色を進める。
5. 結果画面は `AudioContext.currentTime` と再生オフセットから位置を更新し、歌声と伴奏を同時に開始する。

第2〜第4フレーズの安定化用2 frame休符は合成WAVから除去されるため、表示時刻へ二重加算しません。

## 言語

- 保存済み言語が `ja` の場合だけ日本語で開始し、それ以外は英語で開始する。
- 選択は `localStorage` の `singlink.language` に保存する。
- 英語モードは英訳例文・英語意味を表示する。
- 日本語モードは英語の学習補助を表示しない。
- 英語の「あそびかた」はHTMLの4ステップ、日本語は既存画像を表示する。

ブラウザ言語を自動判定する実装ではありません。

## 生成履歴

生成したWAVと次のメタデータをブラウザのIndexedDBへ保存します。

- 曲名と生成日時
- ファイル名
- 表示歌詞と回答
- VOICEVOX接続先

履歴画面から再生、削除、ダウンロードできます。サーバーDBやクラウド同期はありません。サイトデータを消すと履歴も消えます。

## npm scripts

| コマンド | 内容 |
| --- | --- |
| `npm.cmd run dev` | clientとserverを同時起動 |
| `npm.cmd run dev:client` | Viteだけ起動 |
| `npm.cmd run dev:server` | Fastifyだけwatch起動 |
| `npm.cmd run start:server` | Fastifyをwatchなしで起動 |
| `npm.cmd run test` | Vitest全件 |
| `npm.cmd run typecheck` | TypeScript型チェック |
| `npm.cmd run build` | 型チェック、Vite build、公開許可リストのアセットコピー |
| `npm.cmd run audit:english-subtitles` | 335件の英語字幕監査 |
| `npm.cmd run audit:public-assets` | 公開成果物と許可リスト、335件の公開教材を監査 |
| `npm.cmd run generate:demo-assets` | 「幸せなら手をたたこう」の楽譜とローカルVOICEVOXからデモ歌唱WAV・同期manifestを再生成 |
| `npm.cmd run generate:onomatopoeia-readings` | ローカルVOICEVOXを使う読みデータ再生成 |

`generate:onomatopoeia-readings` と `generate:demo-assets` は成果物の通常起動には不要です。実行すると追跡対象アセットへ影響するため、変更目的がありVOICEVOX 0.25.1を起動している場合だけ使います。

## 検証

```powershell
npm.cmd run test
npm.cmd run typecheck
npm.cmd run build
npm.cmd run audit:english-subtitles
npm.cmd run audit:public-assets
```

Build Week提出版の確認範囲:

- 335教材・英語字幕・歌唱用読みの対応
- 335教材×5曲のScore生成
- 4問・4フレーズ・音符/休符タイミング
- server/direct両VOICEVOX経路の共通計画
- WAV休符除去
- 保存値なしの英語開始と保存済み `en` / `ja`
- 1280×720、820×1180、390×844の実ブラウザ表示
- 事前生成デモは1440×900、768×1024、375×812でも横スクロールなし
- VOICEVOX 0.25.1の4文実音声

審査用の具体的な操作は [judge-testing-guide.md](../docs/judge-testing-guide.md) を参照してください。

## 本番アセット

`scripts/copy-assets.mjs` は `web/assets/` 全体ではなく、コードに列挙した公開許可リストだけを `dist/client/assets/` へコピーします。ただし `texture/` はディレクトリ単位なので、画像・GIF・フォントをすべて含みます。

コードはルートのMIT Licenseで公開しますが、画像、フォント、音声、Score、生成歌声には個別条件があります。[LICENSE_SCOPE.md](../LICENSE_SCOPE.md)、[THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)、[asset-inventory.md](../docs/asset-inventory.md) を確認してください。素材の近くにも [`assets/README.md`](assets/README.md)、フォントの [`assets/texture/OFL.txt`](assets/texture/OFL.txt)、デモ音声の [`assets/demo/NOTICE.md`](assets/demo/NOTICE.md) を配置しています。

## GitHub Pages

静的UI、教材、曲選択、クイズ、音声なし結果、事前生成デモを配信できます。Fastifyは動きません。回答に基づくリアルタイム生成には、既定のCloud Runかタイトル画面で指定したVOICEVOXを使います。`web/dist/client/` が静的配置対象です。

## クレジット

- プログラム: hachi-mori
- デザイン・画像/GIF: Ryotsu（許諾を得て使用）
- 歌声: **VOICEVOX:ずんだもん**
- コード: [MIT License](../LICENSE)

VOICEVOX本体はリポジトリへ同梱していません。
