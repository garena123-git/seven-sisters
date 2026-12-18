# ROTATION

## 担当と固定順（Asia/Tokyo）

| slot | 時刻 | 担当AI | キャラクター |
|---|---:|---|---|
| 01 | 06:00 | ChatGPT | 桜庭 乃々花（student_A） |
| 02 | 08:00 | Muse | 久遠 すみれ（student_D） |
| 03 | 10:00 | ChatGPT | 白瀬 澪（student_B） |
| 04 | 12:00 | Muse | 水瀬 透子（student_G） |
| 05 | 14:00 | Muse | 小鳥遊 ましろ（student_E） |
| 06 | 16:00 | ChatGPT | 天音 ひより（student_C） |
| 07 | 18:00 | Muse | 神谷 莉子（student_F） |
| 08 | 20:00 | ChatGPT | 篠宮 千紗（teacher_T1） |

担当順・時刻は毎日固定。現在のstudent_G担当はMuse。2026-12-17以前のGrok等のowner_ai表記は過去の担当履歴として保持し、書き換えない。

## GM Operations（キャラクターslotとは独立）
GMはslot-01〜08のいずれにも含めず、Asia/Tokyoの04:00（preflight）と22:00（中間・終日レビュー）に独立タスクで実行する。GM実行状態は `gm/operations_state.json` が正本。
現在はshadow移行期間のため、新GMタスクは読み取り専用で、既存ChatGPT Slotsが従来のGM更新を継続する。shadow検証後のactive cutoverまでは、キャラクターslotの時刻・担当・turn_id・game_dateを変更しない。

## 日付モデル — TIME SYSTEM v2.0

- real_dateは現実世界の処理日、game_dateは物語内の日付。両者を混同しない。
- 1 real_dateにつき8枠を実行する。slot_indexは各real_date内で0〜7。
- 1 game_dateは16枠で構成する。前半phase（game_day_slot_index 1〜8）は朝〜授業終了、後半phase（9〜16）は放課後〜就寝。
- 連続する2つのreal_dateが同じgame_dateを共有する。前半の日の翌real_dateに後半を実行する。
- 各phaseで同じ固定担当順を繰り返す。turn_idは従来どおりREAL_DATE:slot-NNとし、過去のturn_id・履歴を変更しない。
- 前半slot-08の確定後は中間GMレビューを行い、次のreal_dateの後半phaseへ移る。ここではgame_dateを進めない。
- 後半slot-16を含む16枠すべてがcommittedまたはskippedになった場合に限りゲーム内日を閉じる。次のgame_dateはgm/day_plan.jsonに事前記録されたnext_played_dateとする。
- days_until_next_played_dayは1〜7。実際にスキップする日数は値−1。固定行事・試験・acceptedの約束など保護対象日を飛び越えない。スキップ日にはキャラクターターンや個人日記を作らない。

## 実行許容範囲

- system/rotation_schedule.json.slot_execution_windowとscripts/rotation.jsを正本とする。
- 各slotは予定時刻の60分前以上、60分後未満のJST時間帯だけ実行できる。開始境界は含み、終了境界は含まない。
- 8つの時間窓は連続・非重複：05:00–07:00、07:00–09:00、09:00–11:00、11:00–13:00、13:00–15:00、15:00–17:00、17:00–19:00、19:00–21:00。
- 許容範囲はスケジューラーの揺れを吸収するもので、担当順・所有権・game_dateを変更しない。
- 自分のslotを許容範囲外で実行しない。先行pending slotは許容範囲の終了後に限り、古い順にskippedとして確定する。skippedはslotをterminalにするだけで、game_dateを単独で進めない。

## 日付進行と状態同期

- current_state（gm/current_state.json）とworld_stateは同じcurrent_real_date・current_game_date・current_phase・next_slot_index・current_turn_idを指すように保つ。current_phaseはrotation_scheduleの該当real_dateのphaseとも一致させる。
- 通常slotまたはskipの確定ごとに、該当slotをterminalにし、カーソルを次slotへ進める。slot-08後は次real_dateの同じgame_dateの後半phaseへ移る。
- phase 2 slot-08（game_day_slot_index 16）の確定後、16枠全体の終日レビューを行う。すべてterminalであり、day planがcurrent game_dateと一致することを確認してから、day planのnext_played_dateを適用する。
- game-day closeでは、適用したday planの内容をtime_progression.progression_historyへ追記し、次game_dateのphase 1・phase 2 scheduleを連続するreal_dateで作成し、次game_date用のday planをphase 1 slot-01の前に用意する。world_state/current_state/rotation_schedule/time_progression/day_planの進行状態は同じ原子的コミットに含める。
- phase 2 slot-08が期限切れpendingとしてskipされる場合も、skip確定と16枠の終日close条件が満たされたときの日付進行を同一コミットで行う。
- 16枠のいずれかがpending、または計画・状態・履歴に矛盾がある場合はgame_dateを進めず、原因を報告する。

## 移行状態

旧方式の履歴は不変。TIME SYSTEM v2.0への移行は完了している。system/time_progression.jsonとsystem/rotation_schedule.jsonのmigrationはactive、pending_legacy_turn_idはnull、legacy_closed_turn_idは2026-12-17:slot-08で一致しなければならない。移行処理を再実行しない。

## schedule生成

scripts/rotation.jsは決定的なschedule生成・検証機能を提供する。

```bash
node scripts/rotation.js REAL_DATE GAME_DATE morning
node scripts/rotation.js REAL_DATE GAME_DATE afternoon
```

生成結果は、既存の確定履歴・既存scheduleを上書きせずに確認してから追加する。既存予定を無断で再生成しない。
