# Deploying the prototype on Render / Renderで公開する手順

Status: development-stage educational prototype. **Not validated by echocardiographers or cardiologists. Not for diagnosis.**
状態：開発段階の教育用試作です。**心エコー専門医・循環器医による検証は受けていません。診断には使えません。**

## What runs / 何が動くか

- Hosting form is the same as the abdominal simulator: a Render Web Service built from the root `Dockerfile` (only `app/` and `LICENSE` go into the image). The Dockerfile has **not been built on my side** (no Docker here); the first Render build is its first test.
  腹部エコーと同じ形（ルートの `Dockerfile` から作るRenderのWebサービス。イメージに入るのは `app/` と `LICENSE` だけ）です。私の環境にはDockerがないため、Dockerfileはビルドして確かめていません。Renderの最初のビルドが最初の確認になります。
- `app/` is static files (HTML / JS / data bundle, about 3 MB) plus `app/serve.py`, a small Python server using the **standard library only** (no `pip install`).
  `app/` は静的ファイル（HTML／JS／データ約3 MB）と、標準ライブラリだけで動く小さなPythonサーバー `app/serve.py` です（`pip install` は不要）。
- `serve.py` also hosts the **phone-probe relay** (`app/relay.py`, ported from the abdominal ultrasound simulator). The relay keeps sessions **in memory**.
  `serve.py` は **スマホプローブの中継機能**（`app/relay.py`。腹部エコーシミュレーターから移植）も持ちます。接続情報はメモリ上だけに置きます。
- If you host the `app/` folder as a plain static site instead, everything works **except** phone pairing (the button says it is unavailable).
  `app/` を普通の静的サイトとして公開した場合は、スマホ連携**だけ**が使えません（ボタンに「使えません」と出ます）。

## Steps in the Render dashboard / Renderの画面での手順

The repository contains `render.yaml` (a Render Blueprint). I cannot open Render from here, so the button names below follow Render's documentation and may differ slightly on screen.
リポジトリに `render.yaml`（Renderの設計図）が入っています。私はRenderの画面を開けないため、ボタン名は説明書に基づくもので、実際の画面と少し違うことがあります。

1. Commit and push to GitHub (GitHub Desktop). / GitHub Desktop でコミットしてpushする。
2. Render → **New** → **Blueprint** → connect GitHub → choose `kariagepompadour/cardiac-ultrasound-simulator` (a private repo needs Render to be granted access to it).
   Render → **New** → **Blueprint** → GitHub連携 → `kariagepompadour/cardiac-ultrasound-simulator` を選ぶ（非公開リポジトリは、Renderにアクセスを許可する必要があります）。
3. Render reads `render.yaml`; press **Apply**. / `render.yaml` を読み込むので **Apply** を押す。
4. Wait for the first deploy; the URL looks like `https://cardiac-ultrasound-simulator.onrender.com`. / 初回デプロイを待つ。URLは上のような形です。

Manual alternative / 手動で作る場合: **New → Web Service** → the repo → Language/Runtime **Docker** (uses the root `Dockerfile`, like the abdominal simulator), Branch `master`,
Instance type **Free**, Health Check Path `/healthz`. No build or start command is needed (the Dockerfile has them).
腹部エコーと同じく、ルートの `Dockerfile` で動かします。ビルドコマンドと起動コマンドの入力は不要です（Dockerfileに入っています）。

`autoDeploy` is off in `render.yaml`: pushes do not publish automatically; press **Manual Deploy** when you want to publish.
`render.yaml` では自動デプロイを切ってあります。公開するときだけ **Manual Deploy** を押します。

## Things to know / 知っておくこと

- **Anyone with the URL can open it** (there is no login). Share the URL only with the people you intend. / **URLを知っている人は誰でも開けます**（ログインはありません）。
- A **Free instance sleeps when idle**; the first access afterwards takes a while, and phone pairings made before the sleep are lost (pair again). / 無料のインスタンスは使われないと眠り、次の最初のアクセスは遅くなります。眠る前のスマホ接続は消えます（つなぎ直し）。
- Phone sensors need **HTTPS**; Render provides it. On plain `http://` (except localhost) the pairing button explains this. / スマホのセンサーは **HTTPS** が必要です（Renderは対応）。
- Sessions are in memory and the relay is single-process (a prototype, same as the abdominal simulator's). / 接続情報はメモリ上で、中継は1プロセスだけです（腹部エコーと同じ試作の作り）。

## Phone probe / スマホプローブ

Same scheme as the abdominal simulator: the phone's orientation relative to a reference pose (set by tapping the top half) drives the probe. / 腹部エコーと同じ方式です。基準姿勢（上半分タップ）からの相対角でプローブを動かします。

| Phone / スマホ | Probe / プローブ |
|---|---|
| tip the top edge toward / away (rotation about the screen's horizontal axis) / 上端を手前・奥へ倒す | tilt / チルト |
| turn the screen left / right (about the screen's vertical axis) / 画面を左右へ向ける | rotate / 回転 |
| spin like a steering wheel (about the axis through the screen) / ハンドルのように回す | fan / ファン |
| tap the top half / 上半分タップ | set reference & start; tap again = back to the reference / 基準を決めて開始。もう一度で基準に戻る |
| tap the bottom half / 下半分タップ | pause / resume the beat / 拍動の停止・再開 |

- Pairing: QR → the phone shows a 6-digit code → compare with the PC → **Approve** on the PC. The QR alone cannot start control. / ペアリング：QR → スマホの6桁の番号をPCと照合 → PCで**承認**。QRだけでは操作は始まりません。
- **Checked only with a simulated phone in a desktop browser.** Not checked on a real phone. The direction of each axis may be reversed; the PC dialog has "reverse" switches. / **パソコン上の擬似スマホでしか確認していません。** 実機は未確認です。向きが逆の軸があるかもしれないので、PC側のダイアログに反転スイッチがあります。
- Tests: `python3 -m unittest tests/relay_test.py` (relay protocol, rejection of bad input, server source not served). / テスト：上のコマンド（中継の通信手順、不正な入力の拒否、サーバーのソースを配らないこと）。
