"use strict";

const DIMENSIONS = Object.freeze(["yuri", "love", "comedy", "story"]);
const WEIGHTS = Object.freeze({ yuri: 0.30, love: 0.30, comedy: 0.10, story: 0.30 });
const WINDOWS = Object.freeze([3, 7, 14]);
const CONFIDENCE = new Set(["low", "medium", "high"]);
const ALLOWED_EVIDENCE_PREFIXES = [
  "records/diary_index.json#", "records/interaction_log.json#",
  "records/story_threads.json#", "episodes/published/"
];
const ALLOWED_PARAMETERS = Object.freeze({
  shared_opportunity_level: new Set([0, 1, 2]),
  episode_pitch_cadence: new Set(["low", "normal", "high"]),
  group_scene_variety: new Set(["low", "normal", "high"])
});

function isDate(value) { return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + "T00:00:00Z")); }
function isText(value) { return typeof value === "string" && value.trim().length > 0; }
function round2(value) { return Math.round(value * 100) / 100; }
function mean(values) { return values.length ? round2(values.reduce((sum, value) => sum + value, 0) / values.length) : null; }

function validateEvidenceRefs(refs, label = "evidence_refs") {
  const errors = [];
  if (!Array.isArray(refs) || refs.length === 0) return [label + "は根拠参照を1件以上必要とします。"];
  const seen = new Set();
  for (const ref of refs) {
    if (!isText(ref)) { errors.push(label + "に空の参照があります。"); continue; }
    if (!ALLOWED_EVIDENCE_PREFIXES.some(prefix => ref.startsWith(prefix))) errors.push(label + "に許可されていない情報源があります: " + ref);
    if (/private_messages|private_diary_replies|character_states|relationship_matrix/i.test(ref)) errors.push(label + "に個人記録・内面情報を含めてはいけません。");
    if (seen.has(ref)) errors.push(label + "に重複参照があります: " + ref);
    seen.add(ref);
  }
  return errors;
}

function validateQualityAssessment(item) {
  const errors = [];
  if (!item || typeof item !== "object" || Array.isArray(item)) return ["assessmentはオブジェクトである必要があります。"];
  if (!isText(item.assessment_id)) errors.push("assessment_idが必要です。");
  if (!isDate(item.game_date)) errors.push("game_dateはYYYY-MM-DD形式である必要があります。");
  if (!isText(item.assessed_at) || !Number.isFinite(Date.parse(item.assessed_at))) errors.push("assessed_atは日時である必要があります。");
  if (item.assessor !== "GM") errors.push("assessorはGMである必要があります。");
  if (!item.dimensions || typeof item.dimensions !== "object" || Array.isArray(item.dimensions)) errors.push("dimensionsが必要です。");
  else {
    for (const key of DIMENSIONS) {
      const dimension = item.dimensions[key];
      if (!dimension || typeof dimension !== "object") { errors.push("dimensions." + key + "がありません。"); continue; }
      if (!Number.isInteger(dimension.score) || dimension.score < 1 || dimension.score > 5) errors.push("dimensions." + key + ".scoreは1〜5の整数が必要です。");
      if (!CONFIDENCE.has(dimension.confidence)) errors.push("dimensions." + key + ".confidenceが不正です。");
      if (!isText(dimension.note)) errors.push("dimensions." + key + ".noteが必要です。");
      errors.push(...validateEvidenceRefs(dimension.evidence_refs, "dimensions." + key + ".evidence_refs"));
    }
    for (const key of Object.keys(item.dimensions)) if (!DIMENSIONS.includes(key)) errors.push("未知の評価軸です: " + key);
  }
  if (!item.qualitative_summary || typeof item.qualitative_summary !== "object") errors.push("qualitative_summaryが必要です。");
  else for (const key of ["strengths", "risks"]) {
    if (!Array.isArray(item.qualitative_summary[key]) || item.qualitative_summary[key].some(x => !isText(x))) errors.push("qualitative_summary." + key + "は文字列配列が必要です。");
  }
  return errors;
}

