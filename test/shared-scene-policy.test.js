"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (relativePath) => fs.readFileSync(path.join(__dirname, "..", relativePath), "utf8");
const policy = read("specs/INTERACTION_RULES.md");

test("shared-scene policy defines invitation, mutual agreement, and coincidence cases", () => {
  assert.match(policy, /Shared Scene Permission/);
  assert.match(policy, /誘い・提案が届いている場合/);
  assert.match(policy, /双方が約束に合意している場合/);
  assert.match(policy, /約束のない偶然の遭遇/);
  assert.match(policy, /内面・感情・動機/);
  assert.match(policy, /受け手が同じ場所に現れるか/);
  assert.match(policy, /自然な会話上の返答・外面的な反応/);
});

test("canonical references use the existing interaction event_id, not a parallel scene ID", () => {
  assert.match(policy, /既存 event_id/);
  assert.doesNotMatch(policy, /shared_scene_id\s*[:=]/i);
  assert.doesNotMatch(read("AI_AGENT_GUIDE.md"), /共同シーンID/);
  assert.match(read("AI_AGENT_GUIDE.md"), /interaction_log\.jsonの既存event_id/);
});

test("operational guides do not retain superseded blanket prohibitions", () => {
  const continuity = read("specs/CONTINUITY_RULES.md");
  const game = read("specs/GAME_RULES.md");
  const interaction = read("specs/INTERACTION_RULES.md");
  assert.doesNotMatch(continuity, /他owner_aiのキャラクターの新しい行動や発言は代筆しない/);
  assert.doesNotMatch(game, /他AIが担当するキャラクターの新しい台詞、行動、参加判断、内面を代筆しない/);
  assert.doesNotMatch(interaction, /別owner_aiのキャラクターは、確定済み行動や観察可能な事実のみ描写する/);
  assert.match(continuity, /Shared Scene Permission/);
  assert.match(game, /Shared Scene Permission/);
  assert.match(interaction, /自然な会話上の応答を描写してよい/);
});

test("GM scope stays separate from character-scene authorship", () => {
  const gm = read("specs/GM_RULES.md");
  assert.match(gm, /独立GM Operations自体はキャラクターの台詞・行動・参加を代筆せず/);
  assert.match(gm, /キャラクター日記を作成する担当slotのAIは/);
});
