# ROTATION

## 枠
- ChatGPT: student_A, student_B, student_C, teacher_T1
- Muse: student_D, student_E, student_F
- Grok: student_G

## 生成条件
- 8人を各1回含む。
- 同一AIの連続は最大2枠。
- 前日最終枠と当日最初枠の担当AIは異なる。
- 日付をseedとした決定的な生成を行う。
- 生成結果はその日の最初のターン開始前に保存し、再生成しない。

## 推奨アルゴリズム
1. 8つのcharacter_idを候補配列にする。
2. `date + rotation_algorithm_version` をseedにした固定PRNGで候補順をシャッフルする。
3. 制約を満たす順列をバックトラッキングで探索する。
4. 条件を満たす最初の順列を採用する。
5. その日の `rotation_schedule.json` に全枠を保存する。
6. 解が見つからない場合は実行を停止し、GMがアルゴリズムを確認する。既存予定を勝手に変更しない。

この条件は、各キャラクターの担当AI数が4/3/1であるため実現可能。日ごとにseedが変わることで順序も変わる。
