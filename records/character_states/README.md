# Character state snapshots

このディレクトリには、各キャラクターの現在の人格状態スナップショットを保存する。

- ファイル名: <character_id>.json
- 形式・運用: specs/CHARACTER_STATE_SNAPSHOT.md
- 初期状態は担当AIごとに順次作成する。ファイルがないキャラクターがある場合は、担当AIが通常ターンと別枠で作成する。
- ChatGPT担当: student_A / student_B / student_C / teacher_T1
- Muse担当: student_D / student_E / student_F / student_G
- 担当AIは自分の担当分だけを作成・更新する。他AI担当分を代作・更新しない。
- 初期状態作成やレビューだけでは、物語・ゲーム内日付・slotを進めない。

このリポジトリはPublicであり、ここに保存した内容はGitHub上で公開される。人格状態ファイルはObserver ConsoleのPages配信物からは除外するが、リポジトリ上の秘匿性を保証するものではない。