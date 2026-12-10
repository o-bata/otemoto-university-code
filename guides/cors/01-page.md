# ステップ 01 200 なのに、ページでは読めない

## 目的

うさぎのページで動く `page.ts` から、端末の `main.ts` と同じ `fetch(apiUrl)` で API を呼び、結果をページに出す。API は 200 を返しているのに、ページでは本文を読めないことと、読めない理由は開発者ツールのコンソールにだけ出ることを見る。

変えるファイル: `story/cors/page.ts`

## 試す操作

リポジトリの最上位で実行する。

```
node story/cors/main.ts
```

## 確かめる場所と期待する結果

端末とブラウザの 2 か所で見る。

端末(アシスタントも実行して比べる): 00 と同じ出力が出れば成功。01 で変えたのはページの JavaScript だけなので、端末からは 00 と同じに読める。

```text
端末から API を呼ぶ(main.ts が api.ts で API を一時的に立てる)
  状態: 200
  Access-Control-Allow-Origin: 無い
  本文: {"owner":"うさぎ","carrots":3}
```

ブラウザ(受講者が自分の端末で見る): `serve.ts` が動いていなければ、受講者が自分の端末で、リポジトリの最上位から `node story/cors/serve.ts` を動かす。00 の自由実験で動かしたままなら、起動し直さずにその端末を見る。Chrome で http://127.0.0.1:8102/ を開く。`serve.ts` は止めるまで終わらないので、アシスタントは実行しない。03 まで動かしたままでよい。止めるときは `serve.ts` を動かした端末で Ctrl+C を押す。

ページに次のように出る。端末と同じ `fetch` なのに、ページでは「読めなかった」になる。

```text
うさぎのページ
このページのオリジン: http://127.0.0.1:8102
API: http://127.0.0.1:8103/carrots
読めなかった: TypeError: Failed to fetch
```

開発者ツールのコンソール(macOS は Option + Command + J、Windows と Linux は Ctrl + Shift + J で開く。開いた後にページを読み直す)に、次の文が出る。

```text
Access to fetch at 'http://127.0.0.1:8103/carrots' from origin 'http://127.0.0.1:8102' has been blocked by CORS policy: No 'Access-Control-Allow-Origin' header is present on the requested resource.
```

続けて、同じ要求が失敗したことを知らせる「net::ERR_FAILED」の行が出る(表示の形は Chrome のバージョンで変わる)。

`serve.ts` を動かした端末には、API が要求を受けて 200 を返したと出る(1 行目の番号は実行ごとに変わる。最後の 2 行はページを開くたびに出る)。

```text
(node:12332) ExperimentalWarning: stripTypeScriptTypes is an experimental feature and might change at any time
(Use `node --trace-warnings ...` to show where the warning was created)
上に ExperimentalWarning が出ても、型を取り除く Node.js の関数が試験段階だという知らせで、動きには関係しない
ブラウザで http://127.0.0.1:8102/ を開く。止めるときは Ctrl+C
API が GET /carrots を受けた。Origin: http://127.0.0.1:8102
  → 200 を返した。Access-Control-Allow-Origin: 無い
```

## 自由実験

どの実験もこのステップのコードのままから 1 か所だけ変えて試す。結果の目安はそのときのページと端末。別の番号を試す前に、直前の実験で変えた所だけを元に戻す。戻さないと前の変更が残り、目安と違う結果になる。元の中身はこのステップのタグにあり、`git show cors/v1/01:story/cors/<ファイル>` で見られる(例 `git show cors/v1/01:story/cors/page.ts`)。「次へ」は次のステップに進むので、戻すのには使えない。

1 と 2 はコードを変えず、開く URL だけを変える。3 は `page.ts` をアシスタントが変え、受講者がページを読み直して結果を伝える。どれも `serve.ts` は動かしたままでよい(`serve.ts` が動いていないとページは開けない。動かすのは受講者)。

