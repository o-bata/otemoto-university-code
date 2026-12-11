# otemoto-university-code

おてもと大学の学習用のコード集。AI のアシスタントと一緒に、仕組みを 1 ステップずつ手元で作って学びます。

## ストーリー一覧

| 識別名 | 題名 | 難易度 |
| --- | --- | --- |
| `compression` | ランレングス圧縮 | 入門 01〜03 |
| `dns` | DNS | 入門 01〜04 |
| `cors` | CORS | 入門 01〜03 |
| `kv-store` | 永続化・追記型KVストア | 入門 01〜05 |
| `font` | フォント・字形 | 入門 01〜08 |
| `pcm-wav` | PCM・WAV | 入門 01〜05 |
| `png` | PNGを自分で作る | 入門 01〜06 |
| `qr-code` | QRコード | 入門 01〜08 |

## 必要なもの

- Node.js 24 以降
- Git
- AI のアシスタントが使えるエディタ。Cursor をおすすめします。Antigravity など、このリポジトリの `AGENTS.md` を読むほかのエディタでも進められます
- ブラウザ(使うストーリーだけ。始めるときにアシスタントが伝えます)

`npm install` は要りません。

## 始め方

1. クローンする(ZIP では進められません。`--depth 1` と `--filter` も付けないでください)

   ```
   git clone https://github.com/o-bata/otemoto-university-code.git
   ```

2. クローンしたフォルダ(otemoto-university-code)を Cursor などのエディタで開く。中のフォルダではなくこのフォルダそのものを開いてください
3. アシスタントに「始めたい」と言う(「圧縮を始めたい」のように、ストーリーを言ってもかまいません)。最初に、アシスタントが Node.js、Git、開いているフォルダを確かめます。足りないものがあれば、案内に沿ってあなたが用意してください

続きは「次へ」、日を改めたら「続きから」と言います。

- 「次へ」で `story/<識別名>/` がそのステップのコードに置き換わります
- 記録は `.learning/<識別名>.md` に残ります。手元だけに置き、運営へは送りません
- アシスタントがコマンドを実行する前に、許可を求める画面が出ることがあります

## 教材のコードを直接見る方へ

GitHub では、ブランチ `story/<識別名>` で最新版のコードを読めます。移行時に公開していた8本の旧ブランチ `reference/<識別名>` は、切替時のコミットに固定しています。旧ブランチの廃止日は未定です。受講中の方は `main` のまま「続きから」で再開できます。

圧縮の教材を例に、最新版を開く方法を示します。

- GitHub で見るには、[圧縮の教材ブランチ](https://github.com/o-bata/otemoto-university-code/tree/story/compression)を開いてください。旧ブックマークの `/tree/reference/compression` では切替時のコードを読めます。
- ファイルを直接取得するには、[main.ts の raw URL](https://raw.githubusercontent.com/o-bata/otemoto-university-code/story/compression/story/compression/main.ts) を使います。URL の最初の `story/compression` はブランチ名で、続く `story/compression/main.ts` はファイルのパスです。特定の版を取得するには、ブランチ名の部分をそのコミットの完全な SHA に置き換えてください。

Git で公開ブランチの先頭の SHA を確かめるには、クローンしたフォルダで次を実行します。

```sh
git ls-remote --heads origin refs/heads/story/compression
```

手元で最新版の `main.ts` を読むには、ブランチを取得し、ファイルのパスを指定します。

```sh
git fetch origin
git show refs/remotes/origin/story/compression:story/compression/main.ts
```

## ライセンス

- `guides/` の中のファイル(ステップガイド): CC BY-NC 4.0([LICENSE-CC-BY-NC-4.0](LICENSE-CC-BY-NC-4.0))。「おてもと大学」と出どころを示せば使えます。営利目的では使えません
- それ以外のファイル(コード、README など): MIT License([LICENSE](LICENSE))
- 「おてもと大学」の名前、ロゴ、キャラクターのイラスト: 上のどちらの対象にも入りません
