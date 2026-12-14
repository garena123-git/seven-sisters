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

## When a slot is missed
At each scheduled invocation, inspect the schedule from the current next_slot_index up to (but not including) the invocation's own slot. Any earlier slot whose scheduled time has passed and is still pending must be finalized as skipped, in order, before the current AI processes its own slot. Each skipped slot gets its own atomic commit and advances exactly one slot/game date. After all overdue slots are resolved, execute the current scheduled slot normally. Never skip the currently scheduled slot before attempting it.

If a skip commit fails, stop immediately; do not process later slots. At the next invocation, resume from the still-pending oldest slot. Do not backfill or replay a slot after it is marked skipped.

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
