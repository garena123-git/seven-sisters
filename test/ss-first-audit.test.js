"use strict";
/* Regression tests for the independent audit findings on PR #8. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  validateEpisode, validateLedger, validateState, validateWorkspace,
  computeEpisodeHash, computeLedgerHash, extractNumbers, appendAuditEntry,
  verifyAuditLog, REQUIRED_FIELDS
} = require("../scripts/ss-first");
const { loadSchemas } = require("../scripts/ss-first-schema");
const { suggestCards } = require("../scripts/ss-first-card");
const ops = require("../scripts/ss-first-ops");

const CHARACTER_IDS = new Set(["student_A", "student_B", "student_C", "student_D", "student_E", "student_F", "student_G", "teacher_T1"]);
const CTX = { characterIds: CHARACTER_IDS, characterNames: {}, knownRefs: { interaction_event: new Set(["INT-2026-05-05-A-G-03"]) } };

function makeBeats() {
  const beats = [{ beat_id: "B01", type: "narration", text: "夕食後の寮ラウンジ。テーブルの中央には焼き菓子の皿がひとつ。フィナンシェが三つ、クッキーが四枚。" }];
  const lines = [
    ["student_D", "では確認しますね。フィナンシェが三つ、クッキーが四枚。私たちは四人です。"],
    ["student_F", "はい、解決。あたしクッキー派。"],
    ["student_D", "莉子さん、それは解決ではなく先取りです。"],
    ["student_E", "うん。莉子ちゃん、もう食べてるし。"],
    ["student_B", "すみれさん、フィナンシェが好きでしたよね。半分こしませんか。私と。"],
    ["student_D", "ありがたく。半分の大きさが同じになるように切りますね。"],
    ["student_F", "そこはきっちりなんだ。"],
    ["student_B", "紅茶ももう少しあります。急いで食べなくても大丈夫ですよ。"]
  ];
  lines.forEach(([speaker, text], i) => beats.push({ beat_id: "B" + String(i + 2).padStart(2, "0"), type: "dialogue", speaker_id: speaker, text }));
  let total = beats.reduce((a, b) => a + [...b.text].length, 0);
  const filler = "ましろの鉛筆がスケッチブックの端を走り、皿の上の菓子よりも四人の手元が多く描き込まれていく。誰も急いでいない時間がテーブルの上に静かに積もっていた。";
  while (total < 850) {
    beats.push({ beat_id: "B" + String(beats.length + 1).padStart(2, "0"), type: "narration", text: filler });
    total += [...filler].length;
  }
  return beats;
}
function makeCard(overrides = {}) {
  return {
    schema_version: "1.0", card_id: "SS-CARD-0001", idempotency_key: "card-0001",
    game_date: "2026-05-06", time_window: "evening",
    participants: ["student_D", "student_B", "student_F", "student_E"],
    location: "寮ラウンジ", activity: "焼き菓子を分ける",
    opening_state: "4人はすでに同じテーブルを囲んでいる。",
    tone: ["軽い日常"], constraints: ["段取り描写から始めない"], avoid: ["待ち合わせの段取り"],
    continuity_refs: [], variety_tags: ["dorm_lounge"], status: "peer_review",
    assigned_author_ai: "Muse", created_by: "NarrativeGM", created_at: "2026-12-23T21:00:00+09:00",
    ...overrides
  };
}
function makeEpisode(overrides = {}) {
  const ep = {
    schema_version: "1.0", episode_id: "SS-EP-0001", idempotency_key: "ep-0001",
    story_card_id: "SS-CARD-0001", title: "最後のひとつは、半分こ", game_date: "2026-05-06",
    author_ai: "Muse", participants: ["student_D", "student_B", "student_F", "student_E"],
    scenes: [{ scene_id: "S01", location: "寮ラウンジ", time_window: "evening", beats: makeBeats() }],
    continuity_refs: [],
    fact_extraction: ["夕食後、寮ラウンジで4人が焼き菓子を分けた。", "澪とすみれはフィナンシェを半分こした。"],
    canonical_status: "experimental_noncanonical", status: "peer_review", version: 1,
    review: { status: "not_reviewed", declared_review_kind: null, reviewer_ai: null, decision: null, notes: "", reviewed_at: null, reviewed_version: null, reviewed_episode_hash: null, reviewed_ledger_hash: null, evidence: null },
    created_at: "2026-12-23T21:05:00+09:00", updated_at: "2026-12-23T21:05:00+09:00",
    ...overrides
  };
  ep.content_hash = computeEpisodeHash(ep);
  return ep;
}
function makeLedger(overrides = {}) {
  return {
    schema_version: "1.0", ledger_id: "SS-LEDGER-0001", episode_id: "SS-EP-0001",
    canonical_status: "experimental_noncanonical", approval: null,
    facts: [
      { fact_id: "SS-FACT-0001-01", type: "observed_event", text: "夕食後、寮ラウンジで4人が焼き菓子を分けた。", source_beat_ids: ["B01"] },
      { fact_id: "SS-FACT-0001-02", type: "observed_event", text: "澪とすみれはフィナンシェを半分こした。", source_beat_ids: ["B06", "B07"] }
    ],
    ...overrides
  };
}
function makeState(overrides = {}) {
  return {
    schema_version: "1.0", mode: "design_implementation_not_cutover", canon_writes_enabled: false,
    legacy_slot_status: "paused_do_not_resume_without_user_approval", cutover_approval: null,
    author_rotation: { authors: ["ChatGPT", "Muse"], next_author_ai: "Muse" },
    canon_approval_policy: { requires_human_approver: true, auto_approval: false },
    idempotency_reservations: [], updated_at: "2026-12-23T21:30:00+09:00", ...overrides
  };
}
function makeAudit() {
  return appendAuditEntry({ schema_version: "1.0", entries: [] },
    { recorded_at: "2026-12-23T21:30:00+09:00", actor: "Muse", action: "started" });
}
function peerApprove(ep, ledger) {
  ep.status = "approved";
  ep.canonical_status = ledger.canonical_status;
  ep.review = {
    status: "peer_approved", declared_review_kind: "peer", reviewer_ai: "ChatGPT", decision: "approve",
    notes: "ok", reviewed_at: "2026-12-23T22:00:00+09:00", reviewed_version: ep.version,
    reviewed_episode_hash: ep.content_hash, reviewed_ledger_hash: computeLedgerHash(ledger),
    evidence: { source: "github-pr-review", reference: "https://github.com/garena123-git/seven-sisters/pull/8#pullrequestreview-111111111", recorded_at: "2026-12-23T22:00:00+09:00" }
  };
  return ep;
}

// BLOCK 1
test("BLOCK1: productionは切替承認なしではerror", () => {
  const r = validateState(makeState({ mode: "production", canon_writes_enabled: true }));
  assert.ok(r.errors.some((e) => e.includes("cutover_approval")), r.errors.join("\n"));
  const ok = validateState(makeState({
    mode: "production", canon_writes_enabled: true,
    cutover_approval: { approver_type: "human", approver: "garena", approved_at: "2026-12-24T09:00:00+09:00", scopes: ["production", "canon_writes"], bound_scopes: ["production", "canon_writes"], target: { mode: "production", canon_writes_enabled: true, legacy_slot_status: "paused_do_not_resume_without_user_approval" }, evidence: { source: "github-pr-review", reference: "https://github.com/garena123-git/seven-sisters/pull/8#pullrequestreview-123456789" } }
  }));
  assert.deepEqual(ok.errors, []);
});
test("BLOCK1: legacy_slot_statusが停止でなければerror", () => {
  const r = validateState(makeState({ legacy_slot_status: "running" }));
  assert.ok(r.errors.some((e) => e.includes("legacy_slot_status")), r.errors.join("\n"));
});
test("BLOCK1: state/audit欠落はworkspace検証error", () => {
  const r = validateWorkspace({ cards: [], episodes: [], ledgers: [], ...CTX });
  assert.ok(r.errors.some((e) => e.includes("state.jsonが欠落")), r.errors.join("\n"));
  assert.ok(r.errors.some((e) => e.includes("audit_log.jsonが欠落")), r.errors.join("\n"));
});

// BLOCK 2
test("BLOCK2: 台帳なしEpisode / カードなしEpisodeはerror", () => {
  const noLedger = validateWorkspace({ cards: [makeCard()], episodes: [makeEpisode()], ledgers: [], state: makeState(), auditLog: makeAudit(), ...CTX });
  assert.ok(noLedger.errors.some((e) => e.includes("Fact Ledgerがありません")), noLedger.errors.join("\n"));
  const noCard = validateWorkspace({ cards: [], episodes: [makeEpisode()], ledgers: [makeLedger()], state: makeState(), auditLog: makeAudit(), ...CTX });
  assert.ok(noCard.errors.some((e) => e.includes("対応するカードがありません")), noCard.errors.join("\n"));
});
test("BLOCK2: candidateはapproved+peer_approvedでのみ許可", () => {
  const ledger = makeLedger({ canonical_status: "candidate" });
  const r = validateLedger(ledger, makeEpisode(), CTX);
  assert.ok(r.errors.some((e) => e.includes("candidateは")), r.errors.join("\n"));
  const ep = peerApprove(makeEpisode(), ledger);
  assert.deepEqual(validateLedger(ledger, ep, CTX).errors, []);
});
test("BLOCK2: approvedはPeer承認と人間承認の両方が必須", () => {
  const ledger = makeLedger({ canonical_status: "approved" });
  ledger.approval = { approver_type: "human", approver: "garena", decision: "approved", approved_at: "2026-12-24T09:00:00+09:00", episode_hash: makeEpisode().content_hash, ledger_hash: computeLedgerHash(ledger), evidence: { source: "github-pr-review", reference: "https://github.com/garena123-git/seven-sisters/pull/8#pullrequestreview-123456789" } };
  const noPeer = validateLedger(ledger, makeEpisode(), CTX);
  assert.ok(noPeer.errors.some((e) => e.includes("Peer承認")), noPeer.errors.join("\n"));
  const ep = peerApprove(makeEpisode(), ledger);
  assert.deepEqual(validateLedger(ledger, ep, CTX).errors, []);
});
test("BLOCK2: カードstatusとEpisode statusの不整合はerror", () => {
  const r = validateWorkspace({ cards: [makeCard({ status: "assigned" })], episodes: [makeEpisode()], ledgers: [makeLedger()], state: makeState(), auditLog: makeAudit(), ...CTX });
  assert.ok(r.errors.some((e) => e.includes("不整合")), r.errors.join("\n"));
});

// BLOCK 3
test("BLOCK3: peer_approvedにはdecision=approve必須", () => {
  const ledger = makeLedger();
  const ep = peerApprove(makeEpisode(), ledger);
  ep.review.decision = "request_changes";
  const r = validateEpisode(ep, CTX);
  assert.ok(r.errors.some((e) => e.includes("decision=approve")), r.errors.join("\n"));
});
test("BLOCK3: レビュー後の本文変更は旧レビュー無効 / version据え置き改変検出", () => {
  const ledger = makeLedger();
  const ep = peerApprove(makeEpisode(), ledger);
  ep.scenes[0].beats[1].text = "書き換えた台詞です。フィナンシェが三つあります。";
  // content_hash not updated: tamper detected directly.
  assert.ok(validateEpisode(ep, CTX).errors.some((e) => e.includes("content_hash")));
  // Even if content_hash is recomputed, the reviewed hash no longer matches.
  ep.content_hash = computeEpisodeHash(ep);
  assert.ok(validateEpisode(ep, CTX).errors.some((e) => e.includes("reviewed_episode_hash")));
});
test("BLOCK3: レビュー後の台帳変更は旧レビュー無効", () => {
  const ledger = makeLedger();
  const ep = peerApprove(makeEpisode(), ledger);
  ledger.facts[0].source_beat_ids = ["B02"];
  const r = validateLedger(ledger, ep, CTX);
  assert.ok(r.errors.some((e) => e.includes("reviewed_ledger_hash")), r.errors.join("\n"));
});
test("BLOCK3: peerレビューには外部証跡evidence必須", () => {
  const ledger = makeLedger();
  const ep = peerApprove(makeEpisode(), ledger);
  ep.review.evidence = null;
  assert.ok(validateEpisode(ep, CTX).errors.some((e) => e.includes("evidence")));
});

// P1 Fact Ledger
test("P1: knowledge_fact source_refの参照先存在確認", () => {
  const ep = makeEpisode();
  ep.fact_extraction[1] = "澪は紅茶の銘柄に詳しいと知られている。";
  ep.content_hash = computeEpisodeHash(ep);
  const ledger = makeLedger();
  ledger.facts[1] = { fact_id: "SS-FACT-0001-02", type: "knowledge_fact", text: ep.fact_extraction[1], source_beat_ids: ["B09"], source_ref: "interaction_event:INT-9999-99-99-X-X-99" };
  assert.ok(validateLedger(ledger, ep, CTX).errors.some((e) => e.includes("source_refが解決できません")));
  ledger.facts[1].source_ref = "interaction_event:INT-2026-05-05-A-G-03";
  assert.deepEqual(validateLedger(ledger, ep, CTX).errors, []);
  ledger.facts[1].source_ref = "character:student_Z";
  assert.ok(validateLedger(ledger, ep, CTX).errors.some((e) => e.includes("実在しないcharacter")));
});
test("P1: agreement_beat_idsはsource_beat_idsに含まれる必要がある", () => {
  const ep = makeEpisode();
  ep.scenes[0].beats.push(
    { beat_id: "BX1", type: "dialogue", speaker_id: "student_B", text: "明日もここで紅茶にしませんか。" },
    { beat_id: "BX2", type: "dialogue", speaker_id: "student_D", text: "いいですよ。約束しましょう。" }
  );
  ep.fact_extraction.push("澪とすみれは翌日の紅茶を約束した。");
  ep.content_hash = computeEpisodeHash(ep);
  const ledger = makeLedger();
  ledger.facts.push({ fact_id: "SS-FACT-0001-03", type: "commitment_candidate", text: "澪とすみれは翌日の紅茶を約束した。", source_beat_ids: ["BX1"], agreement_beat_ids: ["BX1", "BX2"] });
  const r = validateLedger(ledger, ep, CTX);
  assert.ok(r.errors.some((e) => e.includes("source_beat_idsに含まれている")), r.errors.join("\n"));
});
test("P1: fact_idの台帳またぎ重複検出", () => {
  const ep2 = makeEpisode({ episode_id: "SS-EP-0002", idempotency_key: "ep-0002", story_card_id: "SS-CARD-0002" });
  const ledger2 = makeLedger({ ledger_id: "SS-LEDGER-0002", episode_id: "SS-EP-0002" });
  const r = validateWorkspace({
    cards: [makeCard(), makeCard({ card_id: "SS-CARD-0002", idempotency_key: "card-0002" })],
    episodes: [makeEpisode(), ep2], ledgers: [makeLedger(), ledger2],
    state: makeState(), auditLog: makeAudit(), ...CTX
  });
  assert.ok(r.errors.some((e) => e.includes("複数台帳をまたいで重複")), r.errors.join("\n"));
});

// P1 Schema integration
test("P1: schema必須項目とvalidator必須項目が一致する", () => {
  const schemas = loadSchemas();
  for (const kind of ["card", "episode", "ledger"]) {
    assert.deepEqual([...schemas[kind].required].sort(), [...REQUIRED_FIELDS[kind]].sort(), kind);
  }
});
test("P1: schema違反（未定義プロパティ・enum外）はvalidatorで検出", () => {
  const ep = makeEpisode();
  ep.unknown_field = true;
  assert.ok(validateEpisode(ep, CTX).errors.some((e) => e.includes("未定義プロパティ")));
  const ep2 = makeEpisode({ status: "bogus" });
  assert.ok(validateEpisode(ep2, CTX).errors.some((e) => e.includes("enum外")));
});

// P2
test("P2: 漢数字複合数値の正規化", () => {
  assert.deepEqual(extractNumbers("二十三人"), ["23"]);
  assert.deepEqual(extractNumbers("百五円"), ["105"]);
  assert.deepEqual(extractNumbers("二百三十四個"), ["234"]);
  assert.deepEqual(extractNumbers("千円"), ["1000"]);
  assert.deepEqual(extractNumbers("一万二千円"), ["12000"]);
});
test("P2: audit actor必須・既知actorのみ", () => {
  const log = makeAudit();
  log.entries[0].actor = "unknown-bot";
  log.entries[0].hash = require("../scripts/ss-first").auditHash(log.entries[0]);
  assert.ok(verifyAuditLog(log).errors.some((e) => e.includes("actor")));
  assert.throws(() => appendAuditEntry({ entries: [] }, { recorded_at: "2026-12-23T21:30:00+09:00", actor: null, action: "x" }));
});
test("P2: カード候補は直近3本の場所・活動・同一キャストを避ける", () => {
  const history = [
    { participants: ["student_A", "student_B"], location: "中庭", activity: "季節のものを観察する", variety_tags: [] },
    { participants: ["student_C", "student_D"], location: "食堂", activity: "手作りの小物を試作する", variety_tags: [] },
    { participants: ["student_E", "student_F"], location: "寮ラウンジ", activity: "焼き菓子や飲み物を分ける", variety_tags: [] }
  ];
  const out = suggestCards({ history, characterIds: [...CHARACTER_IDS], seed: "audit-seed", count: 5, gameDate: "2026-05-06" });
  assert.equal(out.length, 5);
  for (const c of out) {
    assert.ok(!history.some((h) => h.location === c.location), c.location);
    assert.ok(!history.some((h) => h.activity === c.activity), c.activity);
    assert.ok(!history.some((h) => [...h.participants].sort().join(",") === c.participants.join(",")));
  }
  const again = suggestCards({ history, characterIds: [...CHARACTER_IDS], seed: "audit-seed", count: 5, gameDate: "2026-05-06" });
  assert.deepEqual(out, again);
});

// P1 ops: full lifecycle in a temp workspace
test("P1 ops: 発行→割当→登録→レビュー→候補化→承認と作者交代・二重実行防止", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ss-first-ops-"));
  const repo = path.join(__dirname, "..");
  fs.cpSync(path.join(repo, "characters"), path.join(root, "characters"), { recursive: true });
  fs.cpSync(path.join(repo, "schemas"), path.join(root, "schemas"), { recursive: true });
  fs.mkdirSync(path.join(root, "ss-first", "cards"), { recursive: true });
  fs.mkdirSync(path.join(root, "ss-first", "episodes"), { recursive: true });
  fs.mkdirSync(path.join(root, "ss-first", "ledger"), { recursive: true });
  fs.writeFileSync(path.join(root, "ss-first", "state.json"), JSON.stringify(makeState(), null, 2));
  fs.writeFileSync(path.join(root, "ss-first", "audit_log.json"), JSON.stringify(makeAudit(), null, 2));
  const opts = { actor: "NarrativeGM", at: "2026-12-24T09:00:00+09:00" };

  const card = makeCard({ status: "ready", assigned_author_ai: null });
  ops.issueCard(root, card, opts);
  assert.throws(() => ops.issueCard(root, makeCard({ card_id: "SS-CARD-0002" }), opts), /idempotency/);
  ops.assignCard(root, "SS-CARD-0001", "Muse", opts);
  const ep = makeEpisode({ status: "draft" });
  delete ep.content_hash;
  ops.registerEpisode(root, ep, makeLedger(), { actor: "Muse", at: "2026-12-24T10:00:00+09:00" });
  ops.submitForReview(root, "SS-EP-0001", { actor: "Muse", at: "2026-12-24T11:00:00+09:00" });
  // Self-review does not approve or rotate the author.
  ops.recordReview(root, "SS-EP-0001",
    { reviewer_ai: "Muse", decision: "approve", evidence: { source: "github-pr-review", reference: "https://github.com/garena123-git/seven-sisters/pull/8#pullrequestreview-333333333" } },
    { actor: "Muse", at: "2026-12-24T12:00:00+09:00" });
  let state = JSON.parse(fs.readFileSync(path.join(root, "ss-first", "state.json"), "utf8"));
  assert.equal(state.author_rotation.next_author_ai, "Muse");
  assert.throws(() => ops.setLedgerCandidate(root, "SS-EP-0001", opts), /peer_approved/);
  // Peer approval rotates the author and unlocks candidate -> human approval.
  ops.recordReview(root, "SS-EP-0001",
    { reviewer_ai: "ChatGPT", decision: "approve", evidence: { source: "github-pr-review", reference: "https://github.com/garena123-git/seven-sisters/pull/8#pullrequestreview-123456789" } },
    { actor: "ChatGPT", at: "2026-12-24T13:00:00+09:00" });
  state = JSON.parse(fs.readFileSync(path.join(root, "ss-first", "state.json"), "utf8"));
  assert.equal(state.author_rotation.next_author_ai, "ChatGPT");
  ops.setLedgerCandidate(root, "SS-EP-0001", opts);
  ops.approveLedger(root, "SS-EP-0001",
    { approver_type: "human", approver: "garena", decision: "approved", evidence: { source: "github-pr-review", reference: "https://github.com/garena123-git/seven-sisters/pull/8#pullrequestreview-222222222" } },
    { actor: "human:garena", at: "2026-12-24T14:00:00+09:00" });
  const ledger = JSON.parse(fs.readFileSync(path.join(root, "ss-first", "ledger", "SS-LEDGER-0001.json"), "utf8"));
  assert.equal(ledger.canonical_status, "approved");
  const audit = JSON.parse(fs.readFileSync(path.join(root, "ss-first", "audit_log.json"), "utf8"));
  assert.deepEqual(verifyAuditLog(audit).errors, []);
  assert.ok(audit.entries.length >= 7);
  // Idempotency: reserve -> matching operation consumes the key; reuse refused.
  ops.reserve(root, "op-key-1", "issue-card", { ...opts, targetId: "SS-CARD-0002" });
  assert.throws(() => ops.reserve(root, "op-key-1", "issue-card", { ...opts, targetId: "SS-CARD-0002" }), /二重実行防止/);
  ops.issueCard(root, makeCard({ card_id: "SS-CARD-0002", idempotency_key: "op-key-1", status: "ready", assigned_author_ai: null }), opts);
  assert.throws(() => ops.issueCard(root, makeCard({ card_id: "SS-CARD-0003", idempotency_key: "op-key-1", status: "ready", assigned_author_ai: null }), opts), /消費済み/);
  fs.rmSync(root, { recursive: true, force: true });
});
test("P1 ops: 検証失敗時は書き込みがロールバックされる", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ss-first-ops-"));
  const repo = path.join(__dirname, "..");
  fs.cpSync(path.join(repo, "characters"), path.join(root, "characters"), { recursive: true });
  fs.cpSync(path.join(repo, "schemas"), path.join(root, "schemas"), { recursive: true });
  fs.mkdirSync(path.join(root, "ss-first", "cards"), { recursive: true });
  fs.mkdirSync(path.join(root, "ss-first", "episodes"), { recursive: true });
  fs.mkdirSync(path.join(root, "ss-first", "ledger"), { recursive: true });
  fs.writeFileSync(path.join(root, "ss-first", "state.json"), JSON.stringify(makeState(), null, 2));
  fs.writeFileSync(path.join(root, "ss-first", "audit_log.json"), JSON.stringify(makeAudit(), null, 2));
  const bad = makeCard({ status: "ready", assigned_author_ai: null, participants: ["student_Z", "student_B"] });
  assert.throws(() => ops.issueCard(root, bad, { actor: "NarrativeGM", at: "2026-12-24T09:00:00+09:00" }));
  assert.equal(fs.existsSync(path.join(root, "ss-first", "cards", "SS-CARD-0001.json")), false);
  const state = JSON.parse(fs.readFileSync(path.join(root, "ss-first", "state.json"), "utf8"));
  assert.deepEqual(state.idempotency_reservations, []);
  fs.rmSync(root, { recursive: true, force: true });
});
