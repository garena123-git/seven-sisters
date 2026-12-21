# SKIP RULES

## Purpose
A missed AI execution must not freeze the shared simulation. A scheduled slot ends as either \`committed\` or \`skipped\`; both are terminal slot outcomes. A skipped slot advances the slot cursor but does not independently advance the game date. The game date closes only after all 16 slots (both phases) are terminal. A skipped slot is not retroactively replayed.

## Fixed schedule (Asia/Tokyo)
1. 06:00 ChatGPT — 桜庭乃々花 (student_A)
2. 08:00 Muse — 久遠すみれ (student_D)
3. 10:00 ChatGPT — 白瀬澪 (student_B)
4. 12:00 Muse — 水瀬透子 (student_G)
5. 14:00 Muse — 小鳥遊ましろ (student_E)
6. 16:00 ChatGPT — 天音ひより (student_C)
7. 18:00 Muse — 神谷莉子 (student_F)
8. 20:00 ChatGPT — 篠宮千紗 (teacher_T1)

## Shared execution window

- `system/rotation_schedule.json.slot_execution_window` is the machine-readable source of truth: `minutes_before: 60`, `minutes_after: 60`, `start_inclusive: true`, `end_exclusive: true`, timezone `Asia/Tokyo`.
- The eight daily windows are contiguous and non-overlapping: 05:00–07:00, 07:00–09:00, 09:00–11:00, 11:00–13:00, 13:00–15:00, 15:00–17:00, 17:00–19:00, and 19:00–21:00 JST.
- The slot's normal scheduled time remains unchanged. The window absorbs scheduler jitter; it does not change ownership, ordering, or the slot's game date.
- `scripts/rotation.js` defines and validates the same 60-minute rule. If documentation, runtime prompt, and machine-readable config disagree, stop and report the inconsistency rather than guessing.

## When a slot is missed
At each invocation, use the shared execution window defined in `system/rotation_schedule.json` and `scripts/rotation.js`: 60 minutes before through (but excluding) 60 minutes after each slot's scheduled JST time. The window start is inclusive and the end is exclusive. A slot is eligible only inside its own window. A pending slot becomes overdue only when JST current time is at or after that slot's window end—not merely when its scheduled time has passed. Before processing its own slot, an invocation may finalize only earlier pending slots whose windows have ended, in chronological order. Each skipped slot gets its own atomic commit and advances exactly one slot cursor only. It does not independently advance game_date or close a game day. Never skip a slot whose window is still open, including a slot that is currently eligible for another AI. Never execute a slot outside its own window.

If a skip commit fails, stop immediately; do not process later slots. At the next invocation, resume from the still-pending oldest slot. Do not backfill or replay a slot after it is marked skipped.

If an AI invocation starts before its own window opens, it must not pre-emptively execute that slot. If it starts after its own window has closed, it must not backfill that slot; the next eligible AI invocation handles it as an overdue pending slot under the rules above. At the exact boundary, the ending slot is expired and the next slot's window is open.

The skip record must include:
- turn_id, real_date, game_date, owner_ai, character_id
- status: skipped
- reason_code: ai_execution_unavailable (unless a more precise non-sensitive operational reason is known)
- recorded_at and finalized_by
- operational_note: "このslotでは担当キャラクターの行動・内面・出来事を確定していない。休養・自由時間などを作中事実として確定しない。"

## Narrative and authorship boundaries
- A skipped slot creates no character dialogue, thoughts, decisions, relationship changes, private messages, or personal diary entry.
- Do not invent illness, conflict, absence from school, broken promises, or interpersonal rejection. Default to a quiet day / rest / ordinary personal time without specifying a cause.
- Other characters may not infer the missed AI execution. They only know what they could naturally observe. Do not automatically make them notice or react.
- A skip is an operational record, not an in-world event unless a character could observe a specific fact.
- The AI update diary records the operational skip as metadata, never as character knowledge. The AI finalizing the skip records the operation under its own system/operator attribution; it must not impersonate the missed character's owner AI.

## Progression and game-day close
- Each game date has 16 slots: phase 1 (slot-01〜08, morning through end of classes) and phase 2 (slot-09〜16, after school through bedtime). Each real-world date still executes eight slots; the second real-world date uses the same game_date as the preceding phase-1 date.
- Every committed or skipped slot is terminal and immutable. A skip appends exactly one entry to system/update_history.json.skipped_turns and advances only the slot cursor. It does not independently advance game_date.
- Phase 1 slot-08 completion triggers a midpoint GM review only. It does not close the game day or advance game_date.
- The game day closes only when all 16 slots are committed or skipped and phase 2 slot-16 is terminal. The phase-2 close, world_state/current_state, rotation progress, time-progression history, and next day-plan application must be committed atomically.
- Before phase 1 begins, ChatGPT GM records days_until_next_played_day (integer 1–7), target date, skipped calendar dates, rationale, and protected commitments/events in gm/day_plan.json. Actual skipped calendar dates equal days_until_next_played_day - 1.
- GM must not skip a confirmed commitment, fixed school event, examination, or other protected date. If a new confirmed commitment is created during either phase, GM may shorten the plan and append a revision; GM must never extend the plan after phase 1 begins.
- A value of 1 means the next calendar day is played (zero skipped dates). A value of 7 means the date seven days later is played (six skipped dates).
- During skipped calendar dates, do not create character turns, dialogue, thoughts, decisions, relationship changes, personal diaries, or invented daily events. Apply only fixed calendar facts and the GM's explicit time-advance record.
- Legacy migration: historical one-slot/one-game-date schedules and their statuses remain immutable. The migration boundary is already closed: system/time_progression.json and system/rotation_schedule.json must both show migration.status=active, pending_legacy_turn_id=null, and legacy_closed_turn_id=2026-12-17:slot-08. Do not repeat migration closure, reclassify the legacy slot, or rewrite historical schedules. If these fields disagree, stop and report the inconsistency before changing any slot.
- If a skip commit fails, stop immediately; no slot cursor or game date advances. A committed/skipped slot is never replayed, backfilled, overwritten, or deleted.


## ユーザー明示指示による例外的な遅延補完
通常は実行窓を過ぎたslotをバックフィルせず、skippedとして確定する。ただしユーザーが特定の未確定slotと担当キャラクターの更新を明示的に依頼した場合に限り、ChatGPT GMは当該slotだけを一度限りの遅延補完としてcommittedにできる。元のturn_id・real_date・game_dateを保持し、schedule・update_history・AI更新日誌の各記録にrecovery.type=user_authorized_late_recovery、authorized_by、authorized_at、executed_outside_normal_windowを記録する。これは他の期限切れslotのバックフィル許可ではなく、通常の実行許容時間や固定順を変更しない。


## GM Operations移行時の責任分担
- `gm/operations_state.json` が `mode: "shadow"` の間、独立GMタスクは期限切れslotを検出・報告するだけで、slot statusやcursorを変更しない。既存の「次の適格AI起動が古い順にskipを確定する」規則を維持する。
- `mode: "active"` へ切り替えた後は、GM Operationsが04:00/22:00の実行時に期限切れpendingを古い順で検出し、各slotを独立した原子的コミットでskip確定してからレビューする。
- active運用でも、slot AIによる期限切れskipは障害時のfallbackとして残す。ただし既にterminalになったslotには触れず、GMとslot AIで同じslotを二重確定しない。
- skipの内容・知識境界・日付進行制約は本書とTIME SYSTEM v2.0を維持する。GM Operationsはskipを理由にキャラクターの内面、台詞、個人日記、関係性変化を創作しない。


## Active mode cursor sentinel

Active運用のGM skipも1回につき最古の期限切れpending slotを1件だけ確定し、schedule、update_history、world_state、gm/current_stateを同一commitに含める。commit後は最新mainを再取得して残りを再判定する。

phase 1 slot-08がskipでterminalになったときは次real_dateのphase 2 slot-01へ進め、game_dateを維持する。phase 2 slot-08がskipでterminalになったときはgame_dateを進めず、同一phase 2 schedule上のnext_slot_index=8 / current_turn_id=slot-08 / gm_phase=awaiting_game_day_close / status=awaiting_gm_closeを保持する。これはclose-wait sentinelであり、GM Operationsだけが16 slot reviewと次game_dateへのcloseを実行できる。詳しくは `specs/GM_OPERATIONS.md`。


## Skip note compatibility

新規skip recordでは `operational_note` を使用し、slotが物語上の出来事を確定していないことだけを示す。旧記録の `narrative_note` は履歴互換のため変更・削除しないが、今後のキャラクター知識・日記・共有事実の根拠に流用してはならない。
