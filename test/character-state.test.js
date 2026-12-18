"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { validateCharacterStates } = require("../scripts/character-state");

const profiles = [
  { character_id: "student_A", owner_ai: "ChatGPT" },
  { character_id: "student_B", owner_ai: "Muse" }
];

function setup(t, createDirectory = true) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "seven-sisters-character-state-"));
  if (createDirectory) fs.mkdirSync(path.join(root, "records", "character_states"), { recursive: true });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function docs() {
  return new Map([
    ["records/diary_index.json", {
      character_diaries: [{ entry_id: "diary-student_A-2026-04-01-01" }],
      school_diaries: [],
      ai_update_diaries: []
    }],
    ["records/interaction_log.json", {
      entries: [{ event_id: "INT-2026-04-01-A-B-01" }],
      events: [{ event_id: "INT-2026-04-02-A-B-01" }]
    }],
    ["records/private_messages.json", {
      messages: [{ message_id: "msg-2026-04-01-student_A-01" }]
    }],
    ["records/story_threads.json", {
      threads: [{ thread_id: "thread-A-B-library" }]
    }]
  ]);
}

function validState(overrides = {}) {
  return {
    schema_version: "1.0",
    character_id: "student_A",
    owner_ai: "ChatGPT",
    updated_at: "2026-12-18",
    last_reviewed_game_date: "2026-04-01",
    growth: [{
      id: "growth-A-01",
      statement: "以前よりも自分から相談できるようになってきた",
      confidence: "provisional",
      evidence_ids: ["diary-student_A-2026-04-01-01"],
      since_game_date: "2026-04-01"
    }],
    current_concerns: [],
    relationship_views: [{
      target_character_id: "student_B",
      view: "返事を待つ時間も大切にしたい",
      confidence: "provisional",
      evidence_ids: ["INT-2026-04-01-A-B-01"]
    }],
    open_concerns: [{
      id: "open-A-01",
      statement: "図書室で続きを話したい",
      evidence_ids: ["msg-2026-04-01-student_A-01"],
      related_ids: ["thread-A-B-library"],
      since_game_date: "2026-04-01"
    }],
    ...overrides
  };
}

function writeState(root, state, filename = "student_A.json") {
  const target = path.join(root, "records", "character_states", filename);
  fs.writeFileSync(target, JSON.stringify(state, null, 2), "utf8");
}

test("人格状態ディレクトリが存在しなくても検証を通過する", t => {
  const root = setup(t, false);
  const result = validateCharacterStates({ root, profiles, docs: docs() });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
  assert.equal(result.filesChecked, 0);
});

test("ディレクトリが空でも検証を通過する", t => {
  const root = setup(t);
  const result = validateCharacterStates({ root, profiles, docs: docs() });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
  assert.equal(result.filesChecked, 0);
});

test("有効なスナップショットと実在する根拠・関連IDを受け入れる", t => {
  const root = setup(t);
  writeState(root, validState());
  const result = validateCharacterStates({ root, profiles, docs: docs() });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
  assert.equal(result.filesChecked, 1);
});

test("担当AIの不一致をエラーにする", t => {
  const root = setup(t);
  writeState(root, validState({ owner_ai: "Muse" }));
  const result = validateCharacterStates({ root, profiles, docs: docs() });
  assert.ok(result.errors.some(message => message.includes("owner_ai")));
});

test("根拠ID・関連IDの不在は警告のみで、検証を失敗させない", t => {
  const root = setup(t);
  const state = validState({
    growth: [{
      id: "growth-A-02",
      statement: "新しい環境に慣れてきた",
      confidence: "provisional",
      evidence_ids: ["missing-diary-id"],
      since_game_date: "2026-04-02"
    }],
    open_concerns: [{
      id: "open-A-02",
      statement: "約束の続きを果たしたい",
      evidence_ids: ["INT-2026-04-01-A-B-01"],
      related_ids: ["missing-thread-id"],
      since_game_date: "2026-04-02"
    }]
  });
  writeState(root, state);
  const result = validateCharacterStates({ root, profiles, docs: docs() });
  assert.deepEqual(result.errors, []);
  assert.equal(result.warnings.length, 2);
  assert.ok(result.warnings.some(message => message.includes("missing-diary-id")));
  assert.ok(result.warnings.some(message => message.includes("missing-thread-id")));
});

test("必須配列・confidence・件数上限を検証する", t => {
  const root = setup(t);
  const state = validState({
    growth: Array.from({ length: 11 }, (_, index) => ({
      id: "growth-A-" + index,
      statement: "成長項目" + index,
      confidence: "certain",
      evidence_ids: ["diary-student_A-2026-04-01-01"],
      since_game_date: "2026-04-01"
    })),
    current_concerns: undefined
  });
  writeState(root, state);
  const result = validateCharacterStates({ root, profiles, docs: docs() });
  assert.ok(result.errors.some(message => message.includes("最大10件")));
  assert.ok(result.errors.some(message => message.includes("current_concerns")));
  assert.ok(result.errors.some(message => message.includes("confidence")));
});

test("relationship_viewsは同じ対象を重複登録できない", t => {
  const root = setup(t);
  const state = validState();
  state.relationship_views.push({ ...state.relationship_views[0] });
  writeState(root, state);
  const result = validateCharacterStates({ root, profiles, docs: docs() });
  assert.ok(result.errors.some(message => message.includes("対象キャラクターが重複")));
});