function validateQualityState(state) {
  const errors = [];
  if (!state || typeof state !== "object" || Array.isArray(state)) return ["quality_stateはオブジェクトである必要があります。"];
  if (state.schema_version !== "1.0") errors.push("quality_state.schema_versionは1.0である必要があります。");
  if (!state.assessment_policy || state.assessment_policy.weighted_score_is_diagnostic_only !== true) errors.push("weighted scoreは診断専用である必要があります。");
  if (!Array.isArray(state.assessments)) errors.push("quality_state.assessmentsは配列が必要です。");
  else {
    const ids = new Set();
    for (const item of state.assessments) {
      errors.push(...validateQualityAssessment(item));
      if (item && item.assessment_id) {
        if (ids.has(item.assessment_id)) errors.push("assessment_idが重複しています: " + item.assessment_id);
        ids.add(item.assessment_id);
      }
    }
  }
  if (!Array.isArray(state.intervention_history || [])) errors.push("quality_state.intervention_historyは配列が必要です。");
  const parameters = state.active_parameters || {};
  for (const key of Object.keys(ALLOWED_PARAMETERS)) if (!Object.hasOwn(parameters, key)) errors.push("active_parametersに必須キーがありません: " + key);
  for (const [key, value] of Object.entries(parameters)) if (!ALLOWED_PARAMETERS[key] || !ALLOWED_PARAMETERS[key].has(value)) errors.push("許可されていないGM調整パラメータです: " + key);
  if (["relationship_views", "relationship_matrix", "character_states", "romantic_interest", "personality", "character_diaries"].some(key => Object.hasOwn(state, key))) errors.push("quality_stateにキャラクター個人状態・関係性の実データを置いてはいけません。");
  return errors;
}

function latestAssessmentPerGameDate(assessments) {
  const byDate = new Map();
  for (const item of assessments || []) {
    if (!item || !isDate(item.game_date)) continue;
    const prior = byDate.get(item.game_date);
    if (!prior || String(item.assessed_at || "") >= String(prior.assessed_at || "")) byDate.set(item.game_date, item);
  }
  return [...byDate.values()].sort((a, b) => a.game_date.localeCompare(b.game_date));
}

function derivePlayedGameDates({ timeProgression, updateHistory } = {}) {
  const progression = timeProgression && Array.isArray(timeProgression.progression_history) ? timeProgression.progression_history : [];
  const committed = updateHistory && Array.isArray(updateHistory.committed_turns) ? updateHistory.committed_turns : [];
  const skipped = updateHistory && Array.isArray(updateHistory.skipped_turns) ? updateHistory.skipped_turns : [];
  const terminal = [...committed, ...skipped];
  const played = [];
  const slotPattern = /^(\d{4}-\d{2}-\d{2}):slot-(\d{2})$/;
  const addDays = (date, count) => new Date(Date.parse(date + "T00:00:00Z") + count * 86400000).toISOString().slice(0, 10);
  for (const close of progression) {
    if (!close || close.event !== "game_day_closed" || close.status !== "completed" || !isDate(close.game_date) || !isDate(close.real_date) || typeof close.turn_id !== "string") continue;
    const closeMatch = slotPattern.exec(close.turn_id);
    if (!closeMatch || closeMatch[1] !== close.real_date || Number(closeMatch[2]) !== 8) continue;
    const expectedDates = [addDays(close.real_date, -1), close.real_date];
    const turns = terminal.filter(row => row && row.game_date === close.game_date && typeof row.turn_id === "string");
    const slotsByRealDate = new Map(expectedDates.map(date => [date, new Set()]));
    for (const row of turns) {
      const match = slotPattern.exec(row.turn_id);
      if (!match || !slotsByRealDate.has(match[1])) continue;
      slotsByRealDate.get(match[1]).add(Number(match[2]));
    }
    const bothPhasesComplete = expectedDates.every(date => {
      const slots = slotsByRealDate.get(date);
      return slots.size === 8 && [1,2,3,4,5,6,7,8].every(n => slots.has(n));
    });
    if (bothPhasesComplete && turns.some(row => row.turn_id === close.turn_id)) played.push(close.game_date);
  }
  return [...new Set(played)].sort();
}

