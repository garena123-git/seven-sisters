# ROTATION

## 枠

- ChatGPT: student_A, student_B, student_C, teacher_T1
- Muse: student_D, student_E, student_F
- Grok: student_G

## 生成条件

- 8人を各1回含める。
- 同一AIの連続は最大2枠。
- 前日最終枠と当日最初枠の担当AIは異なる。
- 日付とアルゴリズムバージョンをseedにした決定的な生成を行う。
- 生成結果はその日の最初のターン開始前に保存し、再生成しない。

## 実装

\`scripts/rotation.js\` が依存パッケージ不要の決定的な生成器を提供する。

\`\`\`bash
node scripts/rotation.js YYYY-MM-DD [前日最終AI]
\`\`\`

出力形式は次のとおり。

- \`game_date\`: 対象日
- \`algorithm_version\`: 生成アルゴリズムのバージョン
- \`seed\`: 日付とバージョンから得た固定seed
- \`previous_day_last_owner\`: 前日最終枠の担当AI
- \`slots\`: 8枠。slot_index、turn_id、character_id、owner_ai、statusを持つ

生成器は日付・バージョンから固定PRNGで候補順を作り、バックトラッキングで制約を満たす順列を探索する。同じ入力なら同じ順序を返す。

## 保存と再実行

生成コマンドは標準出力のみで、ファイルを自動変更しない。生成結果を確認したうえで \`system/rotation_schedule.json\` の \`schedule_by_real_date\` に保存する。保存済みの日程は再生成・上書きしない。

## 失敗条件

解が見つからない場合、または保存済み日程が制約違反の場合は実行を停止する。既存予定を勝手に変更しない。
