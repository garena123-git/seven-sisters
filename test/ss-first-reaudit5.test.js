"use strict";
/* Regression tests for the remaining P2s on PR #8 (fifth self-audit round). */
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { appendAuditEntry } = require("../scripts/ss-first");
const ops = require("../scripts/ss-first-ops");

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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ss-first-reaudit5-"));
  const repo = path.join(__dirname, "..");
  fs.cpSync(path.join(repo, "characters"), path.join(root, "characters"), { recursive: true });
  fs.cpSync(path.join(repo, "schemas"), path.join(root, "schemas"), { recursive: true });
  for (const d of ["cards", "episodes", "ledger", "evaluations"]) fs.mkdirSync(path.join(root, "ss-first", d), { recursive: true });
  fs.writeFileSync(path.join(root, "ss-first", "state.json"), JSON.stringify(makeState(), null, 2));
  fs.writeFileSync(path.join(root, "ss-first", "audit_log.json"), JSON.stringify(makeAudit(), null, 2));
  return root;
}
const OPTS = { actor: "NarrativeGM", at: "2026-12-24T09:00:00+09:00" };
const RECOVER = { ...OPTS, reason: "所有プロセス停止を確認", confirmProcessStopped: true };
const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
function writeJournal(root, entries, phase = "committing") {
  const journalFile = path.join(root, "ss-first", ".ops-journal");
  fs.writeFileSync(journalFile, JSON.stringify({ phase, entries }, null, 2));
  return journalFile;
}
function mkfifo(p) {
  try { execFileSync("mkfifo", [p]); return true; } catch (_) { return false; }
}