function buildQualitySnapshot(assessments, { playedGameDates = [] } = {}) {
  const playedDates = [...new Set((Array.isArray(playedGameDates) ? playedGameDates : []).filter(isDate))].sort();
  const played = new Set(playedDates);
  const eligible = latestAssessmentPerGameDate((assessments || []).filter(item => item && played.has(item.game_date)));
  const byDate = new Map(eligible.map(item => [item.game_date, item]));
  const latestDate = playedDates.at(-1) || null;
  const latest = latestDate ? byDate.get(latestDate) || null : null;
  const dimensions = {};
  for (const key of DIMENSIONS) {
    const datedEntries = playedDates.map(game_date => {
      const item = byDate.get(game_date);
      const dimension = item && item.dimensions ? item.dimensions[key] : null;
      return {
        game_date,
        score: dimension && Number.isInteger(dimension.score) ? dimension.score : null,
        confidence: dimension ? dimension.confidence : null
      };
    });
    const windows = {};
    for (const size of WINDOWS) {
      const sample = datedEntries.slice(-size);
      const assessedCount = sample.filter(x => Number.isInteger(x.score)).length;
      const complete = sample.length === size && sample.every(x =>
        Number.isInteger(x.score) && ["medium", "high"].includes(x.confidence)
      );
      const avg = complete ? mean(sample.map(x => x.score)) : null;
      const priorSample = datedEntries.length >= size * 2 ? datedEntries.slice(-(size * 2), -size) : [];
      const priorComplete = priorSample.length === size && priorSample.every(x =>
        Number.isInteger(x.score) && ["medium", "high"].includes(x.confidence)
      );
      const prior = complete && priorComplete ? mean(priorSample.map(x => x.score)) : null;
      const delta = prior === null ? null : round2(avg - prior);
      let status = "insufficient_data";
      if (complete) {
        if ((avg <= 2.5 && key !== "comedy") || (key === "comedy" && avg <= 1.75)) status = "watch";
        else if (delta !== null && delta <= -0.75) status = "declining";
        else status = "steady";
      }
      windows[size] = { count: sample.length, assessed_count: assessedCount, average: avg, prior_average: prior, delta, status };
    }
    const observed = datedEntries.filter(x => Number.isInteger(x.score));
    const currentDimension = latest && latest.dimensions ? latest.dimensions[key] : null;
    dimensions[key] = {
      latest_score: currentDimension && Number.isInteger(currentDimension.score) ? currentDimension.score : null,
      observations: observed.length,
      windows
    };
  }
  const latestDimensions = latest && latest.dimensions ? latest.dimensions : null;
  const composite = latestDimensions && DIMENSIONS.every(key => Number.isInteger(latestDimensions[key]?.score))
    ? round2(DIMENSIONS.reduce((sum, key) => sum + latestDimensions[key].score * WEIGHTS[key], 0)) : null;
  return {
    latest_game_date: latestDate,
    assessment_count: eligible.length,
    played_game_date_count: playedDates.length,
    weighted_orientation_score: composite,
    weights: { ...WEIGHTS },
    dimensions
  };
}
function suggestInterventions(snapshot) {
  const suggestions = [];
  if (!snapshot || !snapshot.dimensions) return suggestions;
  const rules = {
    yuri: { stimulus_type: "shared_connection_opportunity", intensity: "light", objective: "関係性の結果を指定せず、二人以上が自然に話せる共通体験・静かな交流機会を増やす。" },
    love: { stimulus_type: "subtle_emotional_opportunity", intensity: "light", objective: "告白や好意を強制せず、特別な会話や相手の新しい一面に気づく余地を用意する。" },
    story: { stimulus_type: "story_variety_and_payoff", intensity: "moderate", objective: "既存の約束・小さな伏線・未回収の話題を活用し、場面・視点・展開の変化を作る。" },
    comedy: { stimulus_type: "gentle_banter_opportunity", intensity: "light_optional", objective: "キャラクターの個性から自然に生まれる軽い掛け合いを選択肢として添える。コメディを主軸化しない。" }
  };
  for (const key of DIMENSIONS) {
    const trend = snapshot.dimensions[key].windows[3];
    if (!trend || !["watch", "declining"].includes(trend.status)) continue;
    suggestions.push({ dimension: key, trigger: trend.status, average_3_game_dates: trend.average, delta_vs_previous_3: trend.delta, ...rules[key], action: "proposal_only", note: "GMは機会・環境だけを提案し、参加・台詞・内面・恋愛感情・結果は担当AIに委ねる。" });
  }
  return suggestions;
}

function validateInterventionProposal(proposal) {
  const errors = [];
  if (!proposal || typeof proposal !== "object" || Array.isArray(proposal)) return ["intervention proposalはオブジェクトである必要があります。"];
  if (!isText(proposal.proposal_id)) errors.push("proposal_idが必要です。");
  if (!isDate(proposal.game_date)) errors.push("game_dateが不正です。");
  if (!DIMENSIONS.includes(proposal.dimension)) errors.push("dimensionが不正です。");
  for (const key of ["trigger", "objective", "stimulus_type", "intensity", "created_at"]) if (!isText(proposal[key])) errors.push(key + "が必要です。");
  if (!Number.isFinite(Date.parse(proposal.created_at || ""))) errors.push("created_atは日時である必要があります。");
  if (!proposal.parameter_adjustments || typeof proposal.parameter_adjustments !== "object" || Array.isArray(proposal.parameter_adjustments)) errors.push("parameter_adjustmentsはオブジェクトが必要です。");
  errors.push(...validateEvidenceRefs(proposal.evidence_refs));
  if (proposal.action !== "proposal_only") errors.push("介入候補のactionはproposal_onlyである必要があります。");
  for (const [key, value] of Object.entries(proposal.parameter_adjustments || {})) if (!ALLOWED_PARAMETERS[key] || !ALLOWED_PARAMETERS[key].has(value)) errors.push("許可されていないパラメータ変更です: " + key);
  if (Object.keys(proposal).some(key => /relationship|romantic_interest|personality|character_state/i.test(key))) errors.push("キャラクターの内面・関係性を直接変更する提案は禁止です。");
  return errors;
}

