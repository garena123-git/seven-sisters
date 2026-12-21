# GM SHADOW AUDIT REPORT TEMPLATE

このテンプレートは、GM Operationsのshadow実行を後から照合するためのレポート形式である。shadowタスクはread-onlyであり、このレポートは自動化タスクの実行結果・実行履歴に残す。`gm/operations_state.json`、world_state、rotation_schedule、day_plan、キャラクター記録へ監査のための書込みを行わない。

## Required fields

各起動で次を記録する。

| Field | Required value |
|---|---|
| `observed_at` | 実際の観測時刻。Asia/Tokyoのoffset付きISO 8601 |
| `checkpoint_type` | phase1_preflight / phase2_preflight / midpoint_review / game_day_close |
| `checkpoint_id` | `<type>:<game_date>` |
| `repository_head_sha` | 読み取ったmainの完全なcommit SHA |
| `wall_clock_real_date` | 現実のJST時計から得た日付 |
| `cursor_real_date` | world_state / gm/current_stateが指す次slotの日付 |
| `game_date` | 対象ゲーム内日 |
| `phase` | 対象phase |
| `cursor` | next_slot_index / current_turn_id / gm_phase |
| `schedule_check` | 対象schedule、8または16 slotのterminal状態 |
| `day_plan_check` | status、対象game_date、next_played_date、protected_dates、open_commitment_ids |
| `commitment_check` | accepted commitmentとday planの整合、未回答の提案との区別 |
| `close_check` | 該当する場合はgame_day_closed recordと次schedule・cursorの整合 |
| `expired_pending` | 候補slotのturn_id・実行窓終端・判定。shadowでは候補報告のみ |
| `result` | PASS / FAIL / NOT_APPLICABLE |
| `discrepancies` | 発見した不整合と停止理由。なければ空配列 |
| `read_only_confirmed` | shadow実行でGitHub write/commitを行っていないことをtrue/falseで明記 |

## Checkpoint-specific acceptance

- **phase1_preflight**: phase 1 slot-01開始前。cursor、schedule、migration、day_plan、当日の学校カレンダーを照合。
- **midpoint_review**: phase 1の8枠がterminal。game_dateは進まず、phase 2への引継ぎが一致。
- **phase2_preflight**: 同じgame_dateのphase 2 slot-01開始前。前半8枠がterminalで、day_planとGM lifecycle markerが一致。
- **game_day_close**: phase 1・2の16枠がterminal。ChatGPT Slotsによるclose後のgame_day_closed record、次game_date、次のphase schedule、cursor、次day_planが一致する場合は `game_day_close_observed` としてPASS。

## Safety rules

- `wall_clock_real_date` と `cursor_real_date` を混同しない。close後のcursorは同じ夜に翌日へ先行する場合がある。
- 正確なJST時計を取得できない場合は推測せずFAIL / clock_unavailableとする。
- checkpoint候補がまだ時刻条件を満たさない場合はNOT_APPLICABLEとし、PASSにしない。
- cursor、game_date、migration、schedule、day_plan、commitmentの不一致は、理由を推測で補わずFAILとして報告する。
- 1ゲーム日分のcutover証跡は、4種類すべてが同じgame_dateに対応し、異常が解消済みであることを確認する。
