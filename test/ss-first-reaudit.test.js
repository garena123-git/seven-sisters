"use strict";
/* Regression tests for the second independent audit (re-audit) on PR #8. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const {
  validateEpisode, validateLedger, validateState, validateEvidence,
  computeEpisodeHash, computeLedgerHash, appendAuditEntry, verifyAuditLog
} = require("../scripts/ss-first");
const ops = require("../scripts/ss-first-ops");
const EVIDENCE = { source: "github-pr-review", reference: "https://github.com/garena123-git/seven-sisters/pull/8" };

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
  ep.review = {
    status: "peer_approved", declared_review_kind: "peer", reviewer_ai: "ChatGPT", decision: "approve",
    notes: "ok", reviewed_at: "2026-12-23T22:00:00+09:00", reviewed_version: ep.version,
    reviewed_episode_hash: ep.content_hash, reviewed_ledger_hash: computeLedgerHash(ledger),
    evidence: { source: "chat-record", reference: "chat:peer-1", recorded_at: "2026-12-23T22:00:00+09:00" }
  };
  return ep;
}


function makeWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ss-first-reaudit-"));
  const repo = path.join(__dirname, "..");
  fs.cpSync(path.join(repo, "characters"), path.join(root, "characters"), { recursive: true });
  fs.cpSync(path.join(repo, "schemas"), path.join(root, "schemas"), { recursive: true });
  for (const d of ["cards", "episodes", "ledger"]) fs.mkdirSync(path.join(root, "ss-first", d), { recursive: true });
  fs.writeFileSync(path.join(root, "ss-first", "state.json"), JSON.stringify(makeState(), null, 2));
  fs.writeFileSync(path.join(root, "ss-first", "audit_log.json"), JSON.stringify(makeAudit(), null, 2));
  return root;
}
function approvedWorkspace() {
  const root = makeWorkspace();
  const opts = { actor: "NarrativeGM", at: "2026-12-24T09:00:00+09:00" };
  ops.issueCard(root, makeCard({ status: "ready", assigned_author_ai: null }), opts);
  ops.assignCard(root, "SS-CARD-0001", "Muse", opts);
  const ep = makeEpisode({ status: "draft" }); delete ep.content_hash;
  ops.registerEpisode(root, ep, makeLedger(), { actor: "Muse", at: "2026-12-24T10:00:00+09:00" });
  ops.submitForReview(root, "SS-EP-0001", { actor: "Muse", at: "2026-12-24T11:00:00+09:00" });
  ops.recordReview(root, "SS-EP-0001", { reviewer_ai: "ChatGPT", decision: "approve", evidence: EVIDENCE },
    { actor: "ChatGPT", at: "2026-12-24T12:00:00+09:00" });
  ops.setLedgerCandidate(root, "SS-EP-0001", opts);
  return root;
}

// BLOCK 1
test("再監査BLOCK1: AI actorによる人間承認の偽装登録は拒否", () => {
  const root = approvedWorkspace();
  const approval = { approver_type: "human", approver: "garena", decision: "approved", evidence: EVIDENCE };
  for (const actor of ["Muse", "ChatGPT", "NarrativeGM", "human:someone-else"]) {
    assert.throws(() => ops.approveLedger(root, "SS-EP-0001", approval, { actor, at: "2026-12-24T13:00:00+09:00" }), /偽装登録は拒否/, actor);
  }
  // Evidence is mandatory even for the right human actor.
  assert.throws(() => ops.approveLedger(root, "SS-EP-0001",
    { approver_type: "human", approver: "garena", decision: "approved" },
    { actor: "human:garena", at: "2026-12-24T13:00:00+09:00" }), /evidence/);
  ops.approveLedger(root, "SS-EP-0001", approval, { actor: "human:garena", at: "2026-12-24T13:00:00+09:00" });
  fs.rmSync(root, { recursive: true, force: true });
});
test("再監査BLOCK1: cutover scopeは権限配列で個別強制される", () => {
  const base = { approver_type: "human", approver: "garena", approved_at: "2026-12-24T09:00:00+09:00", evidence: EVIDENCE };
  // Free-text scope no longer passes.
  let r = validateState(makeState({ mode: "production", canon_writes_enabled: true, cutover_approval: { ...base, scope: "read-only" } }));
  assert.ok(r.errors.some((e) => e.includes("scopes")), r.errors.join("\n"));
  // production scope alone does not enable canon writes.
  r = validateState(makeState({ mode: "production", canon_writes_enabled: true, cutover_approval: { ...base, scopes: ["production"] } }));
  assert.ok(r.errors.some((e) => e.includes("canon_writes")), r.errors.join("\n"));
  // legacy_slot resume needs its own scope.
  r = validateState(makeState({ legacy_slot_status: "running", cutover_approval: { ...base, scopes: ["production", "canon_writes"] } }));
  assert.ok(r.errors.some((e) => e.includes("legacy_slot")), r.errors.join("\n"));
  // Unknown scope value rejected; full set passes; evidence mandatory.
  r = validateState(makeState({ mode: "production", canon_writes_enabled: true, cutover_approval: { ...base, scopes: ["production", "canon_writes", "everything"] } }));
  assert.ok(r.errors.length > 0);
  r = validateState(makeState({ mode: "production", canon_writes_enabled: true, legacy_slot_status: "running", cutover_approval: { ...base, scopes: ["production", "canon_writes", "legacy_slot"] } }));
  assert.deepEqual(r.errors, []);
  r = validateState(makeState({ mode: "production", cutover_approval: { ...base, scopes: ["production"], evidence: null } }));
  assert.ok(r.errors.some((e) => e.includes("evidence")), r.errors.join("\n"));
});
test("再監査BLOCK1: 台帳approvedはevidenceなしではerror", () => {
  const ledger = makeLedger({ canonical_status: "approved", approval: { approver_type: "human", approver: "garena", decision: "approved", approved_at: "2026-12-24T09:00:00+09:00" } });
  const ep = peerApprove(makeEpisode(), ledger);
  assert.ok(validateLedger(ledger, ep, CTX).errors.some((e) => e.includes("approval.evidence")));
});

// BLOCK 2
test("再監査BLOCK2: レビュー後のcontinuity_refs/author_ai/story_card_id変更は旧レビュー無効", () => {
  for (const mutate of [
    (ep) => { ep.continuity_refs = [{ type: "interaction_event", id: "INT-2026-05-05-A-G-03" }]; },
    (ep) => { ep.author_ai = "ChatGPT"; },
    (ep) => { ep.story_card_id = "SS-CARD-9999"; },
    (ep) => { ep.episode_id = "SS-EP-9999"; }
  ]) {
    const ledger = makeLedger();
    const ep = peerApprove(makeEpisode(), ledger);
    mutate(ep);
    // Even recomputing content_hash cannot revive the old review.
    ep.content_hash = computeEpisodeHash(ep);
    const r = validateEpisode(ep, CTX);
    assert.ok(r.errors.some((e) => e.includes("reviewed_episode_hash")), r.errors.join("\n"));
  }
});

// P1-1
test("再監査P1-1: assignCardはnext_author_aiを強制し例外は理由必須+監査記録", () => {
  const root = makeWorkspace();
  const opts = { actor: "NarrativeGM", at: "2026-12-24T09:00:00+09:00" };
  ops.issueCard(root, makeCard({ status: "ready", assigned_author_ai: null }), opts);
  // next_author_ai is Muse in makeState.
  assert.throws(() => ops.assignCard(root, "SS-CARD-0001", "ChatGPT", opts), /作者交代違反/);
  ops.assignCard(root, "SS-CARD-0001", "ChatGPT", { ...opts, exceptionReason: "相手AI実行不可のため" });
  const audit = JSON.parse(fs.readFileSync(path.join(root, "ss-first", "audit_log.json"), "utf8"));
  assert.ok(audit.entries.some((e) => e.action === "card_assigned" && e.detail.includes("rotation_exception") && e.detail.includes("相手AI実行不可")));
  fs.rmSync(root, { recursive: true, force: true });
});

// P1-2
test("再監査P1-2: reserveしたキーは同一action/対象の実行で消費され、流用は拒否", () => {
  const root = makeWorkspace();
  const opts = { actor: "NarrativeGM", at: "2026-12-24T09:00:00+09:00" };
  ops.reserve(root, "key-a", "issue-card", { ...opts, targetId: "SS-CARD-0001" });
  // Wrong target reuse refused.
  assert.throws(() => ops.issueCard(root, makeCard({ card_id: "SS-CARD-0002", idempotency_key: "key-a", status: "ready", assigned_author_ai: null }), opts), /流用拒否/);
  // Matching execution consumes it.
  ops.issueCard(root, makeCard({ status: "ready", assigned_author_ai: null, idempotency_key: "key-a" }), opts);
  const state = JSON.parse(fs.readFileSync(path.join(root, "ss-first", "state.json"), "utf8"));
  assert.equal(state.idempotency_reservations.find((r) => r.key === "key-a").status, "consumed");
  // Wrong action reuse refused.
  ops.reserve(root, "key-b", "register-episode", opts);
  assert.throws(() => ops.issueCard(root, makeCard({ card_id: "SS-CARD-0003", idempotency_key: "key-b", status: "ready", assigned_author_ai: null }), opts), /流用拒否/);
  fs.rmSync(root, { recursive: true, force: true });
});
test("再監査P1-2: lockfile保持中は並列操作が拒否され、stale lockは引き継げる", () => {
  const root = makeWorkspace();
  const opts = { actor: "NarrativeGM", at: "2026-12-24T09:00:00+09:00" };
  const release = ops.acquireLock(root, opts);
  assert.throws(() => ops.reserve(root, "k1", "issue-card", opts), /並列実行は拒否/);
  release();
  ops.reserve(root, "k1", "issue-card", opts);
  // Stale lock takeover.
  const lockFile = path.join(root, "ss-first", ".ops.lock");
  fs.writeFileSync(lockFile, "{}");
  const old = new Date(Date.now() - 10 * 60 * 1000);
  fs.utimesSync(lockFile, old, old);
  ops.reserve(root, "k2", "issue-card", opts);
  fs.rmSync(root, { recursive: true, force: true });
});

// P1-3
test("再監査P1-3: rename途中のI/Oエラーで全ファイルがロールバックされる", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ss-first-atomic-"));
  const a = path.join(dir, "a.json"), b = path.join(dir, "b.json");
  fs.writeFileSync(a, JSON.stringify({ v: 1 })); fs.writeFileSync(b, JSON.stringify({ v: 1 }));
  assert.throws(() => ops.atomicWriteFiles(
    [{ file: a, data: { v: 2 } }, { file: b, data: { v: 2 } }],
    { journalFile: path.join(dir, ".ops-journal"), failAfterRenames: 1 }), /injected I\/O error/);
  assert.deepEqual(JSON.parse(fs.readFileSync(a, "utf8")), { v: 1 });
  assert.deepEqual(JSON.parse(fs.readFileSync(b, "utf8")), { v: 1 });
  assert.equal(fs.existsSync(path.join(dir, ".ops-journal")), false);
  fs.rmSync(dir, { recursive: true, force: true });
});
test("再監査P1-3: rename途中クラッシュはjournalから復旧し全戻しになる", () => {
  const root = makeWorkspace();
  const opts = { actor: "NarrativeGM", at: "2026-12-24T09:00:00+09:00" };
  ops.issueCard(root, makeCard({ status: "ready", assigned_author_ai: null }), opts);
  const cardFile = path.join(root, "ss-first", "cards", "SS-CARD-0001.json");
  const stateFile = path.join(root, "ss-first", "state.json");
  const before = fs.readFileSync(cardFile, "utf8");
  // Simulate a crash mid-commit: first rename done, process dies.
  assert.throws(() => ops.atomicWriteFiles(
    [{ file: cardFile, data: { ...JSON.parse(before), status: "assigned" } }, { file: stateFile, data: makeState() }],
    { journalFile: path.join(root, "ss-first", ".ops-journal"), simulateCrashAfterRenames: 1 }), /simulated crash/);
  assert.notEqual(fs.readFileSync(cardFile, "utf8"), before);
  // Next operation auto-recovers under lock before proceeding.
  ops.reserve(root, "after-crash", "issue-card", opts);
  assert.equal(fs.readFileSync(cardFile, "utf8"), before);
  assert.equal(fs.existsSync(path.join(root, "ss-first", ".ops-journal")), false);
  fs.rmSync(root, { recursive: true, force: true });
});

// P2
test("再監査P2: ss-first/欠落でvalidate.jsが失敗する（検証迂回防止）", () => {
  const repo = path.join(__dirname, "..");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ss-first-nows-"));
  // Copy repo minus ss-first/ and .git (validate walks the whole tree).
  fs.cpSync(repo, root, { recursive: true, filter: (src) => {
    const rel = path.relative(repo, src);
    return !(rel === ".git" || rel.startsWith(".git" + path.sep) || rel === "ss-first" || rel.startsWith("ss-first" + path.sep));
  }});
  let failed = false;
  try { execFileSync(process.execPath, [path.join(root, "scripts", "validate.js")], { encoding: "utf8" }); }
  catch (e) { failed = true; assert.match(String(e.stderr), /ss-first\/ワークスペースが欠落/); }
  assert.ok(failed, "ss-first欠落でvalidateが成功してはいけない");
  fs.rmSync(root, { recursive: true, force: true });
});
test("再監査P2: evidence source enumとreference形式を検証する", () => {
  assert.ok(validateEvidence({ source: "chat", reference: "x" }, "ev").length > 0);
  assert.ok(validateEvidence({ source: "github-pr-review", reference: "PR#8" }, "ev").length > 0);
  assert.ok(validateEvidence({ source: "chat-record", reference: "https://example.com" }, "ev").length > 0);
  assert.deepEqual(validateEvidence(EVIDENCE, "ev"), []);
  assert.deepEqual(validateEvidence({ source: "chat-record", reference: "chat:abc-123" }, "ev"), []);
});