function createInterventionProposal({ proposal_id, game_date, dimension, trigger, objective, stimulus_type, intensity, evidence_refs, parameter_adjustments = {}, created_at }) {
  const proposal = { proposal_id, game_date, dimension, trigger, objective, stimulus_type, intensity, evidence_refs: [...(evidence_refs || [])], parameter_adjustments: { ...parameter_adjustments }, action: "proposal_only", status: "proposed", created_at };
  const errors = validateInterventionProposal(proposal);
  if (!isDate(game_date)) errors.push("game_dateはYYYY-MM-DD形式である必要があります。");
  if (!isText(trigger) || !isText(stimulus_type) || !isText(intensity) || !isText(created_at)) errors.push("trigger/stimulus_type/intensity/created_atが必要です。");
  if (errors.length) throw new Error(errors.join("\n"));
  return proposal;
}

function recordInterventionDecision(queue, proposalId, decision, actor, recordedAt) {
  const queueErrors = validateInterventionQueue(queue);
  if (queueErrors.length) throw new Error(queueErrors.join("\n"));
  if (!["approve", "decline"].includes(decision)) throw new Error("decision must be approve or decline");
  if (actor !== "GM" || !isText(recordedAt)) throw new Error("GM actor and recordedAt are required");
  const index = queue.proposals.findIndex(x => x.proposal_id === proposalId);
  if (index < 0) throw new Error("intervention proposal not found");
  const proposal = queue.proposals[index];
  if (proposal.status !== "proposed") throw new Error("intervention proposal is not pending");
  const next = { ...proposal, status: decision === "approve" ? "approved" : "declined", decided_by: actor, decided_at: recordedAt };
  return { ...queue, proposals: queue.proposals.map((x, i) => i === index ? next : x) };
}

function validateInterventionQueue(queue) {
  const errors = [];
  if (!queue || queue.schema_version !== "1.0" || !Array.isArray(queue.proposals)) return ["intervention_queue schemaが不正です。"];
  const ids = new Set();
  for (const proposal of queue.proposals) {
    errors.push(...validateInterventionProposal(proposal));
    if (!proposal || !isText(proposal.proposal_id) || ids.has(proposal.proposal_id)) errors.push("proposal_idが空または重複しています。");
    if (proposal && !["proposed", "approved", "declined", "applied"].includes(proposal.status)) errors.push("intervention statusが不正です。");
    if (proposal && proposal.status !== "proposed" && (!isText(proposal.decided_by) || !isText(proposal.decided_at))) errors.push("判定済みproposalにdecision metadataがありません。");
    ids.add(proposal && proposal.proposal_id);
  }
  return errors;
}

function markInterventionApplied(queue, proposalId, recordedAt) {
  const errors = validateInterventionQueue(queue);
  if (errors.length) throw new Error(errors.join("\n"));
  const index = queue.proposals.findIndex(x => x.proposal_id === proposalId);
  if (index < 0 || queue.proposals[index].status !== "approved") throw new Error("approved intervention proposal is required");
  if (!isText(recordedAt)) throw new Error("recordedAt is required");
  return { ...queue, proposals: queue.proposals.map((x, i) => i === index ? { ...x, status: "applied", applied_at: recordedAt } : x) };
}

function applyApprovedParameters(state, proposal, { gmMode, recordedAt } = {}) {
  if (gmMode !== "active") throw new Error("GM Operations active mode is required to apply an intervention");
  if (!proposal || proposal.status !== "approved") throw new Error("approved intervention proposal is required");
  if (!isText(recordedAt)) throw new Error("recordedAt is required");
  const stateErrors = validateQualityState(state);
  if (stateErrors.length) throw new Error(stateErrors.join("\n"));
  const errors = validateInterventionProposal(proposal);
  if (errors.length) throw new Error(errors.join("\n"));
  const active = { ...(state.active_parameters || {}) };
  for (const [key, value] of Object.entries(proposal.parameter_adjustments || {})) active[key] = value;
  const applied = { ...proposal, status: "applied", applied_at: recordedAt };
  return { ...state, active_parameters: active, intervention_history: [...(state.intervention_history || []), applied] };
}

module.exports = {
  DIMENSIONS, WEIGHTS, WINDOWS, ALLOWED_EVIDENCE_PREFIXES, ALLOWED_PARAMETERS,
  validateEvidenceRefs, validateQualityAssessment, validateQualityState,
  latestAssessmentPerGameDate, derivePlayedGameDates, buildQualitySnapshot, suggestInterventions,
  validateInterventionProposal, validateInterventionQueue, createInterventionProposal, recordInterventionDecision, markInterventionApplied, applyApprovedParameters
};