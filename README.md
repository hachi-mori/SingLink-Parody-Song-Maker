# シングリンク～かえうたずんだもん～

## Web版

[公開版を開く](https://hachi-mori.github.io/SingLink-Parody-Song-Maker/) · [固定4問デモ](https://hachi-mori.github.io/SingLink-Parody-Song-Maker/?demo=1) · [開発・ローカル教材の利用ガイド](web/README.md)

自作335問のオノマトペクイズとカラオケ学習を提供します。歌声生成の既定はGoogle Cloud Runです。手元の教材JSONも読み込めます。合成時は音符と歌唱用の読みをSingLink専用Worker経由で送信します。タイトル画面で「このPCのVOICEVOX」を選ぶと、ローカルで合成できます。単体の教材はタブを閉じると破棄されます。複数の体験セットをまとめたJSONはこのブラウザに保存され、タイトル画面でセットを選び直せます。生成履歴はこのブラウザ内に保存・削除できます。

GitHub Pagesのルートと `/openai-build-week/` は、`main` から作成した同じ監査済みビルドを公開します。公開用辞書は335件の承認済み内容と照合してから配信します。

## 以前のWindows版

以下はC++ / Siv3D版の案内です。

### アプリ開発メンバー
 - 💻プログラム：はちもり
 - 🎨デザイン：りょつ

### 遊ぶ前の準備
- Windows PC を用意する
- **[VOICEVOX](https://voicevox.hiroshiba.jp/)** アプリ（無料）をインストールして起動しておく
- **[リリース](https://github.com/hachi-mori/SingLink-Parody-Song-Maker/releases/tag/v1.0)** からダウンロードした zip を解凍し、exe を起動する

---

## あそびかた➀：おさかなずんだもん

とうほくプロコン2025 テーマ部門「魚好きを増やせ！」のエキシビション～OVER15作品プレゼンテーション～用に作成しました。

### できること
お題にあわせて魚の名前を入力すると、ずんだもんが「オリジナルおさかなソング」を歌ってくれます。  
「おいしいおさかなは？」のような問いに答えるだけで、簡単にオリジナルの曲が作れます。

### あそびかた
1. タイトル画面であそぶ曲を選ぶ
2. 画面に出るお題に、魚の名前を入力して Enter
3. 入力した内容をもとに、ずんだもんの歌が生成されて再生される

### 入力のポイント
- ひらがなで入力してください
- できるだけ短い魚の名前だと入力しやすいです
- 1問ごとに制限時間があります

### スクリーンショット
<img width="1920" height="1080" alt="howtoplay" src="https://github.com/user-attachments/assets/f1840d75-803b-46b7-8268-179f57fffbeb" />
<img width="1915" height="1077" alt="image" src="https://github.com/user-attachments/assets/3f237d91-6055-41d9-8ba4-28ce720c29a1" />
<img width="1912" height="1077" alt="image" src="https://github.com/user-attachments/assets/761e3b21-4911-4447-a1d7-2c9f0cb674c2" />
<img width="1906" height="1068" alt="image" src="https://github.com/user-attachments/assets/e828ef5c-9446-4d1c-8b8f-d5ef3ebd85ea" />
<img width="1909" height="1068" alt="image" src="https://github.com/user-attachments/assets/f78f83be-6128-44e5-8897-37ba66e421e3" />

---

## あそびかた➁：おたんじょうびずんだもん

### できること
入力した名前やメッセージをもとに、ずんだもんが「おたんじょうびソング」を歌ってくれます。  
誕生日のお祝い用に、短い替え歌を手軽に作って再生できます。

### あそびかた
1. タイトル画面で「ハッピーバースデー」を選ぶ
2. 画面の案内にそって、お祝いしたい相手の名前を入力して Enter
3. 入力内容を反映した歌が生成され、伴奏つきで再生される

### 入力のポイント
- ひらがなで入力してください
- 名前は短めにするとテンポよくまとまります

### スクリーンショット
<img width="1922" height="1112" alt="image" src="https://github.com/user-attachments/assets/9c9a551f-0367-42fe-b321-693c5aaafe2a" />
<img width="1922" height="1112" alt="image" src="https://github.com/user-attachments/assets/e1889cce-122f-40b7-9202-fe35dce13fbb" />
<img width="1922" height="1112" alt="image" src="https://github.com/user-attachments/assets/87959018-bcc9-4fe4-b3fd-e4673aa3c541" />


