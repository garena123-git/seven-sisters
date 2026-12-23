"use strict";
/* Regression tests for the fourth self-audit P1s on PR #8. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { appendAuditEntry } = require("../scripts/ss-first");
const ops = require("../scripts/ss-first-ops");
const { verifyEvidence } = require("../scripts/ss-first-evidence-verify");

function makeState() {
  return {
    schema_version: "1.0", mode: "design_implementation_not_cutover", canon_writes_enabled: false,
    legacy_slot_status: "paused_do_not_resume_without_user_approval", cutover_approval: null,
    author_rotation: { authors: ["ChatGPT", "Muse"], next_author_ai: "Muse" },
    canon_approval_policy: { requires_human_approver: true, auto_approval: false },
    idempotency_reservations: [], updated_at: "2026-12-24T00:00:00+09:00"
  };
}
function makeAudit() {
  return appendAuditEntry({ schema_version: "1.0", entries: [] },
    { recorded_at: "2026-12-24T00:00:00+09:00", actor: "Muse", action: "started" });
}
function makeWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ss-first-reaudit4-"));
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
function writeJournal(root, entries, phase = "committing") {
  const journalFile = path.join(root, "ss-first", ".ops-journal");
  // Entries carry the backup hash binding ops writes (null when the
  // target did not exist), unless a test overrides it explicitly.
  entries = entries.map((e) => ({ backup_sha256: e.existed ? "0".repeat(64) : null, ...e }));
  fs.writeFileSync(journalFile, JSON.stringify({ phase, entries }, null, 2));
  return journalFile;
}

// --- P1-1: journal entry allowlist ---
test("新規P1-1: 細工journalでツリー内任意ファイルやlock/gate/auditを対象にできない", () => {
  const root = makeWorkspace();
  const base = path.join(root, "ss-first");
  const script = path.join(root, "scripts-victim.js");
  fs.writeFileSync(script, "ORIGINAL");
  const lock = ops.lockFileFor(root);
  fs.writeFileSync(lock, JSON.stringify({ token: "t", pid: 999999 }));
  for (const victim of [script, lock, ops.recoveryLockFileFor(root), ops.recoveryClaimFileFor(root),
      path.join(base, ".ops-journal"), path.join(base, "README.md"), path.join(base, "cards", ".hidden.json"),
      path.join(base, "cards", "sub", "x.json"), path.join(root, "records", "diary_index.json")]) {
    const journalFile = writeJournal(root,
      [{ file: victim, tmp: victim + ".tmp-1", backup: victim + ".bak-1", existed: false }]);
    assert.throws(() => ops.recoverJournal(journalFile), /許可リスト|fail-closed/, victim);
    fs.unlinkSync(journalFile);
  }
  assert.equal(fs.readFileSync(script, "utf8"), "ORIGINAL");
  assert.ok(fs.existsSync(lock), "lock not deleted by crafted journal");
  // Direct atomicWriteFiles to a non-allowlisted target is refused too.
  assert.throws(() => ops.atomicWriteFiles([{ file: script, data: { x: 1 } }],
    { journalFile: path.join(base, ".ops-journal") }), /許可リスト/);
  assert.equal(fs.readFileSync(script, "utf8"), "ORIGINAL");
  // state/audit deletion via existed:false is refused.
  for (const victim of [path.join(base, "state.json"), path.join(base, "audit_log.json")]) {
    const jf = writeJournal(root,
      [{ file: victim, tmp: victim + ".tmp-1", backup: victim + ".bak-1", existed: false }]);
    assert.throws(() => ops.recoverJournal(jf), /existed=true/, victim);
    fs.unlinkSync(jf);
    assert.ok(fs.existsSync(victim), victim + " not deleted");
  }
  // Duplicate entry paths are refused.
  const card = path.join(base, "cards", "SS-CARD-0001.json");
  const journalFile = writeJournal(root, [
    { file: card, tmp: card + ".tmp-1", backup: card + ".bak-1", existed: false },
    { file: card, tmp: card + ".tmp-2", backup: card + ".bak-2", existed: false }]);
  assert.throws(() => ops.recoverJournal(journalFile), /重複/);
  fs.rmSync(root, { recursive: true, force: true });
});

// --- P1-2: tmp/backup normalization bypass ---
test("新規P1-2: tmp/backupの../正規化すり抜けを拒否", () => {
  const root = makeWorkspace();
  const base = path.join(root, "ss-first");
  const state = path.join(base, "state.json");
  const audit = path.join(base, "audit_log.json");
  const auditBefore = fs.readFileSync(audit, "utf8");
  for (const evil of [
    { file: state, tmp: state + ".tmp-/../audit_log.json", backup: state + ".bak-1", existed: true },
    { file: state, tmp: state + ".tmp-1", backup: state + ".bak-/../audit_log.json", existed: true },
    { file: state, tmp: state + ".tmp-..%2faudit_log.json", backup: state + ".bak-1", existed: true },
    { file: state, tmp: path.join(base, "cards", "x.json.tmp-1"), backup: state + ".bak-1", existed: true }
  ]) {
    const journalFile = writeJournal(root, [evil]);
    assert.throws(() => ops.recoverJournal(journalFile), /正規化|対応していません|fail-closed/, JSON.stringify(evil));
    fs.unlinkSync(journalFile);
  }
  assert.equal(fs.readFileSync(audit, "utf8"), auditBefore, "audit_log not deleted/reused");
  fs.rmSync(root, { recursive: true, force: true });
});

// --- P1-3: journal tmp predictable name / pre-planted symlink ---
test("新規P1-3: journal tmp事前配置symlinkでツリー外を上書きできない", (t) => {
  const root = makeWorkspace();
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "ss-first-outside4-"));
  const victim = path.join(outside, "victim.txt");
  fs.writeFileSync(victim, "EXTERNAL");
  const base = path.join(root, "ss-first");
  const journalFile = path.join(base, ".ops-journal");
  try {
    // Pre-plant symlinks at every predictable journal-tmp name.
    fs.symlinkSync(victim, journalFile + ".tmp-" + process.pid);
    const card = path.join(base, "cards", "SS-CARD-0001.json");
    fs.writeFileSync(card, JSON.stringify({ v: 1 }));
    ops.atomicWriteFiles([{ file: card, data: { v: 2 } }], { journalFile });
    assert.equal(fs.readFileSync(victim, "utf8"), "EXTERNAL", "outside file untouched");
    assert.deepEqual(JSON.parse(fs.readFileSync(card, "utf8")), { v: 2 });
  } catch (e) {
    if (e.code === "EPERM" || e.code === "EACCES") { t.skip("symlink不可: " + e.code); return; }
    throw e;
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

// --- P1-4: corrupt gate + force + no lock must leave an audit record ---
test("新規P1-4: 破損ゲート+force+lock不在でも監査記録付きで完了する", () => {
  const root = makeWorkspace();
  const base = path.join(root, "ss-first");
  fs.writeFileSync(ops.recoveryLockFileFor(root), "{corrupt gate owner");
  // Without force: refused, gate remains, normal ops still refused.
  assert.throws(() => ops.recoverLock(root, RECOVER), /ゲートの所有者記録が読み取れません/);
  assert.ok(fs.existsSync(ops.recoveryLockFileFor(root)));
  // With force: completes ONLY with a lock_recovered audit record.
  const r = ops.recoverLock(root, { ...RECOVER, forcePidAlive: true });
  assert.equal(r.recovered, true);
  assert.equal(fs.existsSync(ops.recoveryLockFileFor(root)), false, "gate released after record");
  const audit = JSON.parse(fs.readFileSync(path.join(base, "audit_log.json"), "utf8"));
  const recs = audit.entries.filter((e) => e.action === "lock_recovered");
  assert.equal(recs.length, 1, "exactly one audit record");
  assert.ok(recs[0].detail.includes("gate_owner_unreadable=yes"), recs[0].detail);
  assert.ok(recs[0].detail.includes("previous_owner_unknown=yes"), recs[0].detail);
  // Normal operation is usable afterwards.
  ops.reserve(root, "after-gate-recovery", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" });
  fs.rmSync(root, { recursive: true, force: true });
});

// --- P1-5: evidence external verification binding ---
test("新規P1-5: evidence外部検証は親PR・本文束縛・時刻を照合する", async () => {
  const review = { source: "github-pr-review", reference: "https://github.com/garena123-git/seven-sisters/pull/8#pullrequestreview-123" };
  const bind = { bindingToken: "ledger-hash-xyz", notBefore: "2026-12-24T00:00:00Z" };
  const record = (over = {}) => ({ id: 123, user: { login: "garena123-git" }, state: "APPROVED",
    submitted_at: "2026-12-24T09:00:00Z",
    pull_request_url: "https://api.github.com/repos/garena123-git/seven-sisters/pulls/8",
    body: "ok\nSS-FIRST-EVIDENCE-BINDING: ledger-hash-xyz", ...over });
  assert.equal((await verifyEvidence(review, "human", async () => record(), bind)).ok, true);
  // Parent PR mismatch (review belongs to another PR).
  assert.equal((await verifyEvidence(review, "human",
    async () => record({ pull_request_url: "https://api.github.com/repos/garena123-git/seven-sisters/pulls/7" }), bind)).ok, false);
  // Body without binding token ("typo fix ok" style).
  assert.equal((await verifyEvidence(review, "human",
    async () => record({ body: "typo fix ok" }), bind)).ok, false);
  // Binding token for a different target.
  assert.equal((await verifyEvidence(review, "human",
    async () => record({ body: "SS-FIRST-EVIDENCE-BINDING: other-hash" }), bind)).ok, false);
  // Review predating the target.
  assert.equal((await verifyEvidence(review, "human",
    async () => record({ submitted_at: "2020-01-01T00:00:00Z" }), bind)).ok, false);
  // Record id mismatch.
  assert.equal((await verifyEvidence(review, "human",
    async () => record({ id: 999 }), bind)).ok, false);
  // No binding token / no not-before: unverifiable, refused.
  assert.equal((await verifyEvidence(review, "human", async () => record(), {})).ok, false);
  assert.equal((await verifyEvidence(review, "human", async () => record(),
    { bindingToken: "ledger-hash-xyz" })).ok, false);
  // Comment evidence: issue_url parent binding.
  const comment = { source: "github-pr-comment", reference: "https://github.com/garena123-git/seven-sisters/pull/8#issuecomment-456" };
  const commentRecord = (over = {}) => ({ id: 456, user: { login: "garena123-git" },
    created_at: "2026-12-24T09:00:00Z",
    issue_url: "https://api.github.com/repos/garena123-git/seven-sisters/issues/8",
    body: "SS-FIRST-EVIDENCE-BINDING: ledger-hash-xyz", ...over });
  assert.equal((await verifyEvidence(comment, "human", async () => commentRecord(), bind)).ok, true);
  assert.equal((await verifyEvidence(comment, "human",
    async () => commentRecord({ issue_url: "https://api.github.com/repos/garena123-git/seven-sisters/issues/9" }), bind)).ok, false);
});
