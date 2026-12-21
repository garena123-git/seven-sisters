"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const e = require("../scripts/episode-theater");
const owners = { student_A: "ChatGPT", student_B: "ChatGPT", student_C: "ChatGPT", student_D: "Muse", student_E: "Muse", student_F: "Muse", student_G: "Muse", teacher_T1: "ChatGPT" };
const roles = { student_A: "student", student_B: "student", student_C: "student", student_D: "student", student_E: "student", student_F: "student", student_G: "student", teacher_T1: "teacher" };
const ctx = { characterOwners: owners, characterRoles: roles };
function draft() {
  return e.createEpisodeDraft({
    episode_id: "EP-2026-05-04-001", title: "放課後の小さな約束", game_date: "2026-05-04", author_ai: "ChatGPT",
    created_at: "2026-12-21T10:00:00+09:00", format: "standard", tags: ["daily_life", "yuri", "ensemble"],
    participants: [{ character_id: "student_A" }, { character_id: "student_D" }],
    scenes: [{ scene_id: "S01", location: "中庭", time_window: "夕方", beats: [
      { type: "narration", text: "夕方の中庭に二人の影が伸びていた。" },
      { type: "dialogue", speaker_id: "student_A", text: "この花、昨日より咲いたね。" },
      { type: "dialogue", speaker_id: "student_D", text: "本当ですね。" }
    ] }],
    continuity_refs: ["records/interaction_log.json#event_id=INT-2026-05-04-A-D-01"]
  }, ctx);
}
test("cross-owner episode starts in review and assigns one consolidated review per foreign AI", () => {
  const episode = draft(); assert.equal(episode.status, "review_pending"); assert.deepEqual(Object.keys(episode.reviewers), ["Muse"]); assert.equal(episode.canonical_side_effects, "none");
});
test("all current-version approvals are required before GM publication validation", () => {
  let episode = draft();
  episode = e.recordReviewDecision(episode, { reviewer_ai: "Muse", decision: "approve", notes: "描写に問題なし", recorded_at: "2026-12-21T12:00:00+09:00" }, ctx);
  assert.equal(episode.status, "ready_for_publication");
  const published = e.publishEpisode(episode, { validated_by: "GM", passed: true, validation_note: "連続性と年齢相応表現を確認", published_at: "2026-12-21T12:05:00+09:00" }, ctx);
  assert.equal(published.status, "published");
  const index = e.appendPublishedIndex({ schema_version: "1.0", updated_at: null, episodes: [] }, published);
  assert.equal(index.episodes[0].record_path, "episodes/published/EP-2026-05-04-001.json"); assert.deepEqual(e.validateEpisodeIndex(index), []);
});
test("revision request returns to the author; a revision creates a new version and resets every review", () => {
  let episode = draft();
  episode = e.recordReviewDecision(episode, { reviewer_ai: "Muse", decision: "request_changes", notes: "student_Dの台詞をもう少し慎重な言い回しに", recorded_at: "2026-12-21T12:00:00+09:00" }, ctx);
  assert.equal(episode.status, "revision_requested");
  episode = e.submitEpisodeRevision(episode, { author_ai: "ChatGPT", scenes: episode.scenes.map(s => ({ ...s, beats: s.beats.map(b => b.speaker_id === "student_D" ? { ...b, text: "そうですね。昨日より少し開いています。" } : b) })), notes: "担当AIの指摘を反映", recorded_at: "2026-12-21T14:00:00+09:00" }, ctx);
  assert.equal(episode.current_version, 2); assert.equal(episode.revision_round, 1); assert.equal(episode.reviewers.Muse.status, "pending"); assert.equal(episode.status, "review_pending");
});
test("two revision cycles are allowed; a further change request on version 3 rejects the episode", () => {
  let episode = draft();
  for (let revision = 1; revision <= 2; revision++) {
    episode = e.recordReviewDecision(episode, { reviewer_ai: "Muse", decision: "request_changes", notes: "追加修整が必要です（cycle " + revision + "）", recorded_at: "2026-12-21T" + (10 + revision) + ":00:00+09:00" }, ctx);
    assert.equal(episode.status, "revision_requested");
    episode = e.submitEpisodeRevision(episode, { author_ai: "ChatGPT", scenes: episode.scenes, notes: "修整 cycle " + revision, recorded_at: "2026-12-21T" + (13 + revision) + ":00:00+09:00" }, ctx);
  }
  assert.equal(episode.current_version, 3); assert.equal(episode.revision_round, 2);
  episode = e.recordReviewDecision(episode, { reviewer_ai: "Muse", decision: "request_changes", notes: "最終版も承認できません", recorded_at: "2026-12-21T16:00:00+09:00" }, ctx);
  assert.equal(episode.status, "rejected"); assert.equal(episode.rejection_reason, "revision_limit_exceeded");
});
test("the proposing AI must own at least one participant and cannot write another owner's inner monologue", () => {
  assert.throws(() => e.createEpisodeDraft({ episode_id: "EP-2026-05-04-003", title: "他AIだけの場面", game_date: "2026-05-04", author_ai: "ChatGPT", created_at: "2026-12-21T10:00:00+09:00", participants: [{ character_id: "student_D" }], scenes: [{ scene_id: "S01", location: "図書室", time_window: "放課後", beats: [{ type: "dialogue", speaker_id: "student_D", text: "こんにちは。" }] }] }, ctx), /author_ai自身が担当/);
  const unsafe = { ...draft(), scenes: [{ scene_id: "S01", location: "中庭", time_window: "夕方", beats: [{ type: "inner_monologue", character_id: "student_D", text: "彼女のことが好きだ。" }] }] };
  assert.ok(e.validateEpisodeState(unsafe, ctx).some(x => x.includes("内面独白を起案者が代筆")));
});
test("only the proposing AI may revise and only the assigned reviewer may decide", () => {
  let episode = draft();
  assert.throws(() => e.recordReviewDecision(episode, { reviewer_ai: "ChatGPT", decision: "approve", recorded_at: "2026-12-21T12:00:00+09:00" }, ctx), /not assigned/);
  episode = e.recordReviewDecision(episode, { reviewer_ai: "Muse", decision: "request_changes", notes: "変更してください", recorded_at: "2026-12-21T12:00:00+09:00" }, ctx);
  assert.throws(() => e.submitEpisodeRevision(episode, { author_ai: "Muse", scenes: episode.scenes, notes: "変更", recorded_at: "2026-12-21T13:00:00+09:00" }, ctx), /only the proposing AI/);
});
test("episode content cannot cite unregistered speakers or encode automatic canon side effects", () => {
  const value = draft();
  const unsafe = { ...value, scenes: [{ ...value.scenes[0], beats: [{ type: "dialogue", speaker_id: "student_F", text: "知らない人物" }] }] };
  assert.ok(e.validateEpisodeState(unsafe, ctx).some(x => x.includes("未登録キャラクター")));
  assert.throws(() => e.publishEpisode({ ...value, status: "ready_for_publication", reviewers: { Muse: { status: "approved", reviewed_version: 1 } }, canonical_side_effects: "update_relationship" }, { validated_by: "GM", passed: true, validation_note: "ok", published_at: "2026-12-21T12:00:00+09:00" }, ctx));
});
test("same-owner episodes can bypass peer review but still require GM publication validation", () => {
  const episode = e.createEpisodeDraft({ episode_id: "EP-2026-05-04-002", title: "二人で準備する文化祭", game_date: "2026-05-04", author_ai: "ChatGPT", created_at: "2026-12-21T10:00:00+09:00", participants: [{ character_id: "student_A" }, { character_id: "student_B" }], scenes: [{ scene_id: "S01", location: "教室", time_window: "放課後", beats: [{ type: "dialogue", speaker_id: "student_A", text: "一緒に準備しよう。" }] }] }, ctx);
  assert.equal(episode.status, "ready_for_publication");
  assert.throws(() => e.publishEpisode(episode, { validated_by: "ChatGPT", passed: true, validation_note: "ok", published_at: "2026-12-21T12:00:00+09:00" }, ctx), /GM validation/);
});