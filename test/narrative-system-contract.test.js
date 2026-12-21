"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const q = require("../scripts/narrative-quality");
const e = require("../scripts/episode-theater");
const root = path.join(__dirname, "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");
test("initial narrative quality state and empty intervention queue pass their validators", () => {
  const state = JSON.parse(read("gm/narrative_quality/quality_state.json"));
  const queue = JSON.parse(read("gm/narrative_quality/intervention_queue.json"));
  assert.deepEqual(q.validateQualityState(state), []); assert.deepEqual(q.validateInterventionQueue(queue), []);
  assert.deepEqual(state.assessments, []); assert.equal(state.active_parameters.shared_opportunity_level, 1);
});
test("published episode index references valid published records", () => {
  const index = JSON.parse(read("episodes/index.json")); assert.deepEqual(e.validateEpisodeIndex(index), []); assert.ok(index.episodes.length >= 1);
  for (const item of index.episodes) {
    const episode = JSON.parse(read(item.record_path));
    assert.equal(episode.status, "published"); assert.equal(episode.episode_id, item.episode_id);
    assert.equal(episode.publication.validated_by, "GM");
    assert.equal(episode.publication.version, episode.current_version);
    assert.ok(Object.values(episode.reviewers).every((review) => review.status === "approved" && review.reviewed_version === episode.current_version));
  }
});
test("Episode Theater page reads the published index and records only", () => {
  const page = read("episodes.html"); assert.match(page, /episodes\/index\.json/); assert.match(page, /item\.record_path/); assert.match(page, /公開されたエピソードはまだありません/);
});
test("slot and GM guides define review as auxiliary work without replacing diary ownership", () => {
  const intervention = read("specs/GM_INTERVENTION_RULES.md"); const theater = read("specs/EPISODE_THEATER.md");
  assert.match(intervention, /shadow mode/); assert.match(theater, /他AI担当キャラクターの内面独白/); assert.match(theater, /2回の修整提出/); assert.match(theater, /未回答は承認とみなさず/); assert.match(theater, /公開時に個人日記.*自動変更しない/);
});