1. API をアドレス欄で開く(コードは変えない): アドレス欄で API の URL http://127.0.0.1:8103/carrots を開く(00 の自由実験と同じ) → 画面に本文がそのまま出る。同じブラウザでも、アドレス欄で開けば見え、ページの JavaScript からは読めない。`serve.ts` の端末には「Origin: 無い」と出る
2. `localhost` で開く(コードは変えない): ページを http://localhost:8102/ で開く → 「このページのオリジン: http://localhost:8102」になり、「読めなかった」のまま。`serve.ts` の端末の Origin も `http://localhost:8102` になる
3. 届かない API を呼ぶ: `page.ts` の `apiUrl` のポートを 8103 から、何も待ち受けていない 8109 にして、ページを読み直す → ページには同じ「読めなかった: TypeError: Failed to fetch」が出る。`serve.ts` の端末には API の行が出ない。コンソールには CORS の文が出ず、「net::ERR_CONNECTION_REFUSED」の行が出る。JavaScript からは届かなかったのか、読ませてもらえなかったのかを見分けられない

## よくある疑問

### 端末と同じ `fetch` なのに、なぜページでは読めないの?

`main.ts` も `page.ts` も同じ `fetch(apiUrl)` を呼ぶ。違うのは、ページの JavaScript はブラウザの中で動くこと。ブラウザはほかのオリジンの応答をページの JavaScript に渡すかを、決まりに沿って決める。Node.js の `fetch` はこの決まりを持たず、`Origin` も付けない。

### API に届いているのに、なぜ読めないの?

ブラウザは要求を送り、応答も受け取る。そのうえで、API がこのページのオリジンを許していないので、本文を JavaScript に渡さない。`serve.ts` の端末の「200 を返した」は、API が応答を返したことを示している。

### なぜページに理由が出ないの?

ブラウザは JavaScript に理由を知らせない。API が止まっているときと同じ `TypeError` になる。自由実験 3 で見比べられる。理由はコンソールにだけ出る。

### コンソールはどう開くの?

Chrome では、macOS は Option + Command + J、Windows と Linux は Ctrl + Shift + J。開いた後にページを読み直すと、文が出る。

### ブラウザの拡張機能や起動オプションで、この決まりを止めればよいのでは?

止めると、そのブラウザでだけ読めるようになり、ページを開くほかの人のブラウザでは読めないまま。しかも止めている間は、どのサイトのページもほかのオリジンの応答を読めるようになり、ログインしているサイトの情報をほかのサイトのページに読まれうる。読ませたいなら、API の側で許すオリジンを返す。02 でする。

### 「net::ERR_FAILED」の行は何?

同じ要求が失敗したという知らせ。理由はその前の CORS の文にある。

### 端末の ExperimentalWarning は何?

型を取り除く Node.js の関数が試験段階だという知らせ。動きには関係しない。

### 「ポート … はほかのプログラムが使っている」と出た

前に動かした `serve.ts` が動いたままになっている。その端末で Ctrl+C を押して止めてから、もう一度動かす。00 の自由実験で動かしたままなら、新しく動かさずにその端末を見る。

### ページが開けない(「このサイトにアクセスできません」)

`serve.ts` が止まっている。リポジトリの最上位で `node story/cors/serve.ts` をもう一度動かす。

### `serve.ts` はアシスタントが動かさないの?

止めるまで終わらないので、受講者が自分の端末で動かす。アシスタントは `main.ts` だけを実行して、端末の出力を確かめる。

## ここまでの問い

フクロウの問い。答えは求めない。

フクロウ「API は 200 を返した。本文を止めたのは誰?」

## 初出の専門語

| 語 | 言い換え | 例えと、例えの後に指すコード |
| --- | --- | --- |
| オリジン | ページがどこから来たかを表す、`http`、ホスト名、ポートの 3 つの組。3 つが全部同じときだけ同じオリジン | ページの住所。コードでは `page.ts` の `location.origin` で、ページの「このページのオリジン: http://127.0.0.1:8102」。API の住所は 8103 なので、ページとは別の住所 |
| `fetch` | URL に要求を送り、応答を受け取る関数。ブラウザにも Node.js にもある | 窓口に頼みに行くこと。コードでは `main.ts` と `page.ts` の `fetch(apiUrl)` |
| 開発者ツールのコンソール | ブラウザが、ページの JavaScript の誤りや知らせを出す欄 | ブラウザの連絡帳。ページには出ない理由がここに書かれる。コードには無く、ブラウザが出す。01 では CORS の文 |
| `Origin` ヘッダー | ブラウザが要求に付ける、ページのオリジン | 頼みに行くときに名乗る住所。コードでは `serve.ts` の端末の「Origin: http://127.0.0.1:8102」。端末の `main.ts` は付けないので「無い」 |
