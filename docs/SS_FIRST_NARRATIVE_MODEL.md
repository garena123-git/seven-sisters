# SS-First Narrative Model — Pilot Specification

Status: EXPERIMENTAL / NON-CANONICAL / NOT APPROVED FOR CUTOVER
Base: main @ ee67a899c78a962673cfb622dbcd5007d495bd38
Purpose: test whether SEVEN SISTERS can operate through short-story production without legacy character slots.

## 1. Safety boundary

This pilot is isolated from canonical game state. It MUST NOT update:
- system/rotation_schedule.json
- system/world_state.json
- system/time_progression.json
- system/update_history.json
- gm/current_state.json or gm/day_plan.json
- records/diary_index.json, records/interaction_log.json, records/private_messages.json
- records/character_states/
- relationships/relationship_matrix.json
- existing episodes/published/ or episodes/index.json

Pilot artifacts live only under pilot/ss-first/. All pilot content is experimental and does not establish canonical events, commitments, character knowledge, relationship changes, or game-date progression.

Legacy ChatGPT character-slot automation is paused for the duration of the pilot. The separate GM/Visual Chronicle automation is not altered by this pilot branch. It must not be used to infer pilot progress.

## 2. Operating model

Narrative GM issues a Story Card. The assigned Author AI writes the whole scene, including ordinary dialogue and observable behavior for every participant. The other AI performs a lightweight continuity review, not an ownership or inner-state veto. Record actual author and reviewer identities; self-review must be labeled self-review and is not evidence of cross-AI rotation.

Author rotation is independent of character ownership:
- Pilot episode 001: ChatGPT
- Pilot episode 002: ChatGPT (actual author; corrected from the earlier inaccurate Muse attribution)
- The planned author rotation has not yet been demonstrated. Do not label an episode as Muse-authored or Muse-reviewed unless Muse actually produced that work or review.

The GM does not write story beats, dialogue, emotional outcomes, or character decisions. It selects participants, setting, activity, tone, constraints, and relevant continuity references.

## 3. Story Card

Required fields:
- card_id, game_date_label, time_window
- participants (2–4 canonical character IDs)
- location, activity, opening_state
- tone, constraints, avoid
- continuity_refs, variety_tags
- status

The opening_state must put all participants already in the scene. Do not spend the opening on invitation, acceptance, travel, or waiting unless that is the actual dramatic subject.

## 4. SS record

Use the Episode Theater beat model: narration, dialogue, action, inner_monologue. The pilot target is 800–1500 Japanese characters as requested; prioritize a complete readable scene over padding. Keep one primary location and one continuous time window by default.

Required metadata: episode_id, title, game_date_label, author_ai, story_card_id, participants, scenes, continuity_refs, fact_extraction, canonical_status, review.

Set canonical_status to experimental_noncanonical. Pilot files must never be copied into episodes/published or added to episodes/index.json before explicit cutover approval.

## 5. Fact Ledger

Each SS has a small derived ledger of 3–5 factual statements. Each fact must be supported by a scene beat and tagged:
- observed_event
- dialogue_fact
- knowledge_fact
- commitment_candidate
- relationship_event

A statement such as "I will bring sweets next time" is a dialogue fact, not an accepted commitment. A future commitment is accepted only when the story explicitly establishes mutual agreement, date/time window and activity consistent with existing commitment rules. The pilot does not write commitments into canonical interaction_log.

## 6. Continuity review

Peer AI returns:
- PASS: no evidenced contradiction found.
- BLOCK: specific contradiction with a source reference.
- ADVISORY: optional craft/voice suggestion.

Only evidence-backed contradictions block. Peer review does not require owner_ai approval and cannot reject ordinary dialogue merely because the character belongs to the other AI. Author makes revisions. GM checks the extracted facts and verifies pilot isolation.

## 7. Voice and character fidelity

Canonical character profiles remain authoritative. DIARY_VOICE_GUIDE is useful background but does not fully specify spoken dialogue. A separate dialogue voice guide is a pilot deliverable. Do not turn personality tendencies into mandatory beats. Do not flatten all characters into the author's default voice.

Major irreversible developments (confession, relationship formation/breakup, severe conflict, lasting personality change) are outside ordinary pilot cards and require a separately approved story direction.

## 8. Pilot cadence

Three consecutive game-date labels, six to nine SS total, approximately two or three per game date. Do not advance the canonical game_date. Labels are experimental anchors only and must not be represented as actual canonical time progression.

## 9. Evaluation

Score 1–5:
- dialogue enjoyment and natural back-and-forth
- voice distinguishability
- dialogue density / low setup overhead
- continuity accuracy
- cast/location/activity variety
- author/reviewer effort
- cross-episode hooks and continuity

GO requires no critical continuity breach, mean >=4 in enjoyment and voice distinguishability, and a manageable review burden. CONDITIONAL GO means revise and rerun. NO-GO means retain legacy data and reconsider the model.

## 10. Cutover is separate

No pilot result authorizes main changes, schedule changes, slot resumption, publication as canonical, or migration of old records. A separate explicit user approval is required for each cutover plan.
