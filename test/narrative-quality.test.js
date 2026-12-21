"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const q = require("../scripts/narrative-quality");
function assessment(date, scores = {}, id = date) {
  const dimensions = {};
  for (const key of q.DIMENSIONS) dimensions[key] = { score: scores[key] === undefined ? 3 : scores[key], confidence: "high", note: "評価メモ", evidence_refs: ["records/interaction_log.json#event_id=INT-" + id + "-" + key] };
  return { assessment_id: "NQA-" + id, game_date: date, assessed_at: date + "T22:00:00+09:00", assessor: "GM", dimensions, qualitative_summary: { strengths: ["良い点"], risks: ["観察点"] } };
}
test("quality assessment accepts public evidence and rejects private inner-state evidence", () => {
  assert.deepEqual(q.validateQualityAssessment(assessment("2026-05-01")), []);
  const unsafe = assessment("2026-05-01"); unsafe.dimensions.love.evidence_refs = ["records/private_diary_replies.json#reply_id=secret"];
  assert.ok(q.validateQualityAssessment(unsafe).some(x => x.includes("許可されていない情報源")));
});
test("quality snapshot uses the latest assessment per game date and keeps weighted dimensions separate", () => {
  const rows = [assessment("2026-05-01", { yuri: 4, love: 3, comedy: 2, story: 4 }, "a"), assessment("2026-05-02", { yuri: 4, love: 3, comedy: 2, story: 4 }, "b"), assessment("2026-05-03", { yuri: 4, love: 3, comedy: 2, story: 4 }, "c"), assessment("2026-05-03", { yuri: 5, love: 3, comedy: 2, story: 4 }, "d")];
  const snapshot = q.buildQualitySnapshot(rows, { playedGameDates: ["2026-05-01", "2026-05-02", "2026-05-03"] });
  assert.equal(snapshot.assessment_count, 3); assert.equal(snapshot.dimensions.yuri.latest_score, 5); assert.equal(snapshot.dimensions.yuri.windows[3].average, 4.33); assert.equal(snapshot.weighted_orientation_score, 3.8);
});
test("trends require a full three-game-date sample and only create conservative suggestions", () => {
  const short = q.buildQualitySnapshot([assessment("2026-05-01"), assessment("2026-05-02")], { playedGameDates: ["2026-05-01", "2026-05-02"] }); assert.equal(short.dimensions.yuri.windows[3].status, "insufficient_data");
  const rows = [assessment("2026-05-01", { yuri: 2, love: 2, comedy: 1, story: 2 }, "a"), assessment("2026-05-02", { yuri: 2, love: 2, comedy: 1, story: 2 }, "b"), assessment("2026-05-03", { yuri: 2, love: 2, comedy: 1, story: 2 }, "c")];
  const suggestions = q.suggestInterventions(q.buildQualitySnapshot(rows, { playedGameDates: ["2026-05-01", "2026-05-02", "2026-05-03"] }));
  assert.deepEqual(suggestions.map(x => x.dimension).sort(), ["comedy", "love", "story", "yuri"]); assert.ok(suggestions.every(x => x.action === "proposal_only")); assert.ok(suggestions.every(x => /担当AIに委ねる/.test(x.note)));
});
test("interventions cannot change relationship or character state, and apply only in active GM mode", () => {
  const proposal = q.createInterventionProposal({ proposal_id: "NQP-2026-05-03-yuri", game_date: "2026-05-03", dimension: "yuri", trigger: "watch", objective: "自然な会話機会", stimulus_type: "shared_connection_opportunity", intensity: "light", evidence_refs: ["records/interaction_log.json#event_id=INT-123"], parameter_adjustments: { shared_opportunity_level: 2 }, created_at: "2026-12-21T22:00:00+09:00" });
  assert.throws(() => q.createInterventionProposal({ ...proposal, parameter_adjustments: { romantic_interest: 20 } }), /許可されていないパラメータ/);
  const queue = { schema_version: "1.0", proposals: [proposal] }; const approved = q.recordInterventionDecision(queue, proposal.proposal_id, "approve", "GM", "2026-12-21T22:01:00+09:00");
  const state = { schema_version: "1.0", assessment_policy: { weighted_score_is_diagnostic_only: true }, assessments: [], active_parameters: { shared_opportunity_level: 1, episode_pitch_cadence: "normal", group_scene_variety: "normal" }, intervention_history: [] };
  assert.throws(() => q.applyApprovedParameters(state, approved.proposals[0], { gmMode: "shadow", recordedAt: "2026-12-21T22:02:00+09:00" }), /active mode/);
  const applied = q.applyApprovedParameters(state, approved.proposals[0], { gmMode: "active", recordedAt: "2026-12-21T22:02:00+09:00" });
  assert.equal(applied.active_parameters.shared_opportunity_level, 2); assert.equal(applied.assessments.length, 0);
});
test("intervention proposals require GM approval metadata and are marked applied separately", () => {
  const proposal = q.createInterventionProposal({ proposal_id: "NQP-2026-05-04-story", game_date: "2026-05-04", dimension: "story", trigger: "watch", objective: "既存の話題を活かす", stimulus_type: "story_variety_and_payoff", intensity: "moderate", evidence_refs: ["episodes/published/EP-2026-05-03-001.json#scene=S01"], created_at: "2026-12-21T22:00:00+09:00" });
  const queue = { schema_version: "1.0", proposals: [proposal] };
  assert.throws(() => q.recordInterventionDecision(queue, proposal.proposal_id, "approve", "Muse", "2026-12-21T22:01:00+09:00"), /GM actor/);
  const approved = q.recordInterventionDecision(queue, proposal.proposal_id, "approve", "GM", "2026-12-21T22:01:00+09:00");
  const applied = q.markInterventionApplied(approved, proposal.proposal_id, "2026-12-21T22:02:00+09:00"); assert.equal(applied.proposals[0].status, "applied");
});
test("quality state rejects character-specific fields", () => {
  const state = { schema_version: "1.0", assessments: [], active_parameters: {}, relationship_views: [] };
  assert.ok(q.validateQualityState(state).some(x => x.includes("個人状態・関係性")));
});

