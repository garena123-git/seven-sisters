# SS-first Pilot — Round 2 Plan

Status: IN PROGRESS / EXPERIMENTAL / NON-CANONICAL / NO CUTOVER

## Objective

Test author-style differences under a controlled shared prompt, while balancing ChatGPT and Muse authorship and requiring cross-AI peer review for every story. Round 2 is a six-story experiment over three isolated pilot-day labels. It does not advance or alter canonical game time.

## Story allocation

| Pilot day | Episode | Card | Author | Peer reviewer | Purpose |
|---|---|---|---|---|---|
| PILOT-R2-DAY-1 | EP-PILOT-007 | CARD-007 | ChatGPT | Muse | Controlled A/B pair, version A |
| PILOT-R2-DAY-1 | EP-PILOT-008 | CARD-007 | Muse | ChatGPT | Controlled A/B pair, version B |
| PILOT-R2-DAY-2 | EP-PILOT-009 | CARD-008 | ChatGPT | Muse | Library sound / observation |
| PILOT-R2-DAY-2 | EP-PILOT-010 | CARD-009 | Muse | ChatGPT | Umbrella stand / small practical problem |
| PILOT-R2-DAY-3 | EP-PILOT-011 | CARD-010 | Muse | ChatGPT | Original piano phrase / subtle care |
| PILOT-R2-DAY-3 | EP-PILOT-012 | CARD-011 | ChatGPT | Muse | Improvised game / playful group dynamics |

Target author balance: ChatGPT 3, Muse 3. Target peer-review balance: ChatGPT 3, Muse 3. All six stories require a reviewer other than the author. Self-review does not satisfy the peer-review requirement.

## Controlled A/B design

EP-PILOT-007 and EP-PILOT-008 use the exact same CARD-007. They are mutually exclusive comparison drafts, not two events in a shared sequence. Neither version may cite the other as continuity. The comparison evaluates voice, pacing, character interaction, scene progression, surprise, and ending resonance while holding the prompt constant. Differences in length or beats are not automatically defects if the 800–1,500 Japanese-character target and scene completeness are respected.

## Author/reviewer provenance

- Record actual author_ai and reviewer_ai values only when the work or review was actually performed by that AI.
- Muse participation must not be inferred from a label, writing style, GitHub account, or planned assignment.
- In this ChatGPT environment, Muse cannot be invoked directly as a connected authoring tool. Muse-authored drafts and reviews must be supplied by Muse and then recorded as conversation-reported evidence unless an actual independent platform event is available.
- If a planned Muse contribution is not received, leave the episode pending; do not substitute ChatGPT text and mislabel it as Muse.
- A GitHub account login is not cryptographic proof of which AI authored or reviewed content.

## Fact Ledger quality gate

For every ledger fact:
1. Identify the exact source beat in the episode.
2. Ensure the statement does not exceed what the beat establishes.
3. Keep proposal, intention, observation, action, agreement, and commitment distinct.
4. Do not infer a character's knowledge or internal state from information available only to the author or GM.
5. If no direct beat supports the fact, omit it.
6. Count 3–5 facts only when that many useful facts are actually supported; never pad the ledger.

Each ledger uses a source_scene and unique fact_id. Reviewer must check every fact, not merely sample a few.

## Quality and workload capture

For each episode record:
- Authoring revision count, if known.
- Peer-review rounds and whether any change was required.
- Workload estimate only when supplied by the participant; do not retrospectively invent elapsed time.
- Character voice, dialogue naturalness, continuity, and scene/card compliance.

After all six stories are complete, compare the two CARD-007 versions side by side and assess the remaining four stories individually. Round 2 must report enjoyment, voice distinguishability, dialogue density, continuity/ledger accuracy, variety, cross-episode hooks, and workload evidence.

## Safety boundary

- All Round 2 files remain under pilot/ss-first/.
- All records use experimental_noncanonical status.
- Do not modify main, canonical diaries, interaction logs, character states, relationships, game dates, published episodes, or Episode Theater indexes.
- Do not merge PR #7 or PR #8.
- Do not enable canonical writes or resume legacy ChatGPT slots.
- The Round 1 and Round 2 pilot-day labels are separate experimental labels, not actual game-date progression.
