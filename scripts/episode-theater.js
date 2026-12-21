"use strict";

const VALID_FORMATS = new Set(["short", "standard", "long"]);
const VALID_TAGS = new Set(["daily_life", "yuri", "love", "comedy", "drama", "ensemble", "school_event", "special"]);
const VALID_BEAT_TYPES = new Set(["narration", "dialogue", "action", "inner_monologue"]);
const MAX_REVISION_ROUNDS = 2;
const VALID_AI = new Set(["ChatGPT", "Muse"]);

function isText(value) { return typeof value === "string" && value.trim().length > 0; }
function isDate(value) { return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + "T00:00:00Z")); }
function unique(values) { return [...new Set(values)]; }
function reviewerOwners(participants, authorAI) { return unique(participants.map(x => x.owner_ai).filter(owner => owner !== authorAI)).sort(); }

function validateEpisodeContent(episode, { characterOwners = {}, characterRoles = {} } = {}) {
  const errors = [];
  if (!episode || typeof episode !== "object" || Array.isArray(episode)) return ["episodeはオブジェクトである必要があります。"];
  for (const key of ["episode_id", "title", "author_ai", "created_at"]) if (!isText(episode[key])) errors.push(key + "が必要です。");
  if (isText(episode.episode_id) && !/^EP-[A-Za-z0-9][A-Za-z0-9._-]{2,80}$/.test(episode.episode_id)) errors.push("episode_idの形式が不正です。");
  if (episode.updated_at && !Number.isFinite(Date.parse(episode.updated_at))) errors.push("updated_atは日時である必要があります。");
  if (!VALID_AI.has(episode.author_ai)) errors.push("author_aiはChatGPTまたはMuseである必要があります。");
  if (!isDate(episode.game_date)) errors.push("game_dateはYYYY-MM-DD形式である必要があります。");
  if (!Number.isFinite(Date.parse(episode.created_at))) errors.push("created_atは日時である必要があります。");
  if (episode.format && !VALID_FORMATS.has(episode.format)) errors.push("formatが不正です。");
  if (!Array.isArray(episode.tags) || episode.tags.some(tag => !VALID_TAGS.has(tag)) || new Set(episode.tags || []).size !== (episode.tags || []).length) errors.push("tagsに不正な値または重複があります。");
  if (!Array.isArray(episode.participants) || episode.participants.length < 1) errors.push("participantsは1名以上必要です。");
  const participantIds = new Set();
  for (const participant of (Array.isArray(episode.participants) ? episode.participants : [])) {
    if (!participant || !isText(participant.character_id)) { errors.push("participantsにcharacter_idがありません。"); continue; }
    if (participantIds.has(participant.character_id)) errors.push("参加キャラクターが重複しています: " + participant.character_id);
    participantIds.add(participant.character_id);
    const owner = characterOwners[participant.character_id];
    if (!owner) errors.push("未知のキャラクターです: " + participant.character_id);
    else if (participant.owner_ai !== owner) errors.push("participant.owner_aiが正本の担当者と一致しません: " + participant.character_id);
  }
  if (![...participantIds].some(id => characterOwners[id] === episode.author_ai)) errors.push("author_ai自身が担当する参加キャラクターが必要です。");
  if (!Array.isArray(episode.scenes) || episode.scenes.length < 1) errors.push("scenesは1場面以上必要です。");
  const sceneIds = new Set();
  for (const scene of (Array.isArray(episode.scenes) ? episode.scenes : [])) {
    if (!scene || !isText(scene.scene_id) || !isText(scene.location) || !isText(scene.time_window)) errors.push("各sceneにscene_id/location/time_windowが必要です。");
    else if (sceneIds.has(scene.scene_id)) errors.push("scene_idが重複しています: " + scene.scene_id);
    else sceneIds.add(scene.scene_id);
    if (!Array.isArray(scene.beats) || scene.beats.length < 1) { errors.push("各sceneにbeatsが必要です。"); continue; }
    for (const beat of scene.beats) {
      if (!beat || !VALID_BEAT_TYPES.has(beat.type) || !isText(beat.text)) { errors.push("beatのtypeまたはtextが不正です。"); continue; }
      const characterId = beat.type === "dialogue" ? beat.speaker_id : beat.character_id;
      if (["dialogue", "action", "inner_monologue"].includes(beat.type) && !participantIds.has(characterId)) errors.push("beatが未登録キャラクターを参照しています: " + characterId);
      if (beat.type === "inner_monologue" && characterOwners[characterId] !== episode.author_ai) errors.push("他AI担当キャラクターの内面独白を起案者が代筆することはできません: " + characterId);
    }
  }
  if (!Array.isArray(episode.continuity_refs || [])) errors.push("continuity_refsは配列である必要があります。");
  if (Array.isArray(episode.continuity_refs) && episode.continuity_refs.some(ref => !isText(ref) || !/^(records\/(interaction_log|diary_index|story_threads)\.json#|gm\/upcoming_events\.json#|school\/calendar\.json#)/.test(ref))) errors.push("continuity_refsに許可されていない参照があります。");
  if (episode.canonical_side_effects && episode.canonical_side_effects !== "none") errors.push("公開時の自動的な日記・私信・人格状態・関係性変更は禁止です。");
  if (Array.isArray(episode.romantic_focus_pairs)) {
    for (const pair of episode.romantic_focus_pairs) {
      if (!Array.isArray(pair) || pair.length !== 2 || pair.some(id => !participantIds.has(id))) errors.push("romantic_focus_pairsの形式または参加者参照が不正です。");
      else if (pair.some(id => characterRoles[id] === "teacher")) errors.push("教師を恋愛対象とする関係性は設定できません。");
    }
  }
  if (episode.content_rating && episode.content_rating !== "general_age_appropriate") errors.push("本作の年齢相応・非露骨な表現方針に合わないcontent_ratingです。");
  if (episode.status && !["draft", "review_pending", "revision_requested", "ready_for_publication", "published", "rejected"].includes(episode.status)) errors.push("episode statusが不正です。");
  return errors;
}

function createEpisodeDraft(input, { characterOwners = {}, characterRoles = {} } = {}) {
  const participants = (input.participants || []).map(p => ({ character_id: p.character_id, owner_ai: characterOwners[p.character_id] || p.owner_ai }));
  const episode = {
    schema_version: "1.0", episode_id: input.episode_id, title: input.title, game_date: input.game_date,
    format: input.format || "standard", tags: unique(input.tags || ["daily_life", "ensemble"]),
    author_ai: input.author_ai, created_at: input.created_at, updated_at: input.created_at,
    participants, scenes: input.scenes || [], continuity_refs: unique(input.continuity_refs || []),
    canonical_side_effects: "none", content_rating: "general_age_appropriate",
    romantic_focus_pairs: input.romantic_focus_pairs || [], current_version: 1, revision_round: 0,
    status: "draft", reviewers: {}, review_history: [], revision_history: [], publication: null
  };
  const errors = validateEpisodeContent(episode, { characterOwners, characterRoles });
  if (errors.length) throw new Error(errors.join("\n"));
  for (const owner of reviewerOwners(participants, input.author_ai)) episode.reviewers[owner] = { status: "pending", reviewed_version: null, decision: null };
  episode.status = Object.keys(episode.reviewers).length ? "review_pending" : "ready_for_publication";
  return episode;
}

function validateEpisodeState(episode, options = {}) {
  if (!episode || typeof episode !== "object" || Array.isArray(episode)) return ["episodeはオブジェクトである必要があります。"];
  const errors = validateEpisodeContent(episode, options);
  if (!Number.isInteger(episode.current_version) || episode.current_version < 1) errors.push("current_versionは1以上の整数が必要です。");
  if (!Number.isFinite(Date.parse(episode.updated_at || ""))) errors.push("updated_atは日時である必要があります。");
  if (!episode.status || !["draft", "review_pending", "revision_requested", "ready_for_publication", "published", "rejected"].includes(episode.status)) errors.push("episode statusが必要です。");
  if (!Number.isInteger(episode.revision_round) || episode.revision_round < 0 || episode.revision_round > MAX_REVISION_ROUNDS) errors.push("revision_roundは0〜2である必要があります。");
  if (!episode.reviewers || typeof episode.reviewers !== "object" || Array.isArray(episode.reviewers)) errors.push("reviewersが必要です。");
  else {
    const expectedReviewers = reviewerOwners(Array.isArray(episode.participants) ? episode.participants : [], episode.author_ai);
    if (JSON.stringify(Object.keys(episode.reviewers).sort()) !== JSON.stringify(expectedReviewers)) errors.push("reviewersが参加キャラクターの担当AIと一致しません。");
    for (const [owner, reviewer] of Object.entries(episode.reviewers)) {
      if (!isText(owner) || !reviewer || !["pending", "approved", "changes_requested"].includes(reviewer.status)) { errors.push("reviewer stateが不正です: " + owner); continue; }
      if (reviewer.status === "pending" && reviewer.reviewed_version !== null) errors.push("pending reviewerにreviewed_versionが設定されています: " + owner);
      if (reviewer.status === "approved" && reviewer.reviewed_version !== episode.current_version) errors.push("承認が現行versionに紐づいていません: " + owner);
      if (reviewer.status === "changes_requested" && reviewer.reviewed_version !== episode.current_version) errors.push("修整要求が現行versionに紐づいていません: " + owner);
    }
  }
  if (!Array.isArray(episode.review_history) || !Array.isArray(episode.revision_history)) errors.push("review_history/revision_historyが必要です。");
  if (episode.status === "ready_for_publication" && Object.values(episode.reviewers || {}).some(x => x.status !== "approved" || x.reviewed_version !== episode.current_version)) errors.push("全参加AIの現行version承認が揃っていません。");
  if (episode.status === "revision_requested" && !Object.values(episode.reviewers || {}).some(x => x.status === "changes_requested" && x.reviewed_version === episode.current_version)) errors.push("revision_requestedには現行versionへの修整要求が必要です。");
  if (episode.status === "rejected" && !isText(episode.rejection_reason)) errors.push("rejected episodeにrejection_reasonがありません。");
  if (episode.status === "published" && (!episode.publication || !isText(episode.publication.published_at) || !Number.isFinite(Date.parse(episode.publication.published_at)) || episode.publication.validated_by !== "GM" || episode.publication.version !== episode.current_version)) errors.push("published episodeにGM公開検証記録がありません。");
  return errors;
}

function recordReviewDecision(episode, { reviewer_ai, decision, notes = "", recorded_at }, options = {}) {
  const errors = validateEpisodeState(episode, options);
  if (errors.length) throw new Error(errors.join("\n"));
  if (episode.status !== "review_pending") throw new Error("episode is not awaiting review");
  if (!Object.hasOwn(episode.reviewers, reviewer_ai)) throw new Error("reviewer AI is not assigned to this episode");
  if (!isText(recorded_at) || !["approve", "request_changes"].includes(decision)) throw new Error("review decision or timestamp is invalid");
  const reviewer = episode.reviewers[reviewer_ai];
  if (reviewer.status !== "pending") throw new Error("reviewer already responded to this version");
  if (decision === "request_changes" && !isText(notes)) throw new Error("修整要求には具体的な理由が必要です。");
  const nextReviewer = { status: decision === "approve" ? "approved" : "changes_requested", reviewed_version: episode.current_version, decision, notes: isText(notes) ? notes.trim() : "", recorded_at };
  const reviewers = { ...episode.reviewers, [reviewer_ai]: nextReviewer };
  const review_history = [...episode.review_history, { version: episode.current_version, reviewer_ai, decision, notes: nextReviewer.notes, recorded_at }];
  let status = "review_pending", rejection_reason = episode.rejection_reason;
  if (Object.values(reviewers).every(x => x.status !== "pending")) {
    const allApproved = Object.values(reviewers).every(x => x.status === "approved");
    const anyChangesRequested = Object.values(reviewers).some(x => x.status === "changes_requested");
    if (allApproved) status = "ready_for_publication";
    else if (anyChangesRequested && episode.revision_round >= MAX_REVISION_ROUNDS) {
      status = "rejected";
      rejection_reason = "revision_limit_exceeded";
    } else if (anyChangesRequested) status = "revision_requested";
  }
  return { ...episode, reviewers, review_history, status, rejection_reason, updated_at: recorded_at };
}

function submitEpisodeRevision(episode, { author_ai, scenes, continuity_refs, notes, recorded_at }, options = {}) {
  const errors = validateEpisodeState(episode, options);
  if (errors.length) throw new Error(errors.join("\n"));
  if (episode.status !== "revision_requested") throw new Error("episode is not awaiting an author revision");
  if (author_ai !== episode.author_ai) throw new Error("only the proposing AI may submit a revision");
  if (episode.revision_round >= MAX_REVISION_ROUNDS) throw new Error("maximum revision rounds reached");
  if (!isText(notes) || !isText(recorded_at) || !Array.isArray(scenes)) throw new Error("revision notes, timestamp and scenes are required");
  const next = { ...episode, scenes, continuity_refs: continuity_refs || episode.continuity_refs, current_version: episode.current_version + 1, revision_round: episode.revision_round + 1, updated_at: recorded_at, status: "review_pending", revision_history: [...episode.revision_history, { from_version: episode.current_version, to_version: episode.current_version + 1, round: episode.revision_round + 1, notes: notes.trim(), submitted_at: recorded_at }] };
  next.reviewers = Object.fromEntries(Object.keys(episode.reviewers).map(owner => [owner, { status: "pending", reviewed_version: null, decision: null }]));
  const validationErrors = validateEpisodeContent(next, options);
  if (validationErrors.length) throw new Error(validationErrors.join("\n"));
  return next;
}

function publishEpisode(episode, { validated_by, passed, validation_note, published_at }, options = {}) {
  const errors = validateEpisodeState(episode, options);
  if (errors.length) throw new Error(errors.join("\n"));
  if (episode.status !== "ready_for_publication") throw new Error("episode is not fully approved");
  if (validated_by !== "GM" || passed !== true || !isText(validation_note) || !isText(published_at)) throw new Error("GM validation and publication metadata are required");
  return { ...episode, status: "published", updated_at: published_at, publication: { validated_by, validation_note: validation_note.trim(), published_at, version: episode.current_version } };
}

function buildPublishedIndexEntry(episode) {
  if (!episode || episode.status !== "published") throw new Error("published episode is required");
  return { episode_id: episode.episode_id, title: episode.title, game_date: episode.game_date, format: episode.format, tags: [...episode.tags], author_ai: episode.author_ai, participant_ids: episode.participants.map(x => x.character_id), record_path: "episodes/published/" + episode.episode_id + ".json", published_at: episode.publication.published_at };
}

function appendPublishedIndex(index, episode) {
  if (!index || index.schema_version !== "1.0" || !Array.isArray(index.episodes)) throw new Error("episode index is invalid");
  const entry = buildPublishedIndexEntry(episode);
  if (index.episodes.some(x => x.episode_id === entry.episode_id)) throw new Error("episode is already indexed");
  return { ...index, updated_at: entry.published_at, episodes: [...index.episodes, entry] };
}

function validateEpisodeIndex(index) {
  const errors = [];
  if (!index || index.schema_version !== "1.0" || !Array.isArray(index.episodes)) return ["episodes/index.jsonのschemaが不正です。"];
  const ids = new Set();
  for (const item of index.episodes) {
    if (!item || typeof item !== "object" || Array.isArray(item)) { errors.push("episode index entryが不正です。"); continue; }
    if (!isText(item.episode_id) || ids.has(item.episode_id)) errors.push("episode index IDが空または重複しています。");
    ids.add(item.episode_id);
    if (item.record_path !== "episodes/published/" + item.episode_id + ".json") errors.push("episode indexのrecord_pathが不正です: " + item.episode_id);
    if (!isDate(item.game_date) || !isText(item.title) || !isText(item.published_at)) errors.push("episode indexの必須情報が不足しています: " + item.episode_id);
  }
  return errors;
}

module.exports = {
  VALID_AI, VALID_FORMATS, VALID_TAGS, VALID_BEAT_TYPES, MAX_REVISION_ROUNDS,
  reviewerOwners, validateEpisodeContent, createEpisodeDraft, validateEpisodeState,
  recordReviewDecision, submitEpisodeRevision, publishEpisode,
  buildPublishedIndexEntry, appendPublishedIndex, validateEpisodeIndex
};