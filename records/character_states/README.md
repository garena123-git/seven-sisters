# Character state snapshots

このディレクトリには、各キャラクターの現在の人格状態スナップショットを保存する。

- ファイル名: \`<character_id>.json\`
- 形式・運用: [人格状態スナップショット仕様](../../specs/CHARACTER_STATE_SNAPSHOT.md)
- 現在は初期状態作成前のため、キャラクター別JSONはまだ置かない。ディレクトリが空でも正常である。
- 初期状態は通常ターンとは別枠で、物語・ゲーム内日付を進めずに、各担当AIが自分の担当分だけ作成する。
- ChatGPT担当: student_A / student_B / student_C / teacher_T1
- Muse担当: student_D / student_E / student_F / student_G
- 他AI担当のファイルを代作・更新しない。

このリポジトリはPublicであり、ここに保存した内容はGitHub上で公開される。人格状態ファイルはObserver ConsoleのPages配信物からは除外するが、リポジトリ上の秘匿性を保証するものではない。