// --- P2-1: hardlink backup / hash binding ---
test("残P2-1: hardlink backup（hash一致でも）でツリー外内容を取り込めない", (t) => {
  const root = makeWorkspace();
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "ss-first-outside5-"));
  try {
    const base = path.join(root, "ss-first");
    const target = path.join(base, "cards", "SS-CARD-0001.json");
    fs.writeFileSync(target, JSON.stringify({ v: "original" }));
    const secret = path.join(outside, "secret.json");
    fs.writeFileSync(secret, JSON.stringify({ v: "EXTERNAL" }));
    const backup = target + ".bak-123";
    try { fs.linkSync(secret, backup); } catch (e) { t.skip("hardlink不可: " + e.code); return; }
    // Crafted journal even carries the correct hash of the external
    // content: the nlink check must still refuse the import.
    const journalFile = writeJournal(root, [{ file: target, tmp: target + ".tmp-123", backup,
      existed: true, backup_sha256: sha256(fs.readFileSync(secret)) }]);
    assert.throws(() => ops.recoverJournal(journalFile), /hardlink|fail-closed/);
    assert.deepEqual(JSON.parse(fs.readFileSync(target, "utf8")), { v: "original" });
    fs.unlinkSync(journalFile); fs.unlinkSync(backup);
    // Hardlinked write target is refused by atomicWriteFiles too.
    const linkedTarget = path.join(base, "cards", "SS-CARD-0002.json");
    fs.linkSync(secret, linkedTarget);
    assert.throws(() => ops.atomicWriteFiles([{ file: linkedTarget, data: { v: 2 } }],
      { journalFile: path.join(base, ".ops-journal") }), /hardlink/);
    assert.deepEqual(JSON.parse(fs.readFileSync(secret, "utf8")), { v: "EXTERNAL" });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test("残P2-1: backup差し替え（hash/inode不一致）とhash束縛なしjournalを拒否", () => {
  const root = makeWorkspace();
  const base = path.join(root, "ss-first");
  const target = path.join(base, "cards", "SS-CARD-0001.json");
  const original = JSON.stringify({ v: 1 });
  fs.writeFileSync(target, original);
  const backup = target + ".bak-123";
  // Substituted backup content: hash mismatch.
  fs.writeFileSync(backup, JSON.stringify({ v: "SUBSTITUTED" }));
  let journalFile = writeJournal(root, [{ file: target, tmp: target + ".tmp-123", backup,
    existed: true, backup_sha256: sha256(original) }]);
  assert.throws(() => ops.recoverJournal(journalFile), /backup_sha256/);
  assert.equal(fs.readFileSync(target, "utf8"), original);
  fs.unlinkSync(journalFile);
  // No hash binding at all: not a journal ops could have written.
  journalFile = writeJournal(root, [{ file: target, tmp: target + ".tmp-123", backup, existed: true }]);
  assert.throws(() => ops.recoverJournal(journalFile), /backup_sha256/);
  fs.unlinkSync(journalFile);
  // Correct hash but wrong recorded inode: substitution detected.
  fs.writeFileSync(backup, original);
  journalFile = writeJournal(root, [{ file: target, tmp: target + ".tmp-123", backup,
    existed: true, backup_sha256: sha256(original), backup_dev: "1", backup_ino: "1" }]);
  assert.throws(() => ops.recoverJournal(journalFile), /inode/);
  assert.equal(fs.readFileSync(target, "utf8"), original);
  fs.unlinkSync(journalFile); fs.unlinkSync(backup);
  // A genuine crash journal carries the binding and recovers all-old.
  assert.throws(() => ops.atomicWriteFiles([{ file: target, data: { v: 2 } }],
    { journalFile: path.join(base, ".ops-journal"), simulateCrashAfterRenames: 1 }), /simulated crash/);
  const journal = JSON.parse(fs.readFileSync(path.join(base, ".ops-journal"), "utf8"));
  assert.equal(journal.entries[0].backup_sha256, sha256(original));
  assert.ok(journal.entries[0].backup_ino, "backup inode recorded");
  ops.recoverJournal(path.join(base, ".ops-journal"));
  assert.equal(fs.readFileSync(target, "utf8"), original);
  fs.rmSync(root, { recursive: true, force: true });
});

// --- P2-2: evaluations/ is not an ops write target ---
test("残P2-2: evaluations/*.jsonをjournal/atomicWrite対象にできない（削除細工防止）", () => {
  const root = makeWorkspace();
  const base = path.join(root, "ss-first");
  const evaluation = path.join(base, "evaluations", "eval-2026-12.json");
  fs.writeFileSync(evaluation, JSON.stringify({ score: 1 }));
  const journalFile = writeJournal(root, [{ file: evaluation, tmp: evaluation + ".tmp-1",
    backup: evaluation + ".bak-1", existed: false, backup_sha256: null }]);
  assert.throws(() => ops.recoverJournal(journalFile), /許可リスト/);
  assert.ok(fs.existsSync(evaluation), "evaluation record not deleted");
  fs.unlinkSync(journalFile);
  assert.throws(() => ops.atomicWriteFiles([{ file: evaluation, data: { score: 2 } }],
    { journalFile: path.join(base, ".ops-journal") }), /許可リスト/);
  assert.deepEqual(JSON.parse(fs.readFileSync(evaluation, "utf8")), { score: 1 });
  fs.rmSync(root, { recursive: true, force: true });
});

// --- P2-4: FIFO / special files must not hang recovery or writes ---
test("残P2-4: FIFOのjournal/backup/tmp/targetを拒否してハングしない", (t) => {
  const root = makeWorkspace();
  const base = path.join(root, "ss-first");
  const target = path.join(base, "cards", "SS-CARD-0001.json");
  const original = JSON.stringify({ v: 1 });
  fs.writeFileSync(target, original);
  if (!mkfifo(path.join(base, ".ops-journal"))) { t.skip("mkfifo不可"); fs.rmSync(root, { recursive: true, force: true }); return; }
  assert.throws(() => ops.recoverJournal(path.join(base, ".ops-journal")), /通常ファイル|fail-closed/);
  fs.unlinkSync(path.join(base, ".ops-journal"));
  for (const kind of ["backup", "tmp"]) {
    const backup = target + ".bak-123";
    const tmp = target + ".tmp-123";
    if (kind === "backup") { mkfifo(backup); } else { fs.writeFileSync(backup, original); mkfifo(tmp); }
    const journalFile = writeJournal(root, [{ file: target, tmp, backup,
      existed: true, backup_sha256: sha256(original) }]);
    assert.throws(() => ops.recoverJournal(journalFile), /通常ファイル|fail-closed/, kind);
    assert.equal(fs.readFileSync(target, "utf8"), original);
    fs.unlinkSync(journalFile);
    for (const f of [backup, tmp]) { try { fs.unlinkSync(f); } catch (_) {} }
  }
  // FIFO as the target itself.
  const fifoTarget = path.join(base, "cards", "SS-CARD-0009.json");
  mkfifo(fifoTarget);
  const journalFile = writeJournal(root, [{ file: fifoTarget, tmp: fifoTarget + ".tmp-1",
    backup: fifoTarget + ".bak-1", existed: false, backup_sha256: null }]);
  assert.throws(() => ops.recoverJournal(journalFile), /通常ファイル|fail-closed/);
  fs.unlinkSync(journalFile);
  assert.throws(() => ops.atomicWriteFiles([{ file: fifoTarget, data: { v: 2 } }],
    { journalFile: path.join(base, ".ops-journal") }), /通常ファイル/);
  fs.rmSync(root, { recursive: true, force: true });
});
