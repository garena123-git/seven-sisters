# ROTATION

## 枠
- ChatGPT: student_A, student_B, student_C, teacher_T1
- Muse: student_D, student_E, student_F, student_G（透子は2026-12-17にGrokから引き継ぎ）

## 日付モデル
- real_dateは現実世界の処理日で、1日分の8枠を束ねる。
- game_dateは各更新が描くゲーム内日付。
- 1枠 = ゲーム内1日。1現実日 = 8枠 = ゲーム内8日。
- 8枠のgame_dateは連続日付。次のreal_dateの先頭game_dateは前スケジュールのlast_game_dateの翌日。
- turn_idはREAL_DATE:slot-NNとし、各slotにreal_dateとgame_dateを明示する。

## 固定順
- 担当AI・キャラクター・時刻の順序は毎日固定し、`scripts/rotation.js` と `system/rotation_schedule.json.fixed_daily_order` を正本とする。
- 2026-12-17以降の現行配分はChatGPT 4枠、Muse 4枠。水瀬透子（student_G）はMuse担当。
- 2026-12-17以前の確定済みスケジュールにあるGrok表記は当時の担当履歴として保持し、書き換えない。
- 生成結果はその日の最初のターン開始前に保存し、確定済み日程を再生成しない。

## 実装
scripts/rotation.jsが決定的な生成器を提供する。
```bash
node scripts/rotation.js REAL_DATE [前日最終AI] [FIRST_GAME_DATE]
node scripts/rotation.js 2026-12-14 null 2026-04-01
```

scheduleはreal_date、first_game_date、last_game_date、algorithm_version、seed、previous_day_last_owner、slotsを持つ。各slotはslot_index、turn_id、real_date、game_date、character_id、owner_ai、statusを持つ。

生成コマンドは標準出力のみで、保存済み日程を自動変更しない。生成結果を確認してsystem/rotation_schedule.jsonへ保存する。既存予定を勝手に再生成・上書きしない。


## 実行許容範囲（全AI共通）
- `system/rotation_schedule.json.slot_execution_window` が正本であり、Asia/Tokyoで予定時刻の前後60分を許容する。
- 開始時刻は含み、終了時刻は含まない。例：06:00枠は05:00以上07:00未満。
- 8枠の窓は連続・非重複であり、順序と担当は固定のまま。
- 予定時刻を過ぎても許容範囲内なら、その担当AIの実行機会は有効。許容範囲が閉じるまではpendingのままとし、後続AIはスキップしてはならない。
- 許容範囲終了後のpending枠は、後続AIがSKIP_RULESに従って1件ずつ確定する。終了後のバックフィルは禁止。
- `scripts/rotation.js` と `scripts/validate.js` が60分ルールと窓の連続性を検証する。
