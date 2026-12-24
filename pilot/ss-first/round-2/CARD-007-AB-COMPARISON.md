# CARD-007 A/B Comparison — Round 2

Status: PRELIMINARY PAIR REVIEW COMPLETE / EXPERIMENTAL / NON-CANONICAL

## Purpose and controls

EP-PILOT-007 (ChatGPT) and EP-PILOT-008 (Muse) are mutually exclusive drafts written from the same CARD-007. They are not consecutive events and neither is continuity for the other. Both were reviewed by the other AI. This comparison records the controlled pair only; it does not select a winning model or authorize production cutover.

## Measured structure

| Measure | EP-PILOT-007 | EP-PILOT-008 |
|---|---:|---:|
| Author | ChatGPT | Muse |
| Japanese characters across beat text | 995 | 893 |
| Beats | 31 | 28 |
| Dialogue beats | 23 | 22 |
| Action beats | 4 | 5 |
| Narration beats | 4 | 1 |
| Dialogue share | 74.2% | 78.6% |
| Speaker turns | Hiyori 9 / Riko 7 / Sumire 7 | Hiyori 8 / Riko 7 / Sumire 7 |
| Fact Ledger items | 5 | 5 |
| Peer review | Muse: PASS WITH ADVISORY | ChatGPT: PASS with non-blocking ADVISORY |

Counts are derived from the stored episode JSON. Character counts are the sum of beat-text character lengths. Dialogue share is dialogue beats divided by total beats.

## Peer review outcomes

### EP-PILOT-007 — ChatGPT author, Muse reviewer

PASS WITH ADVISORY. Muse reported that the cast, setting, tone, Story Card constraints, and non-publication boundary were respected. All five Ledger items were reported as supported by the story beats; no unsupported additions or speculative facts were identified.

Non-blocking advisories:
1. The opening asks to record, but the start of recording is not explicitly shown before a recording list appears.
2. Sumire's polite register remains somewhat stiff; one softer phrasing could add nuance.
3. Fact extraction and Ledger wording are semantically aligned but not text-identical, which may reduce strict machine matching reliability.

No required revisions. The review was supplied in conversation and recorded in episode metadata; it is not a native GitHub review event. The reviewed target was PR head `765c8edccbbec4d5457cb46b879bfb4e59c37287`.

### EP-PILOT-008 — Muse author, ChatGPT reviewer

PASS with non-blocking ADVISORY. ChatGPT checked all 28 beats and all five Ledger entries. The Card constraints, cast, setting, non-canonical boundary, and lack of publication/transmission confirmation were respected.

Non-blocking advisory:
1. Candidate bookkeeping is slightly unclear: the scene names hit, footsteps, cleanup, shuttle-case lid, and net sounds, while the ending retains hit and footsteps and leaves the net as a pending third sound. Clarifying which candidates were dropped or superseded could improve the sequence.

No required revision. The review is recorded in the episode metadata and an existing GitHub review event.

## Preliminary comparative observations

- Both drafts satisfy the shared-card premise at a high level, keep the same three characters in the gym after practice, and leave the recording's public use undecided.
- Both give the three characters balanced speaking space. The measured dialogue turn distribution is close in both drafts.
- EP-PILOT-007 gives more room to narration and acoustic description. Its line about there being no such thing as a sound belonging only to the gym provides a clear small discovery and a reflective ending.
- EP-PILOT-008 is more dialogue-dense and action-led. Its final image of the unattended net moving again creates a more distinct atmospheric hook.
- The main shared craft risk is candidate bookkeeping: both drafts introduce more sound candidates than the final structure makes fully explicit.
- EP-PILOT-007 has an additional causal-clarity issue around when recording begins. EP-PILOT-008 handles the status of publication/transmission more explicitly, though that explicit line can feel slightly like a constraint reminder rather than organic dialogue.
- The current evidence does not establish an overall winner. The samples are short, and peer review identifies different local issues rather than a broad quality gap.

## Freeze decision

Freeze both EP-PILOT-007 and EP-PILOT-008 as reviewed comparison targets. Do not revise either draft before the pair comparison is treated as complete. Any later rewrite should be a separately labeled revision round so the original A/B evidence remains recoverable.

## Scope limits

- Both stories remain `experimental_noncanonical`.
- This document does not modify canonical character state, diaries, relationships, schedules, dates, published episodes, or Episode Theater indexes.
- This preliminary comparison does not replace the final Round 2 evaluation after EP-PILOT-009 through EP-PILOT-012 and their cross-AI reviews are complete.
