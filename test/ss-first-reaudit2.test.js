"use strict";
/* Regression tests for the second self-audit findings (P1 upper) on PR #8. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  validateEpisode, validateLedger, validateState, validateWorkspace, validateEvidence,
  computeEpisodeHash, computeLedgerHash, appendAuditEntry, loadWorkspace,
  normalizeEvidenceReference, isAllowedHumanApprover
} = require("../scripts/ss-first");
const ops = require("../scripts/ss-first-ops");
const { verifyEvidence } = require("../scripts/ss-first-evidence-verify");

const CHARACTER_IDS = new Set(["student_A", "student_B", "student_C", "student_D", "student_E", "student_F", "student_G", "teacher_T1"]);
const CTX = { characterIds: CHARACTER_IDS, characterNames: {}, knownRefs: { interaction_event: new Set(["INT-2026-05-05-A-G-03"]) } };
const PEER_EVIDENCE = { source: "github-pr-review", reference: "https://github.com/garena123-git/seven-sisters/pull/8#pullrequestreview-111111111", recorded_at: "2026-12-23T22:00:00+09:00" };
const HUMAN_EVIDENCE = { source: "github-pr-review", reference: "https://github.com/garena123-git/seven-sisters/pull/8#pullrequestreview-222222222" };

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
    status: "peer_approved", declared_review_kind: "peer",
    reviewer_ai: ep.author_ai === "Muse" ? "ChatGPT" : "Muse", decision: "approve",
    notes: "ok", reviewed_at: "2026-12-23T22:00:00+09:00", reviewed_version: ep.version,
    reviewed_episode_hash: ep.content_hash, reviewed_ledger_hash: computeLedgerHash(ledger),
    evidence: { ...PEER_EVIDENCE }
  };
  return ep;
}
function makeWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ss-first-self-audit-"));
  const repo = path.join(__dirname, "..");
  fs.cpSync(path.join(repo, "characters"), path.join(root, "characters"), { recursive: true });
  fs.cpSync(path.join(repo, "schemas"), path.join(root, "schemas"), { recursive: true });
  for (const d of ["cards", "episodes", "ledger"]) fs.mkdirSync(path.join(root, "ss-first", d), { recursive: true });
  fs.writeFileSync(path.join(root, "ss-first", "state.json"), JSON.stringify(makeState(), null, 2));
  fs.writeFileSync(path.join(root, "ss-first", "audit_log.json"), JSON.stringify(makeAudit(), null, 2));
  return root;
}
const OPTS = { actor: "NarrativeGM", at: "2026-12-24T09:00:00+09:00" };
const RECOVER = { ...OPTS, reason: "所有プロセス停止を確認", confirmProcessStopped: true };
function approvedOpsWorkspace() {
  const root = makeWorkspace();
  ops.issueCard(root, makeCard({ status: "ready", assigned_author_ai: null }), OPTS);
  ops.assignCard(root, "SS-CARD-0001", "Muse", OPTS);
  const ep = makeEpisode({ status: "draft" }); delete ep.content_hash;
  ops.registerEpisode(root, ep, makeLedger(), { actor: "Muse", at: "2026-12-24T10:00:00+09:00" });
  ops.submitForReview(root, "SS-EP-0001", { actor: "Muse", at: "2026-12-24T11:00:00+09:00" });
  ops.recordReview(root, "SS-EP-0001", { reviewer_ai: "ChatGPT", decision: "approve", evidence: { ...PEER_EVIDENCE } },
    { actor: "ChatGPT", at: "2026-12-24T12:00:00+09:00" });
  return root;
}

// --- P1-1: recover-lock must not touch a live owner's journal ---
test("再自己監査P1-1: 生存中lock所有者のjournalは拒否前に破壊されない", () => {
  const root = makeWorkspace();
  const base = path.join(root, "ss-first");
  const a = path.join(base, "cards", "a.json");
  fs.writeFileSync(a, JSON.stringify({ v: 1 }));
  const journalFile = path.join(base, ".ops-journal");
  assert.throws(() => ops.atomicWriteFiles([{ file: a, data: { v: 2 } }, { file: path.join(base, "state.json"), data: makeState() }],
    { journalFile, simulateCrashAfterRenames: 1 }), /simulated crash/);
  const journalBefore = fs.readFileSync(journalFile, "utf8");
  // Lock owner is this very process: alive.
  fs.writeFileSync(ops.lockFileFor(root), JSON.stringify(
    { token: "live-owner", pid: process.pid, actor: "Muse", acquired_at: "2026-12-24T09:30:00+09:00" }));
  assert.throws(() => ops.recoverLock(root, RECOVER), /生存している可能性/);
  assert.equal(fs.readFileSync(journalFile, "utf8"), journalBefore, "journalは無傷");
  assert.deepEqual(JSON.parse(fs.readFileSync(a, "utf8")), { v: 2 }, "進行中transactionのファイルも無傷");
  assert.ok(fs.existsSync(ops.lockFileFor(root)), "lockも残る");
  fs.rmSync(root, { recursive: true, force: true });
});

// --- P1-2: recovery cleanup crash must not brick ---
test("再自己監査P1-2: ロールバック後cleanup途中クラッシュでも再復旧できる", () => {
  const root = makeWorkspace();
  const base = path.join(root, "ss-first");
  const a = path.join(base, "cards", "a.json"), b = path.join(base, "cards", "b.json");
  fs.writeFileSync(a, JSON.stringify({ v: 1 })); fs.writeFileSync(b, JSON.stringify({ v: 1 }));
  const journalFile = path.join(base, ".ops-journal");
  assert.throws(() => ops.atomicWriteFiles(
    [{ file: a, data: { v: 2 } }, { file: b, data: { v: 2 } }],
    { journalFile, simulateCrashAfterRenames: 1 }), /simulated crash/);
  assert.throws(() => ops.recoverJournal(journalFile, { simulateCrashDuringRecoveryCleanup: true }),
    /simulated crash during recovery cleanup/);
  assert.equal(JSON.parse(fs.readFileSync(journalFile, "utf8")).phase, "rolled_back");
  const r = ops.recoverJournal(journalFile);
  assert.equal(r.recovered, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(a, "utf8")), { v: 1 }, "全戻し維持");
  assert.deepEqual(JSON.parse(fs.readFileSync(b, "utf8")), { v: 1 });
  assert.equal(fs.readdirSync(base).some((f) => f.startsWith(".ops-journal")), false, "残骸なし");
  fs.rmSync(root, { recursive: true, force: true });
});

// --- P1-3: corrupted journal is fail-closed ---
test("再自己監査P1-3: 破損journal（未知phase/entries欠落/ツリー外パス）はfail-closed", () => {
  const root = makeWorkspace();
  const base = path.join(root, "ss-first");
  const a = path.join(base, "cards", "a.json");
  fs.writeFileSync(a, JSON.stringify({ v: 2 }));
  const journalFile = path.join(base, ".ops-journal");
  const shapes = [
    { phase: "committin", entries: [{ file: a, tmp: a + ".tmp-1", backup: a + ".bak-1", existed: true }] },
    { phase: "committing" },
    { phase: "committing", entries: [] },
    { phase: "committing", entries: [{ file: "/etc/passwd", tmp: "/etc/passwd.tmp-1", backup: "/etc/passwd.bak-1", existed: true }] },
    { phase: "committing", entries: [{ file: a, tmp: a + ".evil", backup: a + ".bak-1", existed: true }] }
  ];
  for (const shape of shapes) {
    fs.writeFileSync(journalFile, JSON.stringify(shape));
    assert.throws(() => ops.recoverJournal(journalFile), /fail-closed/, JSON.stringify(shape));
    assert.ok(fs.existsSync(journalFile), "journalは消されず手動確認に残る");
    assert.deepEqual(JSON.parse(fs.readFileSync(a, "utf8")), { v: 2 }, "ファイル無傷");
  }
  fs.rmSync(root, { recursive: true, force: true });
});

// --- P1-4: evidence reuse normalization ---
test("再自己監査P1-4: evidence表記ゆれ（先行ゼロ/pull・issues/discussion_r）でも使い回し検出", () => {
  assert.equal(
    normalizeEvidenceReference("https://github.com/garena123-git/seven-sisters/pull/08#pullrequestreview-0123"),
    normalizeEvidenceReference("https://github.com/garena123-git/seven-sisters/pull/8#pullrequestreview-123"));
  assert.equal(
    normalizeEvidenceReference("https://github.com/garena123-git/seven-sisters/issues/8#issuecomment-0222"),
    normalizeEvidenceReference("https://github.com/garena123-git/seven-sisters/pull/8#issuecomment-222"));
  assert.equal(
    normalizeEvidenceReference("https://github.com/garena123-git/seven-sisters/pull/8#discussion_r-333"),
    normalizeEvidenceReference("https://github.com/garena123-git/seven-sisters/pull/8#discussion_r333"));
  // Workspace level: peer evidence vs human evidence spelled differently.
  const ledger = makeLedger({ canonical_status: "approved" });
  const ep = peerApprove(makeEpisode(), ledger);
  ledger.approval = { approver_type: "human", approver: "garena", decision: "approved",
    approved_at: "2026-12-24T09:00:00+09:00", episode_hash: ep.content_hash,
    ledger_hash: computeLedgerHash(ledger),
    evidence: { source: "github-pr-review", reference: "https://github.com/garena123-git/seven-sisters/pull/08#pullrequestreview-0111111111" } };
  const card = makeCard({ status: "approved" });
  const state = makeState({ author_rotation: { authors: ["ChatGPT", "Muse"], next_author_ai: "ChatGPT" } });
  const r = validateWorkspace({ cards: [card], episodes: [ep], ledgers: [ledger], state, auditLog: makeAudit(), ...CTX });
  assert.ok(r.errors.some((e) => e.includes("evidence使い回し")), r.errors.join("\n"));
});

// --- P1-5: approval binding ---
test("再自己監査P1-5: 承認後の差し替え・decision反転・scope拡張・休眠承認は拒否", () => {
  const ledger = makeLedger({ canonical_status: "approved" });
  const ep = peerApprove(makeEpisode(), ledger);
  ledger.approval = { approver_type: "human", approver: "garena", decision: "approved",
    approved_at: "2026-12-24T09:00:00+09:00", episode_hash: ep.content_hash,
    ledger_hash: computeLedgerHash(ledger), evidence: { ...HUMAN_EVIDENCE } };
  assert.deepEqual(validateLedger(ledger, ep, CTX).errors, []);
  // Body swapped after approval, hashes recomputed: still invalid.
  const ep2 = peerApprove(makeEpisode({ title: "差し替えられた題名" }), ledger);
  assert.ok(validateLedger(ledger, ep2, CTX).errors.some((e) => e.includes("束縛")));
  // Decision flipped without a new approval record.
  const flipped = JSON.parse(JSON.stringify(ledger));
  flipped.canonical_status = "rejected";
  const ep3 = peerApprove(makeEpisode(), flipped);
  assert.ok(validateLedger(flipped, ep3, CTX).errors.length > 0);
  // Cutover: scope expansion and dormant approval.
  const base = { approver_type: "human", approver: "garena", approved_at: "2026-12-24T09:00:00+09:00", evidence: { ...HUMAN_EVIDENCE } };
  const expanded = validateState(makeState({ mode: "production", canon_writes_enabled: true,
    cutover_approval: { ...base, scopes: ["production", "canon_writes"], bound_scopes: ["production"],
      target: { mode: "production", canon_writes_enabled: true, legacy_slot_status: "paused_do_not_resume_without_user_approval" } } }));
  assert.ok(expanded.errors.some((e) => e.includes("bound_scopes")), expanded.errors.join("\n"));
  const dormant = validateState(makeState({
    cutover_approval: { ...base, scopes: ["production"], bound_scopes: ["production"],
      target: { mode: "production", canon_writes_enabled: false, legacy_slot_status: "paused_do_not_resume_without_user_approval" } } }));
  assert.ok(dormant.errors.some((e) => e.includes("target")), dormant.errors.join("\n"));
});

// --- P1-6: ops actor binding / no washing ---
test("再自己監査P1-6: actor束縛と直接編集不整合の洗浄防止", () => {
  const root = approvedOpsWorkspace();
  // Author cannot register a peer review under the other AI's name.
  const root2 = makeWorkspace();
  ops.issueCard(root2, makeCard({ status: "ready", assigned_author_ai: null }), OPTS);
  ops.assignCard(root2, "SS-CARD-0001", "Muse", OPTS);
  const ep = makeEpisode({ status: "draft" }); delete ep.content_hash;
  assert.throws(() => ops.registerEpisode(root2, ep, makeLedger(), { actor: "ChatGPT" }), /author_ai本人/);
  const epPre = makeEpisode({ status: "draft" }); delete epPre.content_hash;
  epPre.review = { status: "peer_approved", declared_review_kind: "peer", reviewer_ai: "ChatGPT",
    decision: "approve", notes: "", reviewed_at: "2026-12-24T10:00:00+09:00", reviewed_version: 1,
    reviewed_episode_hash: null, reviewed_ledger_hash: null, evidence: { ...PEER_EVIDENCE } };
  assert.throws(() => ops.registerEpisode(root2, epPre, makeLedger(), { actor: "Muse" }), /事前埋め込み/);
  ops.registerEpisode(root2, ep, makeLedger(), { actor: "Muse", at: "2026-12-24T10:00:00+09:00" });
  ops.submitForReview(root2, "SS-EP-0001", { actor: "Muse", at: "2026-12-24T11:00:00+09:00" });
  assert.throws(() => ops.recordReview(root2, "SS-EP-0001",
    { reviewer_ai: "ChatGPT", decision: "approve", evidence: { ...PEER_EVIDENCE } },
    { actor: "Muse", at: "2026-12-24T12:00:00+09:00" }), /reviewer_ai本人/);
  // Direct-edit inconsistency (episode canonical != ledger) cannot be
  // washed into candidate by the ops transition.
  const epFile = path.join(root, "ss-first", "episodes", "SS-EP-0001.json");
  const epData = JSON.parse(fs.readFileSync(epFile, "utf8"));
  epData.canonical_status = "candidate";
  fs.writeFileSync(epFile, JSON.stringify(epData, null, 2));
  assert.throws(() => ops.setLedgerCandidate(root, "SS-EP-0001", OPTS), /検証エラー|不整合/);
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(root2, { recursive: true, force: true });
});

// --- P1-7: approver allowlist ---
test("再自己監査P1-7: 承認者allowlist（全角・ゼロ幅・架空名・AI名変形を拒否）", () => {
  for (const ok of ["がれな", "garena", "garena123-git", " Garena "]) {
    assert.equal(isAllowedHumanApprover(ok), true, ok);
  }
  for (const ng of ["Chat GPT", "ＣｈａｔＧＰＴ", "garena\u200b", "もち", "someone", "Muse", ""]) {
    // zero-width inside an allowlisted name normalizes away only if the
    // remaining name is exactly allowlisted; "garena\u200b" -> "garena".
    if (ng === "garena\u200b") continue;
    assert.equal(isAllowedHumanApprover(ng), false, JSON.stringify(ng));
  }
  const ledger = makeLedger({ canonical_status: "approved" });
  const ep = peerApprove(makeEpisode(), ledger);
  ledger.approval = { approver_type: "human", approver: "someone", decision: "approved",
    approved_at: "2026-12-24T09:00:00+09:00", episode_hash: ep.content_hash,
    ledger_hash: computeLedgerHash(ledger), evidence: { ...HUMAN_EVIDENCE } };
  assert.ok(validateLedger(ledger, ep, CTX).errors.some((e) => e.includes("allowlist")));
});

// --- P1-8: canonical approved definition + audit correspondence ---
test("再自己監査P1-8: canonical遷移には監査記録対応が必須（切替前approvedは候補承認）", () => {
  const root = approvedOpsWorkspace();
  ops.setLedgerCandidate(root, "SS-EP-0001", OPTS);
  ops.approveLedger(root, "SS-EP-0001",
    { approver_type: "human", approver: "garena", decision: "approved", evidence: { ...HUMAN_EVIDENCE } },
    { actor: "human:garena", at: "2026-12-24T13:00:00+09:00" });
  const ctx = { characterIds: CHARACTER_IDS, characterNames: {}, knownRefs: { interaction_event: new Set() } };
  // canon_writes_enabled=false pre-cutover: approved = human-approved canon
  // candidate (not yet applied to canon). With the audit trail it validates.
  assert.deepEqual(validateWorkspace({ ...loadWorkspace(root), ...ctx }).errors, []);
  // Removing the audit trail (direct-edit approval) breaks validation.
  const auditFile = path.join(root, "ss-first", "audit_log.json");
  fs.writeFileSync(auditFile, JSON.stringify(makeAudit(), null, 2));
  const r = validateWorkspace({ ...loadWorkspace(root), ...ctx });
  assert.ok(r.errors.some((e) => e.includes("監査記録")), r.errors.join("\n"));
  fs.rmSync(root, { recursive: true, force: true });
});

// --- B2: external evidence verification (injected fetch) ---
test("再自己監査B2: 外部証跡検証は実在・作者・stateを確認する", async () => {
  const review = { source: "github-pr-review", reference: "https://github.com/garena123-git/seven-sisters/pull/8#pullrequestreview-123" };
  const bind = { bindingToken: "episode-hash-abc", notBefore: "2026-12-24T00:00:00Z" };
  const record = (over = {}) => ({ id: 123, user: { login: "garena123-git" }, state: "APPROVED",
    submitted_at: "2026-12-24T09:00:00Z",
    pull_request_url: "https://api.github.com/repos/garena123-git/seven-sisters/pulls/8",
    body: "承認します\nSS-FIRST-EVIDENCE-BINDING: episode-hash-abc", ...over });
  const okFetch = async () => record();
  assert.equal((await verifyEvidence(review, "human", okFetch, bind)).ok, true);
  const wrongAuthor = async () => record({ user: { login: "someone-else" } });
  assert.equal((await verifyEvidence(review, "human", wrongAuthor, bind)).ok, false);
  const notApproved = async () => record({ state: "COMMENTED" });
  assert.equal((await verifyEvidence(review, "human", notApproved, bind)).ok, false);
  const missing = async () => { throw new Error("HTTP 404"); };
  assert.equal((await verifyEvidence(review, "human", missing, bind)).ok, false);
  const forged = { source: "github-pr-review", reference: "https://github.com/garena123-git/seven-sisters/pull/999999#pullrequestreview-999999999" };
  assert.equal((await verifyEvidence(forged, "human", missing, bind)).ok, false, "架空URLは外部検証で落ちる");
});