test("only game dates closed by the 16-slot GM record enter quality windows", () => {
  const history = { committed_turns: [], skipped_turns: [] };
  for (const day of ["2026-12-18", "2026-12-19"]) for (let slot = 1; slot <= 8; slot++) history.committed_turns.push({ game_date: "2026-05-03", turn_id: day + ":slot-" + String(slot).padStart(2, "0") });
  const progression = { progression_history: [{ event: "game_day_closed", status: "completed", game_date: "2026-05-03", real_date: "2026-12-19", turn_id: "2026-12-19:slot-08" }] };
  assert.deepEqual(q.derivePlayedGameDates({ timeProgression: progression, updateHistory: history }), ["2026-05-03"]);
  history.committed_turns.pop();
  assert.deepEqual(q.derivePlayedGameDates({ timeProgression: progression, updateHistory: history }), []);
  const badClose = { progression_history: [{ ...progression.progression_history[0], real_date: "2026-12-20", turn_id: "2026-12-19:slot-08" }] };
  assert.deepEqual(q.derivePlayedGameDates({ timeProgression: badClose, updateHistory: { committed_turns: [...history.committed_turns, { game_date: "2026-05-03", turn_id: "2026-12-20:slot-01" }], skipped_turns: [] } }), []);
  assert.equal(q.buildQualitySnapshot([assessment("2026-05-03")]).dimensions.yuri.windows[3].status, "insufficient_data");
});

test("missing assessment for a completed game date is not silently filled by an older observation", () => {
  const dates = ["2026-05-01", "2026-05-02", "2026-05-03"];
  const rows = [assessment("2026-05-01", { yuri: 2 }, "a"), assessment("2026-05-03", { yuri: 4 }, "c")];
  const snapshot = q.buildQualitySnapshot(rows, { playedGameDates: dates });
  assert.equal(snapshot.dimensions.yuri.windows[3].count, 3);
  assert.equal(snapshot.dimensions.yuri.windows[3].assessed_count, 2);
  assert.equal(snapshot.dimensions.yuri.windows[3].average, null);
  assert.equal(snapshot.dimensions.yuri.windows[3].status, "insufficient_data");
  assert.equal(snapshot.dimensions.yuri.latest_score, 4);
  const missingLatest = q.buildQualitySnapshot([rows[0]], { playedGameDates: dates });
  assert.equal(missingLatest.latest_game_date, "2026-05-03");
  assert.equal(missingLatest.dimensions.yuri.latest_score, null);
  assert.equal(missingLatest.weighted_orientation_score, null);
});
