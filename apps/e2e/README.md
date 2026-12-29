# `@regional-quiz/e2e`

Playwright による E2E テスト(Task 8-1 / #74)。`apps/frontend` を `vite dev`、`apps/backend` を `wrangler dev --local-protocol https` で実際に起動し、ローカルの Supabase を相手に主要フローをブラウザ操作で通します。

## 実行方法

```bash
# 一度だけ: ローカル Supabase(Docker が必要)を起動する
bun run db:start

# 一度だけ: ブラウザを取得する
bunx playwright install chromium

# リポジトリルートから
bun run test:e2e
```

`bun run test:e2e` が起動するもの:

| プロセス | 用途 |
| --- | --- |
| `bun run support/mail-sink.ts`(`http://127.0.0.1:8788`) | Resend HTTP API の stub。送信されたメールを溜め、テストから読み出せるようにする |
| `bunx wrangler dev --local-protocol https`(`https://127.0.0.1:8787`) | `apps/backend` の Worker |
| `bunx vite dev`(`http://127.0.0.1:5173`) | `apps/frontend` の SvelteKit アプリ。ブラウザが触るのはこちらだけで、`/api/*` は vite の dev proxy 経由で Worker に届く |

Supabase は起動しません(Docker イメージの取得を毎回のテスト実行に巻き込まないため)。起動していない場合は `support/seed.ts` が起動コマンドを添えて落ちます。

ブラウザは Chromium 1つだけ使います。`bunx playwright install chromium` を一度実行しておいてください(未取得だと Playwright が起動時にその旨で落ちます)。

### ローカルスタックは Postgres と Data API だけ

`supabase/config.toml` で **Auth (GoTrue) / Storage / Realtime を `enabled = false`** にしてあります。本プロジェクトはいずれも使っておらず(セッションはバックエンド自前の HS256 JWT、ファイルアップロードなし、realtime チャンネルなし)、有効にしたままだとコンテナを起動しなくても CLI がスキーマ用マイグレーションのためにイメージを取得してしまい、CI の `supabase start` が約 40 秒延びるためです。

そのため `bun run db:start` で立ち上がるのは Postgres / Kong / PostgREST の 3 つだけです。Studio(`http://127.0.0.1:54323`)は起動しますが、Authentication・Storage のページは対応するサービスが居ないためエラーになります。これらの機能を使う機能を実装することになったら、`supabase/config.toml` で該当サービスを `enabled = true` に戻してください(`.github/scripts/start-local-supabase.sh` の `-x` にはこの 3 つを入れていないので、CI 側は自動的に追随します)。

### Turnstile はテスト用キーで通す

エントリーフォームとパスワード再設定要求フォームには Cloudflare Turnstile が入っています(#116)。テスト実行では Cloudflare が公開している**テスト用キーの組**を使います(`support/env.ts`)。サイトキー側は操作なしで必ず解けるウィジェットを描画し、シークレット側は siteverify がどんなトークンも受け入れます。参加者と同じようにフォームを埋めて送信するだけで通るので、スペック側に Turnstile 用の分岐はありません(`support/ui.ts` がトークンの到着だけ待ちます)。

そのため **テスト実行中は `challenges.cloudflare.com` に到達できる必要があります**。ブラウザがウィジェットのスクリプトを取りに行き、Worker が同じホストでトークンを検証するためです。ここが塞がれている環境では、エントリー系のスペックがトークンなしの送信として 400 で落ちます。

### 環境変数

いずれも省略可能です。

| 変数 | 既定値 |
| --- | --- |
| `SUPABASE_URL` | `http://127.0.0.1:54321` |
| `SUPABASE_SECRET_KEY` | Supabase CLI がローカルスタックに発行する既定のキー |
| `E2E_BACKEND_PORT` | `8787` |
| `E2E_MAIL_SINK_PORT` | `8788` |
| `E2E_FRONTEND_PORT` | `5173` |

ローカルスタックのキーが既定値と違う場合は、`eval "$(bunx supabase status -o env)"` で export してから実行してください。

## カバーしているフロー

`tests/` の最初の3本が issue #41 の3フローに対応し、4本目は Task 10-4 で足した一斉メールの経路、5本目は表示順のドラッグ操作、6本目は remote functions の `form()` を試している地域の管理画面(#376)、7本目はマイページからのエントリーキャンセル(誤操作対策の氏名入力による確認)です。

| ファイル | フロー |
| --- | --- |
| `entry-flow.spec.ts` | エントリー登録 → 確認メール → マイページ確認 |
| `waitlist-flow.spec.ts` | 定員超過時のキャンセル待ち登録 → キャンセル発生 → 繰り上げ確認 |
| `staff-csv.spec.ts` | 地域スタッフのログイン → 参加者一覧確認 → CSV ダウンロード |
| `staff-bulk-mail.spec.ts` | 地域スタッフの一斉メール送信 → Queue のコンシューマが送信 → 送信結果の確認 |
| `staff-reorder.spec.ts` | 統括スタッフが大会の表示順・レギュレーションの表示順をドラッグで並べ替えて保存(マウスと、スマホ幅でのタッチの両方) |
| `admin-regions.spec.ts` | 統括スタッフが地域を追加・編集(remote functions の `form()` を試している画面。JS あり・JS なしの両方と、ハイドレーション前の入力) |
| `entry-cancel.spec.ts` | マイページ → キャンセル手続きページで氏名を入力して確認 → キャンセル(氏名が一致するまでボタンが押せないこと、JS なし(ハイドレーション前)でもサーバー側で氏名の不一致を拒否すること) |

上の3本はブラウザ操作です。画面の掴み方(ラベル・ボタン・リンク)は `support/ui.ts` にまとめてあり、CSS クラスやテスト専用の属性には依存していません。

この4フローのうち上の3本に加えて、`entry-flow.spec.ts` には #90(ハイドレーション前の入力が消える)の回帰テストが1本入っています(後述)。

API を直接叩いているのは3箇所です(`support/api.ts`)。

- メール stub の読み出し。確認リンクの生トークンはメール本文にしか無く、stub に画面は無いため
- `staff-csv.spec.ts` の前準備。この spec が見たいのはスタッフ側の画面で、参加者側は `entry-flow.spec.ts` がブラウザで通している
- `staff-bulk-mail.spec.ts` 全体。一斉メールにはまだ画面が無く、この spec が確かめたいのは 2 本のエンドポイントの**間にある Cloudflare Queues** だから(下記)

### 一斉メールは Queue 越しに検証する

`staff-bulk-mail.spec.ts` が通すのは `POST /api/staff/tournaments/:id/mail` → Cloudflare Queues → コンシューマ(`apps/backend/src/lib/bulk-mail-queue.ts`)→ メール stub → `GET .../mail/:jobId` という経路です(Task 10-4 / #114)。**キューは `wrangler dev` がローカルで模擬する**ので、有料プランも Cloudflare アカウントも要りません(起動ログに `BULK_MAIL_QUEUE: ... [simulated locally]` と出ます)。

送信を依頼したリクエストは宛先をキューに積んだだけで応答しているので、**stub にメールが届いたこと自体がコンシューマの動いた証拠**です。届くまでには consumer のバッチが埋まるか `max_batch_timeout`(`apps/backend/wrangler.toml` で 5 秒)が切れるのを待つ必要があるため、`waitForMailJob()` の待ち時間は他のメール待ちより長く取ってあります。

## 設計上のポイント

### メールは stub で受ける

エントリー確認トークンは**リクエストごとに生成され、DB には SHA-256 ハッシュしか残りません**(`apps/backend/src/lib/token.ts`)。つまり生のトークンが現れるのはメール本文だけなので、テストがメールを読めないとフローが進みません。

そのため `apps/backend/src/lib/mailer.ts` に `MAIL_API_BASE_URL` バインディングを足し、`createMailSender()` 経由で送信先の API オリジンを差し替えられるようにしてあります。既定値は Resend 本体なので、本番の挙動は変わりません。

### セッション Cookie とプロトコル

ブラウザが直接触るのは `vite dev`(`http://127.0.0.1:5173`)だけです。`/api/*` は SSR なら `hooks.server.ts` の `handleFetch`、ブラウザからなら vite の dev proxy が Worker に転送します。

バックエンドは **`wrangler dev --local-protocol https`** で起動します(#91)。本番と同じく、フロントエンド → バックエンドのホップが TLS になります。バックエンドのセッション Cookie は `secure: true` 固定(`apps/backend/src/routes/*-auth.ts`)で、`Secure` は「その Cookie が実際に通ったホップ」を指す属性なので、平文で通していると本番と違う経路を見ていることになります。

セッション Cookie はフロントエンドが自分のオリジンに発行し直します。`participant_session` も `staff_session` も経路は同じで、`handleFetch` から呼ばれる `forwardBackendCookies()`(`src/lib/server/backend-fetch.ts`)が SvelteKit の Cookie jar に載せ替えます。このとき `Secure` はバックエンドの属性をそのまま写すのではなく**フロントエンド自身のプロトコルから決め直す**ので、平文の `http://127.0.0.1:5173` では落ちます。`vite dev --host` で LAN のアドレスに出しても同じです。

### 自己署名証明書を通す3箇所

`wrangler dev --local-protocol https` が出す証明書は自己署名なので、Worker に触る3者それぞれに個別の許可が要ります。

| 触る側 | 通し方 | 場所 |
| --- | --- | --- |
| SvelteKit の SSR(`handleFetch`) | `NODE_TLS_REJECT_UNAUTHORIZED=0` | `playwright.config.ts` の `FRONTEND_ENV` |
| Playwright の `request` フィクスチャ(`support/api.ts`) | `use.ignoreHTTPSErrors` | `playwright.config.ts` |
| `webServer` の起動待ち(`/api/healthz`) | `webServer[].ignoreHTTPSErrors` | `playwright.config.ts` |

ブラウザからの `/api/*`(CSV ダウンロードリンク)は vite の dev proxy が `secure: false` で通すので、ここには出てきません。

`NODE_TLS_REJECT_UNAUTHORIZED=0` は**プロセス全体**の証明書検証を切ります。これが許されるのは、Playwright が `webServer.env` として渡す先が**このテスト実行が起動した `vite dev` プロセスだけ**で、開発者のシェルにも他のプロセスにも波及しないからです。リクエスト単位に証明書を受け入れる手段がランタイムの `fetch` に無い以上、代案は mkcert 等でローカル CA に信頼された証明書を配ることになりますが、CI を含む各環境のセットアップが増えるので採っていません。

なお、開発者が `apps/frontend/.env` の `BACKEND_URL` を HTTPS の dev サーバに向けた場合は、`bun run dev:frontend` でも同じ理由で全ページが 500 になります。テスト実行と違って許可を仕込む場所が無いので、そのときは `BACKEND_URL` を平文に戻すか、`NODE_TLS_REJECT_UNAUTHORIZED=0 bun run dev:frontend` のように自分のプロセスに閉じて渡してください。

### フォームはハイドレーションを待たずに入力する

以前は各フォームのテキスト入力が値を Svelte の式(`value={form?.email ?? ''}` など)から描画していたため、ハイドレーションの瞬間にその式の値 — 未送信のフォームなら空文字 — がフィールドに上書きされ、それより前に入力した内容が黙って消えていました(#90)。そのため `support/ui.ts` には `networkidle` を待つ `waitForHydration()` がありました。

現在はどのフォームコントロールも `bind:value` / `bind:group` で書かれていて、Svelte のバインディングはハイドレーション時に DOM 側の値を採用します(`apps/frontend/README.md` の「Form controls are bound, not rendered from an expression」)。待ちは外してあり、**ハイドレーションを待たずに入力すること自体が #90 の回帰確認**になっています。`fillField()`(入力後に値が残っているか確認する)がその見張りです。

ただしそれはタイミング頼みなので、`entry-flow.spec.ts` の「keeps what was answered before the client bundle took over」が回帰を確定的に捕まえます。`support/ui.ts` の `holdClientBundle()` がクライアントバンドルを構成するモジュールのレスポンスを止めておき、フォームに入力してから解放するので、ハイドレーションは必ず入力の後に来ます。解放後は `networkidle`(モジュールが届いたことしか言わない)ではなく、Svelte の `remove_input_defaults()` が bind 済み input から `value` 属性を落とすことをハイドレーション完了の合図として待ちます。修正前のコードではこのテストが確実に落ちます。

### シード

`support/global-setup.ts` が実行ごとに全テーブルを空にし、`support/fixtures.ts` の地域・大会・レギュレーション・フォーム項目定義・スタッフアカウントを固定 UUID で入れ直します。地域・大会・スタッフを作る API は揃っていますが(`POST /api/regions` / `POST /api/tournaments` / `POST /api/staff/accounts`)、シードはそれらを使わず Supabase の Data API を直接叩いています。テストが固定 UUID で行を引くこと、統括スタッフのセッションを先に作らないと API を呼べないこと、スタッフのパスワードは API 経由だと招待メールのリンクを踏まないと決まらないことが理由です。

大会は2つあり、テスト同士が干渉しないよう用途を分けています。

- `SAIKYOI`(定員 1): `waitlist-flow.spec.ts` 専用
- `SHINJINOU`(定員なし): それ以外

`staff-reorder.spec.ts` は大会と `SHINJINOU` のレギュレーションの順番を入れ替えますが、各テストの中で元の順に戻すので、後の spec はシードどおりの順番を見ます。タッチのドラッグは Playwright に API が無いため、DevTools プロトコルの `Input.dispatchTouchEvent` で送っています。

参加者のメールアドレスは毎回 UUID 付きで生成するので、同じスタックに対して繰り返し実行しても `participants.email` の unique 制約に当たりません。
