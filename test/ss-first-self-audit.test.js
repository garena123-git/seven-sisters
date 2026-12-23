"use strict";
/* Regression tests for the self-audit findings (BLOCK B1/B2 + P1) on PR #8. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  validateEpisode, validateLedger, validateState, validateWorkspace, validateEvidence,
  computeEpisodeHash, computeLedgerHash, appendAuditEntry, loadWorkspace
} = require("../scripts/ss-first");
const ops = require("../scripts/ss-first-ops");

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

// --- B1: recover-lock must resolve a pending journal, not destroy it ---
test("自己監査B1: journal=committing+lock残留からrecover-lockで全戻しになり混合状態にならない", () => {
  const root = makeWorkspace();
  const base = path.join(root, "ss-first");
  // A normal operation issues a card, then a later multi-file commit
  // crashes mid-rename: card file already replaced (assigned), state and
  // audit still old, journal=committing, .ops.lock left behind.
  ops.issueCard(root, makeCard({ status: "ready", assigned_author_ai: null }), OPTS);
  const cardFile = path.join(base, "cards", "SS-CARD-0001.json");
  const stateFile = path.join(base, "state.json");
  const auditFile = path.join(base, "audit_log.json");
  const cardBefore = fs.readFileSync(cardFile, "utf8");
  const stateBefore = fs.readFileSync(stateFile, "utf8");
  const journalFile = path.join(base, ".ops-journal");
  assert.throws(() => ops.atomicWriteFiles([
    { file: cardFile, data: { ...JSON.parse(cardBefore), status: "assigned", assigned_author_ai: "Muse" } },
    { file: stateFile, data: { ...JSON.parse(stateBefore), updated_at: "2026-12-24T10:00:00+09:00" } },
    { file: auditFile, data: makeAudit() }
  ], { journalFile, simulateCrashAfterRenames: 1 }), /simulated crash/);
  assert.equal(JSON.parse(fs.readFileSync(cardFile, "utf8")).status, "assigned", "前提: 一部だけ新版");
  assert.ok(fs.existsSync(journalFile), "前提: journal残留");
  // The crashed operation's lock is still there; recover() is refused by it,
  // so recover-lock is the only sanctioned path.
  fs.writeFileSync(ops.lockFileFor(root), JSON.stringify(
    { token: "dead-owner", pid: 999999, actor: "Muse", acquired_at: "2026-12-24T09:30:00+09:00" }));
  assert.throws(() => ops.reserve(root, "during", "issue-card", { ...OPTS, targetId: "SS-CARD-0002" }), /別のSS-first操作/);
  const r = ops.recoverLock(root, RECOVER);
  assert.equal(r.recovered, true);
  // All-old: the partially renamed card is rolled back, journal resolved.
  assert.equal(fs.readFileSync(cardFile, "utf8"), cardBefore, "カードは全戻し");
  assert.equal(fs.readFileSync(stateFile, "utf8"), stateBefore, "stateは全戻し");
  assert.equal(fs.readdirSync(base).some((f) => f.startsWith(".ops-journal")), false, "journal残骸なし");
  const audit = JSON.parse(fs.readFileSync(auditFile, "utf8"));
  assert.equal(audit.entries.filter((e) => e.action === "lock_recovered").length, 1);
  // Not bricked: the operation can be retried normally afterwards.
  ops.assignCard(root, "SS-CARD-0001", "Muse", OPTS);
  assert.equal(JSON.parse(fs.readFileSync(cardFile, "utf8")).status, "assigned");
  fs.rmSync(root, { recursive: true, force: true });
});

test("自己監査B1: atomicWriteFilesは既存journalを上書きせずfail-closed", () => {
  const root = makeWorkspace();
  const base = path.join(root, "ss-first");
  const a = path.join(base, "cards", "a.json");
  fs.writeFileSync(a, JSON.stringify({ v: 1 }));
  const journalFile = path.join(base, ".ops-journal");
  fs.writeFileSync(journalFile, JSON.stringify({ phase: "committing", entries: [] }));
  assert.throws(() => ops.atomicWriteFiles([{ file: a, data: { v: 2 } }], { journalFile }), /未解決のトランザクションjournal/);
  assert.deepEqual(JSON.parse(fs.readFileSync(a, "utf8")), { v: 1 }, "書き込みは行われていない");
  assert.ok(fs.existsSync(journalFile), "既存journalは保持される");
  fs.rmSync(root, { recursive: true, force: true });
});

// --- P1-1: cleanup deletion order ---
test("自己監査P1-1: cleanup途中クラッシュ（.prev削除後）でも復旧がthrowし続けない", () => {
  const root = makeWorkspace();
  const base = path.join(root, "ss-first");
  const a = path.join(base, "cards", "a.json"), b = path.join(base, "cards", "b.json");
  fs.writeFileSync(a, JSON.stringify({ v: 1 })); fs.writeFileSync(b, JSON.stringify({ v: 1 }));
  const journalFile = path.join(base, ".ops-journal");
  assert.throws(() => ops.atomicWriteFiles(
    [{ file: a, data: { v: 2 } }, { file: b, data: { v: 2 } }],
    { journalFile, simulateCrashDuringCleanup: "after-prev" }), /simulated crash during cleanup/);
  // journal=committed remains; recovery just cleans up, all-new stays.
  const r = ops.recoverWorkspace(root);
  assert.equal(r.recovered, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(a, "utf8")), { v: 2 });
  assert.deepEqual(JSON.parse(fs.readFileSync(b, "utf8")), { v: 2 });
  assert.equal(fs.readdirSync(base).some((f) => f.startsWith(".ops-journal")), false);
  fs.rmSync(root, { recursive: true, force: true });
});

test("自己監査P1-1: journal削除済み・.prevのみ・backupなしの残留でも復旧できる", () => {
  const root = makeWorkspace();
  const base = path.join(root, "ss-first");
  const a = path.join(base, "cards", "a.json");
  fs.writeFileSync(a, JSON.stringify({ v: 2 }));
  const journalFile = path.join(base, ".ops-journal");
  // Shape left by the old cleanup order crashing after journal+backup
  // deletion: only .prev (older phase) remains, backups are gone.
  fs.writeFileSync(journalFile + ".prev", JSON.stringify({
    phase: "committing",
    entries: [{ file: a, tmp: a + ".tmp-999", backup: a + ".bak-999", existed: true, backup_sha256: "0".repeat(64) }]
  }));
  const r = ops.recoverWorkspace(root);
  assert.equal(r.recovered, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(a, "utf8")), { v: 2 }, "確定済みの新版が保持される");
  assert.equal(fs.readdirSync(base).some((f) => f.startsWith(".ops-journal")), false);
  fs.rmSync(root, { recursive: true, force: true });
});

// --- P1-2: pidAlive EPERM ---
test("自己監査P1-2: pidAliveはEPERMをalive、ESRCHをdeadとして扱う", () => {
  const throwCode = (code) => () => { const e = new Error(code); e.code = code; throw e; };
  assert.equal(ops.pidAlive(4242, throwCode("EPERM")), "alive");
  assert.equal(ops.pidAlive(4242, throwCode("ESRCH")), "dead");
  assert.equal(ops.pidAlive(4242, throwCode("EINVAL")), "unknown");
  assert.equal(ops.pidAlive(4242, () => {}), "alive");
  assert.equal(ops.pidAlive(-1), "unknown");
});

// --- B2: evidence must be repo-bound PR review/comment, no reuse ---
test("自己監査B2: chat:/record:/他リポジトリ/commit証跡は全ゲートで拒否", () => {
  const forged = [
    { source: "chat-record", reference: "chat:anything" },
    { source: "human-approval-record", reference: "record:anything" },
    { source: "github-commit", reference: "https://github.com/garena123-git/seven-sisters/commit/" + "a".repeat(40) },
    { source: "github-pr-review", reference: "https://github.com/other/repo/pull/8#pullrequestreview-123" },
    { source: "github-pr-comment", reference: "https://github.com/other/repo/pull/8#issuecomment-123" }
  ];
  for (const ev of forged) {
    assert.ok(validateEvidence(ev, "ev", "peer").length > 0, "peer " + JSON.stringify(ev));
    assert.ok(validateEvidence(ev, "ev", "human").length > 0, "human " + JSON.stringify(ev));
  }
  // Peer gate is review-only; human gate also accepts comments.
  assert.ok(validateEvidence(HUMAN_EVIDENCE, "ev", "peer").length === 0);
  const comment = { source: "github-pr-comment", reference: "https://github.com/garena123-git/seven-sisters/pull/8#issuecomment-222222222" };
  assert.ok(validateEvidence(comment, "ev", "peer").length > 0, "peerにcomment証跡は不可");
  assert.deepEqual(validateEvidence(comment, "ev", "human"), []);
  // Forged cutover to production+canon+legacy no longer validates.
  const r = validateState(makeState({
    mode: "production", canon_writes_enabled: true, legacy_slot_status: "running",
    cutover_approval: { approver_type: "human", approver: "garena", approved_at: "2026-12-24T09:00:00+09:00",
      scopes: ["production", "canon_writes", "legacy_slot"],
      evidence: { source: "chat-record", reference: "chat:anything" } }
  }));
  assert.ok(r.errors.some((e) => e.includes("evidence")), r.errors.join("\n"));
});

test("自己監査B2: 同一evidenceの複数ゲート使い回しはworkspace検証error", () => {
  const ledger = makeLedger({ canonical_status: "approved" });
  const ep = peerApprove(makeEpisode(), ledger);
  ledger.approval = {
    approver_type: "human", approver: "garena", decision: "approved",
    approved_at: "2026-12-24T09:00:00+09:00", episode_hash: ep.content_hash,
    ledger_hash: computeLedgerHash(ledger), evidence: { ...PEER_EVIDENCE } };
  const card = makeCard({ status: "approved" });
  const state = makeState({ author_rotation: { authors: ["ChatGPT", "Muse"], next_author_ai: "ChatGPT" } });
  const r = validateWorkspace({ cards: [card], episodes: [ep], ledgers: [ledger], state, auditLog: makeAudit(), ...CTX });
  assert.ok(r.errors.some((e) => e.includes("evidence使い回し")), r.errors.join("\n"));
  // Distinct evidence per gate passes.
  ledger.approval.evidence = { ...HUMAN_EVIDENCE };
  let audit = makeAudit();
  audit = appendAuditEntry(audit, { recorded_at: "2026-12-24T10:00:00+09:00", actor: "ChatGPT", action: "review_recorded", target_id: "SS-EP-0001", detail: "reviewer=ChatGPT decision=approve" });
  audit = appendAuditEntry(audit, { recorded_at: "2026-12-24T11:00:00+09:00", actor: "NarrativeGM", action: "ledger_candidate", target_id: "SS-LEDGER-0001", detail: "SS-EP-0001" });
  audit = appendAuditEntry(audit, { recorded_at: "2026-12-24T12:00:00+09:00", actor: "human:garena", action: "ledger_approved", target_id: "SS-LEDGER-0001",
    detail: "approver=garena episode_hash=" + ep.content_hash + " evidence=github-pr-review:8:222222222" });
  const ok = validateWorkspace({ cards: [card], episodes: [ep], ledgers: [ledger], state, auditLog: audit, ...CTX });
  assert.deepEqual(ok.errors, []);
});

// --- P1-3: canonical_status binding ---
test("自己監査P1-3: draft+canonical approved / episode・ledger不一致 / 記録なしrejectedはerror", () => {
  const draft = makeEpisode({ status: "draft", canonical_status: "approved" });
  assert.ok(validateEpisode(draft, CTX).errors.some((e) => e.includes("canonical_status=approved")));
  const ledger = makeLedger({ canonical_status: "rejected", approval: null });
  const ep = peerApprove(makeEpisode(), makeLedger({ canonical_status: "candidate" }));
  ep.canonical_status = "candidate";
  const r = validateLedger(ledger, ep, CTX);
  assert.ok(r.errors.some((e) => e.includes("canonical_statusが一致しません")), r.errors.join("\n"));
  assert.ok(r.errors.some((e) => e.includes("判断記録")), r.errors.join("\n"));
  // Rejected with a proper human decision record + matching episode passes.
  const rejected = makeLedger({ canonical_status: "rejected" });
  const ep2 = peerApprove(makeEpisode(), rejected);
  rejected.approval = {
    approver_type: "human", approver: "garena", decision: "rejected",
    approved_at: "2026-12-24T09:00:00+09:00", episode_hash: ep2.content_hash,
    ledger_hash: computeLedgerHash(rejected), evidence: { ...HUMAN_EVIDENCE } };
  assert.deepEqual(validateLedger(rejected, ep2, CTX).errors, []);
});

// --- P1-5: state schema / enum / approver normalization ---
test("自己監査P1-5: state schema・enum・型・未知フィールド・承認者名正規化", () => {
  assert.deepEqual(validateState(makeState()).errors, []);
  const cases = [
    [{ canon_writes_enabled: "true" }, "canon_writes_enabled"],
    [{ legacy_slot_status: "paused_but_running" }, "legacy_slot_status"],
    [{ unknown_field: 1 }, "unknown_field"],
    [{ author_rotation: { authors: ["ChatGPT", "Muse"], next_author_ai: "Muse", extra: 1 } }, "extra"]
  ];
  for (const [over, needle] of cases) {
    const r = validateState(makeState(over));
    assert.ok(r.errors.some((e) => e.includes(needle)), needle + ": " + r.errors.join("\n"));
  }
  for (const approver of [" Muse ", "muse", "CHATGPT", " NarrativeGM "]) {
    const r = validateState(makeState({
      mode: "production", canon_writes_enabled: true,
      cutover_approval: { approver_type: "human", approver, approved_at: "2026-12-24T09:00:00+09:00",
        scopes: ["production", "canon_writes"], evidence: { ...HUMAN_EVIDENCE } }
    }));
    assert.ok(r.errors.length > 0, "AI名の空白/大小文字回避は不可: " + JSON.stringify(approver));
  }
});

// --- P1-4: author alternation at workspace level ---
function approvedPair(secondAuthor, auditLog) {
  const ledger1 = makeLedger();
  const ep1 = peerApprove(makeEpisode(), ledger1);
  const card1 = makeCard({ status: "approved" });
  const ledger2 = makeLedger({ ledger_id: "SS-LEDGER-0002", episode_id: "SS-EP-0002",
    facts: [
      { fact_id: "SS-FACT-0002-01", type: "observed_event", text: "夕食後、寮ラウンジで4人が焼き菓子を分けた。", source_beat_ids: ["B01"] },
      { fact_id: "SS-FACT-0002-02", type: "observed_event", text: "澪とすみれはフィナンシェを半分こした。", source_beat_ids: ["B06", "B07"] }
    ] });
  const ep2 = makeEpisode({ episode_id: "SS-EP-0002", idempotency_key: "ep-0002",
    story_card_id: "SS-CARD-0002", author_ai: secondAuthor,
    review: { status: "not_reviewed", declared_review_kind: null, reviewer_ai: null, decision: null, notes: "", reviewed_at: null, reviewed_version: null, reviewed_episode_hash: null, reviewed_ledger_hash: null, evidence: null } });
  ep2.content_hash = computeEpisodeHash(ep2);
  peerApprove(ep2, ledger2);
  ep2.review.evidence = { source: "github-pr-review", reference: "https://github.com/garena123-git/seven-sisters/pull/8#pullrequestreview-444444444", recorded_at: "2026-12-23T22:00:00+09:00" };
  const card2 = makeCard({ card_id: "SS-CARD-0002", idempotency_key: "card-0002", status: "approved", assigned_author_ai: secondAuthor });
  const next = secondAuthor === "Muse" ? "ChatGPT" : "Muse";
  const state = makeState({ author_rotation: { authors: ["ChatGPT", "Muse"], next_author_ai: next } });
  return validateWorkspace({ cards: [card1, card2], episodes: [ep1, ep2], ledgers: [ledger1, ledger2],
    state, auditLog: auditLog || makeAudit(), ...CTX });
}
test("自己監査P1-4: 承認済みEpisodeの作者交代をworkspaceで検証（例外記録で許可）", () => {
  assert.deepEqual(approvedPair("ChatGPT").errors, [], "交代していれば通る");
  const same = approvedPair("Muse");
  assert.ok(same.errors.some((e) => e.includes("作者交代違反")), same.errors.join("\n"));
  let audit = makeAudit();
  audit = appendAuditEntry(audit, { recorded_at: "2026-12-24T09:00:00+09:00", actor: "NarrativeGM",
    action: "card_assigned", target_id: "SS-CARD-0002",
    detail: "author=Muse / rotation_exception=yes next_author_ai=ChatGPT assigned_author_ai=Muse reason=相手AI実行不可" });
  assert.deepEqual(approvedPair("Muse", audit).errors, [], "例外記録があれば通る");
});
test("自己監査P1-4: 1カード複数Episode / 承認済みカード単独はerror", () => {
  const ledger = makeLedger();
  const ep = peerApprove(makeEpisode(), ledger);
  const epDup = makeEpisode({ episode_id: "SS-EP-0002", idempotency_key: "ep-0002" });
  const ledgerDup = makeLedger({ ledger_id: "SS-LEDGER-0002", episode_id: "SS-EP-0002",
    facts: [
      { fact_id: "SS-FACT-0002-01", type: "observed_event", text: "夕食後、寮ラウンジで4人が焼き菓子を分けた。", source_beat_ids: ["B01"] },
      { fact_id: "SS-FACT-0002-02", type: "observed_event", text: "澪とすみれはフィナンシェを半分こした。", source_beat_ids: ["B06", "B07"] }
    ] });
  const state = makeState({ author_rotation: { authors: ["ChatGPT", "Muse"], next_author_ai: "ChatGPT" } });
  const r = validateWorkspace({ cards: [makeCard({ status: "approved" })], episodes: [ep, epDup],
    ledgers: [ledger, ledgerDup], state, auditLog: makeAudit(), ...CTX });
  assert.ok(r.errors.some((e) => e.includes("1カード1Episode")), r.errors.join("\n"));
  const alone = validateWorkspace({ cards: [makeCard({ status: "approved" })], episodes: [], ledgers: [],
    state: makeState(), auditLog: makeAudit(), ...CTX });
  assert.ok(alone.errors.some((e) => e.includes("対応Episodeがありません")), alone.errors.join("\n"));
});

// --- P1-6: reference status / self-reference ---
test("自己監査P1-6: knowledge_factの自己引用・非参加者・未承認参照はerror", () => {
  const withKnowledge = (sourceRef) => {
    const ep = makeEpisode();
    ep.fact_extraction = [...ep.fact_extraction, "すみれは澪の好みを知っている。"];
    ep.content_hash = computeEpisodeHash(ep);
    const ledger = makeLedger({ facts: [...makeLedger().facts,
      { fact_id: "SS-FACT-0001-03", type: "knowledge_fact", text: "すみれは澪の好みを知っている。", source_beat_ids: ["B05"], source_ref: sourceRef }] });
    return { ep, ledger };
  };
  for (const ref of ["fact:SS-FACT-0001-03", "episode:SS-EP-0001", "character:student_A"]) {
    const { ep, ledger } = withKnowledge(ref);
    const r = validateLedger(ledger, ep, CTX);
    assert.ok(r.errors.some((e) => e.includes("knowledge_fact")), ref + ": " + r.errors.join("\n"));
  }
  const ok = withKnowledge("character:student_B");
  assert.deepEqual(validateLedger(ok.ledger, ok.ep, CTX).errors, []);
});
test("自己監査P1-6: continuity_refsは自己参照・draft/rejected参照を解決扱いにしない", () => {
  const ledger = makeLedger();
  const ep = peerApprove(makeEpisode({ continuity_refs: [{ type: "episode", id: "SS-EP-0001" }] }), ledger);
  const card = makeCard({ status: "approved" });
  const state = makeState({ author_rotation: { authors: ["ChatGPT", "Muse"], next_author_ai: "ChatGPT" } });
  let r = validateWorkspace({ cards: [card], episodes: [ep], ledgers: [ledger], state, auditLog: makeAudit(), ...CTX });
  assert.ok(r.errors.some((e) => e.includes("自分自身")), r.errors.join("\n"));
  // Referencing a draft episode / experimental fact from a card.
  const draftEp = makeEpisode({ episode_id: "SS-EP-0002", idempotency_key: "ep-0002", story_card_id: "SS-CARD-0002", status: "draft" });
  const draftLedger = makeLedger({ ledger_id: "SS-LEDGER-0002", episode_id: "SS-EP-0002",
    facts: [{ fact_id: "SS-FACT-0002-01", type: "observed_event", text: "夕食後、寮ラウンジで4人が焼き菓子を分けた。", source_beat_ids: ["B01"] },
            { fact_id: "SS-FACT-0002-02", type: "observed_event", text: "澪とすみれはフィナンシェを半分こした。", source_beat_ids: ["B06", "B07"] }] });
  const card2 = makeCard({ card_id: "SS-CARD-0002", idempotency_key: "card-0002", status: "draft" });
  const cardRef = makeCard({ status: "ready", assigned_author_ai: null,
    continuity_refs: [{ type: "episode", id: "SS-EP-0002" }, { type: "fact", id: "SS-FACT-0002-01" }] });
  r = validateWorkspace({ cards: [cardRef, card2], episodes: [draftEp], ledgers: [draftLedger],
    state: makeState(), auditLog: makeAudit(), ...CTX });
  assert.ok(r.errors.some((e) => e.includes("approved状態")), r.errors.join("\n"));
  assert.ok(r.errors.some((e) => e.includes("candidate/approved台帳")), r.errors.join("\n"));
});

// --- P1-7: fact tricks ---
test("自己監査P1-7: narration actor水増し・合意部分一致・fact_id番号・beat重複を拒否", () => {
  // narration beat carrying speaker/character fields
  const ep = makeEpisode();
  ep.scenes[0].beats[0].speaker_id = "student_D";
  ep.scenes[0].beats[0].character_id = "student_F";
  ep.content_hash = computeEpisodeHash(ep);
  assert.ok(validateEpisode(ep, CTX).errors.some((e) => e.includes("narration beat")));
  // relationship_event sourced only from that narration beat: 0 actors
  const ep2 = makeEpisode();
  ep2.fact_extraction = ["すみれと莉子の距離が縮まった。"];
  ep2.content_hash = computeEpisodeHash(ep2);
  const relLedger = makeLedger({ facts: [{ fact_id: "SS-FACT-0001-01", type: "relationship_event",
    text: "すみれと莉子の距離が縮まった。", source_beat_ids: ["B01"] }] });
  assert.ok(validateLedger(relLedger, ep2, CTX).errors.some((e) => e.includes("relationship_event")));
  // うんざり must not count as agreement
  const ep3 = makeEpisode();
  ep3.scenes[0].beats[2].text = "うんざりするほど待ったよ。";
  ep3.fact_extraction = ["二人は明日も会う約束をした。"];
  ep3.content_hash = computeEpisodeHash(ep3);
  const commitLedger = makeLedger({ facts: [{ fact_id: "SS-FACT-0001-01", type: "commitment_candidate",
    text: "二人は明日も会う約束をした。", source_beat_ids: ["B02", "B03"], agreement_beat_ids: ["B02", "B03"] }] });
  assert.ok(validateLedger(commitLedger, ep3, CTX).errors.some((e) => e.includes("合意")), "うんざりは合意ではない");
  // fact_id episode number mismatch + duplicate source beats
  const badId = makeLedger({ facts: [{ fact_id: "SS-FACT-9999-01", type: "observed_event",
    text: "夕食後、寮ラウンジで4人が焼き菓子を分けた。", source_beat_ids: ["B01", "B01"] },
    { fact_id: "SS-FACT-0001-02", type: "observed_event", text: "澪とすみれはフィナンシェを半分こした。", source_beat_ids: ["B06", "B07"] }] });
  const r = validateLedger(badId, makeEpisode(), CTX);
  assert.ok(r.errors.some((e) => e.includes("Episode番号")), r.errors.join("\n"));
  assert.ok(r.errors.some((e) => e.includes("source_beat_idsに重複")), r.errors.join("\n"));
});

// --- P1-8: loadWorkspace fail-closed ---
test("自己監査P1-8: ディレクトリ欠落・.JSON改名・未知ファイルは検証error", () => {
  const root = makeWorkspace();
  const ctx = { characterIds: CHARACTER_IDS, characterNames: {}, knownRefs: { interaction_event: new Set() } };
  assert.deepEqual(validateWorkspace({ ...loadWorkspace(root), ...ctx }).errors, []);
  fs.rmSync(path.join(root, "ss-first", "ledger"), { recursive: true });
  let r = validateWorkspace({ ...loadWorkspace(root), ...ctx });
  assert.ok(r.errors.some((e) => e.includes("ledger/ディレクトリが欠落")), r.errors.join("\n"));
  fs.mkdirSync(path.join(root, "ss-first", "ledger"));
  fs.writeFileSync(path.join(root, "ss-first", "episodes", "SS-EP-0001.JSON"), "{}");
  r = validateWorkspace({ ...loadWorkspace(root), ...ctx });
  assert.ok(r.errors.some((e) => e.includes("SS-EP-0001.JSON")), r.errors.join("\n"));
  fs.rmSync(path.join(root, "ss-first", "episodes", "SS-EP-0001.JSON"));
  fs.writeFileSync(path.join(root, "ss-first", "cards", "notes.txt"), "x");
  r = validateWorkspace({ ...loadWorkspace(root), ...ctx });
  assert.ok(r.errors.some((e) => e.includes("notes.txt")), r.errors.join("\n"));
  // ops path also refuses instead of silently skipping
  assert.throws(() => ops.reserve(root, "k1", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" }), /未知のファイル/);
  fs.rmSync(root, { recursive: true, force: true });
});
