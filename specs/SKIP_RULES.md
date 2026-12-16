# SKIP RULES

## Purpose
A missed AI execution must not freeze the shared simulation. A scheduled slot ends as either \`committed\` or \`skipped\`; both are terminal outcomes that advance exactly one game date. A skipped slot is not retroactively replayed.

## Fixed schedule (Asia/Tokyo)
1. 06:00 ChatGPT — 桜庭乃々花 (student_A)
2. 08:00 Muse — 久遠すみれ (student_D)
3. 10:00 ChatGPT — 白瀬澪 (student_B)
4. 12:00 Grok — 水瀬透子 (student_G)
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
At each invocation, use the shared execution window defined in `system/rotation_schedule.json` and `scripts/rotation.js`: 60 minutes before through (but excluding) 60 minutes after each slot's scheduled JST time. The window start is inclusive and the end is exclusive. A slot is eligible only inside its own window. A pending slot becomes overdue only when JST current time is at or after that slot's window end—not merely when its scheduled time has passed. Before processing its own slot, an invocation may finalize only earlier pending slots whose windows have ended, in chronological order. Each skipped slot gets its own atomic commit and advances exactly one slot/game date. Never skip a slot whose window is still open, including a slot that is currently eligible for another AI. Never execute a slot outside its own window.

If a skip commit fails, stop immediately; do not process later slots. At the next invocation, resume from the still-pending oldest slot. Do not backfill or replay a slot after it is marked skipped.

If an AI invocation starts before its own window opens, it must not pre-emptively execute that slot. If it starts after its own window has closed, it must not backfill that slot; the next eligible AI invocation handles it as an overdue pending slot under the rules above. At the exact boundary, the ending slot is expired and the next slot's window is open.

The skip record must include:
- turn_id, real_date, game_date, owner_ai, character_id
- status: skipped
- reason_code: ai_execution_unavailable (unless a more precise non-sensitive operational reason is known)
- recorded_at and finalized_by
- narrative_note: "担当キャラクターはその日は静かに休養・自由時間を過ごした。特段の出来事は確定しない。"

## Narrative and authorship boundaries
- A skipped slot creates no character dialogue, thoughts, decisions, relationship changes, private messages, or personal diary entry.
- Do not invent illness, conflict, absence from school, broken promises, or interpersonal rejection. Default to a quiet day / rest / ordinary personal time without specifying a cause.
- Other characters may not infer the missed AI execution. They only know what they could naturally observe. Do not automatically make them notice or react.
- A skip is an operational record, not an in-world event unless a character could observe a specific fact.
- The AI update diary records the operational skip as metadata, never as character knowledge. The AI finalizing the skip records the operation under its own system/operator attribution; it must not impersonate the missed character's owner AI.

## Progression and daily close
- Mark the slot \`skipped\`, append one entry to \`system/update_history.json.skipped_turns\`, and advance world_state/current_state exactly one slot and one game date in the same atomic commit.
- A skipped slot counts toward the eight daily game dates and toward closing the real-world day's schedule.
- When slot 08 is skipped, the next day's slot 01 ChatGPT invocation first closes the prior day's batch and performs the GM daily review for all eight dates (including the skipped date), then begins the new day's preflight.
- A slot marked committed or skipped is immutable. Never replay, backfill, overwrite, or delete it. Late recovery is only for future slots.
- If skip-record commit fails, the slot remains pending and no date advances.
