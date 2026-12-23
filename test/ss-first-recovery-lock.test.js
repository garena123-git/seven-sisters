"use strict";
/* Regression tests for the fourth independent audit (re-re-reaudit) on PR #8:
 * P1 recover-lock vs normal-operation exclusion, P2 notation / pid probe. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { appendAuditEntry, validateState } = require("../scripts/ss-first");
const ops = require("../scripts/ss-first-ops");

function makeWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ss-first-recovery-lock-"));
  const repo = path.join(__dirname, "..");
  fs.cpSync(path.join(repo, "characters"), path.join(root, "characters"), { recursive: true });
  fs.cpSync(path.join(repo, "schemas"), path.join(root, "schemas"), { recursive: true });
  for (const d of ["cards", "episodes", "ledger"]) fs.mkdirSync(path.join(root, "ss-first", d), { recursive: true });
  fs.writeFileSync(path.join(root, "ss-first", "state.json"), JSON.stringify({
    schema_version: "1.0", mode: "design_implementation_not_cutover", canon_writes_enabled: false,
    legacy_slot_status: "paused_do_not_resume_without_user_approval", cutover_approval: null,
    author_rotation: { authors: ["ChatGPT", "Muse"], next_author_ai: "Muse" },
    canon_approval_policy: { requires_human_approver: true, auto_approval: false },
    idempotency_reservations: [], updated_at: "2026-12-23T22:30:00+09:00"
  }, null, 2));
  const audit = appendAuditEntry({ schema_version: "1.0", entries: [] },
    { recorded_at: "2026-12-23T22:30:00+09:00", actor: "Muse", action: "started" });
  fs.writeFileSync(path.join(root, "ss-first", "audit_log.json"), JSON.stringify(audit, null, 2));
  return root;
}
function staleLock(root, owner = { token: "dead-owner", pid: 999999, actor: "Muse", acquired_at: "2026-12-23T22:00:00+09:00" }) {
  fs.writeFileSync(ops.lockFileFor(root), JSON.stringify(owner));
  return owner;
}
function readAudit(root) {
  return JSON.parse(fs.readFileSync(path.join(root, "ss-first", "audit_log.json"), "utf8"));
}
const OPTS = { actor: "NarrativeGM", at: "2026-12-23T22:35:00+09:00" };
const RECOVER = { ...OPTS, reason: "所有プロセス停止を確認", confirmProcessStopped: true };

test("再々々監査P1: quarantine後・監査更新前の競合窓でも通常opsは拒否され、lock_recoveredは失われない", () => {
  const root = makeWorkspace();
  staleLock(root);
  let normalError = null;
  const r = ops.recoverLock(root, {
    ...RECOVER,
    // Deterministically enter the exact race window from the audit: the
    // stale lock is already quarantined (.ops.lock absent) but the audit
    // update has not happened yet. A normal operation starting here must
    // be refused by the recovery gate, not race the audit log.
    onLockQuarantined: () => {
      assert.equal(fs.existsSync(ops.lockFileFor(root)), false);
      assert.equal(fs.existsSync(ops.recoveryLockFileFor(root)), true);
      try {
        ops.reserve(root, "during-recovery", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" });
      } catch (e) { normalError = e; }
    }
  });
  assert.equal(r.recovered, true);
  assert.ok(normalError && /復旧/.test(normalError.message), String(normalError));
  // The refused operation left no lock behind and did not touch the audit.
  assert.equal(fs.existsSync(ops.lockFileFor(root)), false);
  assert.equal(fs.existsSync(ops.recoveryLockFileFor(root)), false);
  const audit = readAudit(root);
  assert.equal(audit.entries.filter((e) => e.action === "lock_recovered").length, 1);
  assert.equal(audit.entries.some((e) => e.action === "idempotency_reserved"), false);
  // After recovery completes, normal operations work again.
  ops.reserve(root, "after-recovery", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" });
  assert.ok(readAudit(root).entries.some((e) => e.action === "lock_recovered"));
  fs.rmSync(root, { recursive: true, force: true });
});

test("再々々監査P1: 復旧ゲート取得直後（quarantine前）でも通常opsは拒否される", () => {
  const root = makeWorkspace();
  staleLock(root);
  let normalError = null;
  ops.recoverLock(root, {
    ...RECOVER,
    onRecoveryGateAcquired: () => {
      try { ops.acquireLock(root, OPTS); } catch (e) { normalError = e; }
    }
  });
  assert.ok(normalError && /復旧/.test(normalError.message), String(normalError));
  fs.rmSync(root, { recursive: true, force: true });
});

test("再々々監査P1: 子プロセスで復旧と通常opsを同時実行しても監査記録が失われない", async () => {
  const root = makeWorkspace();
  staleLock(root);
  const cli = path.join(__dirname, "..", "scripts", "ss-first-ops.js");
  const run = (args) => new Promise((resolve) => {
    const child = spawn(process.execPath, [cli, ...args], { encoding: "utf8" });
    let stderr = "";
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("close", (code) => resolve({ code, stderr }));
  });
  const [recovery, normal] = await Promise.all([
    run(["recover-lock", "--root", root, "--actor", "NarrativeGM",
      "--reason", "停止確認済み", "--confirm-process-stopped", "yes"]),
    run(["reserve", "--root", root, "--actor", "NarrativeGM",
      "--key", "race-key", "--action", "issue-card", "--target", "SS-CARD-0001"])
  ]);
  assert.equal(recovery.code, 0, recovery.stderr);
  // The normal operation either ran entirely before recovery started
  // (refused by the stale lock) or during/after it; in every interleaving
  // the lock_recovered audit entry must survive exactly once.
  const audit = readAudit(root);
  assert.equal(audit.entries.filter((e) => e.action === "lock_recovered").length, 1);
  if (normal.code === 0) {
    assert.ok(audit.entries.some((e) => e.action === "idempotency_reserved"));
  }
  assert.equal(fs.existsSync(ops.recoveryLockFileFor(root)), false);
  fs.rmSync(root, { recursive: true, force: true });
});

test("再々々監査P1: 復旧自体のクラッシュ後はゲートが残り、再実行で監査記録まで完了する", () => {
  const root = makeWorkspace();
  const owner = staleLock(root);
  const crash = new Error("simulated crash during recovery");
  crash.simulatedCrash = true;
  assert.throws(() => ops.recoverLock(root, {
    ...RECOVER,
    onLockQuarantined: () => { throw crash; }
  }), /simulated crash/);
  // Gate remains: normal operations stay refused (fail-closed).
  assert.equal(fs.existsSync(ops.recoveryLockFileFor(root)), true);
  assert.throws(() => ops.reserve(root, "k", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" }), /復旧/);
  assert.equal(readAudit(root).entries.some((e) => e.action === "lock_recovered"), false);
  // Re-running recover-lock resumes and completes the audit record. The
  // crashed gate owner pid is this test process (alive), so the operator
  // force flag stands in for "the recovery process really stopped".
  const r = ops.recoverLock(root, { ...RECOVER, reason: "中断した復旧を再開", forcePidAlive: true });
  assert.equal(r.recovered, true);
  assert.equal(r.resumed_interrupted_recovery, true);
  assert.equal(r.previous_owner.token, owner.token);
  assert.equal(fs.existsSync(ops.recoveryLockFileFor(root)), false);
  const entry = readAudit(root).entries.find((e) => e.action === "lock_recovered");
  assert.ok(entry && entry.detail.includes("resumed_interrupted_recovery=yes"));
  assert.ok(entry.detail.includes(owner.token));
  ops.reserve(root, "after-resume", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" });
  fs.rmSync(root, { recursive: true, force: true });
});

test("再々々監査P2: owner pidが生存している場合は復旧を拒否し、force明示時のみ記録付きで許可", () => {
  const root = makeWorkspace();
  staleLock(root, { token: "live-owner", pid: process.pid, actor: "Muse", acquired_at: "2026-12-23T22:00:00+09:00" });
  assert.throws(() => ops.recoverLock(root, RECOVER), /生存/);
  // Nothing changed: lock intact, no gate left, no audit entry.
  assert.equal(fs.existsSync(ops.lockFileFor(root)), true);
  assert.equal(fs.existsSync(ops.recoveryLockFileFor(root)), false);
  assert.equal(readAudit(root).entries.some((e) => e.action === "lock_recovered"), false);
  const r = ops.recoverLock(root, { ...RECOVER, forcePidAlive: true });
  assert.equal(r.pid_alive_check, "alive");
  const entry = readAudit(root).entries.find((e) => e.action === "lock_recovered");
  assert.ok(entry.detail.includes("confirm_process_stopped=self-declared"));
  assert.ok(entry.detail.includes("pid_alive_check=alive"));
  assert.ok(entry.detail.includes("force_pid_alive=yes"));
  assert.ok(entry.detail.includes("live-owner"));
  fs.rmSync(root, { recursive: true, force: true });
});

test("再々々監査P2: author_rotationエラーメッセージの表記はChatGPTとMuse", () => {
  const r = validateState({
    schema_version: "1.0", mode: "design_implementation_not_cutover", canon_writes_enabled: false,
    legacy_slot_status: "paused_do_not_resume_without_user_approval", cutover_approval: null,
    author_rotation: { authors: ["Muse"], next_author_ai: "Muse" },
    canon_approval_policy: { requires_human_approver: true, auto_approval: false },
    idempotency_reservations: [], updated_at: "2026-12-23T22:30:00+09:00"
  });
  assert.ok(r.errors.some((e) => e.includes("ChatGPTと" + "Muse")), r.errors.join(";"));
  // 旧表記（識別子と異なる作者AI名）が残っていないこと
  assert.equal(r.errors.some((e) => /ChatGPTと(?!Muse)/.test(e)), false);
});

test("追加監査P1: quarantine直後の通常例外でもゲートが保持され、再実行でlock_recoveredが一度だけ補完される", () => {
  const root = makeWorkspace();
  staleLock(root);
  // Ordinary (non-crash) I/O error injected right after the quarantine:
  // the stale lock is gone but the audit record is not yet written.
  assert.throws(() => ops.recoverLock(root, {
    ...RECOVER,
    onLockQuarantined: () => { throw new Error("injected I/O error after quarantine"); }
  }), /injected I\/O error/);
  // The gate must remain: a normal operation is still refused, so it cannot
  // race or overwrite the pending lock_recovered audit record.
  assert.equal(fs.existsSync(ops.lockFileFor(root)), false);
  assert.equal(fs.existsSync(ops.recoveryLockFileFor(root)), true);
  assert.throws(
    () => ops.reserve(root, "during-failed-recovery", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" }),
    /復旧/);
  assert.equal(readAudit(root).entries.filter((e) => e.action === "lock_recovered").length, 0);
  // Re-running recover-lock resumes and completes the record exactly once.
  // (forcePidAlive stands in for the failed recovery process having stopped;
  // the gate owner pid is this test process.)
  const r = ops.recoverLock(root, { ...RECOVER, forcePidAlive: true });
  assert.equal(r.recovered, true);
  assert.equal(r.resumed_interrupted_recovery, true);
  assert.equal(fs.existsSync(ops.recoveryLockFileFor(root)), false);
  const audit = readAudit(root);
  assert.equal(audit.entries.filter((e) => e.action === "lock_recovered").length, 1);
  assert.ok(audit.entries.find((e) => e.action === "lock_recovered").detail.includes("dead-owner"));
  // Normal operations work again afterwards.
  ops.reserve(root, "after-failed-recovery", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" });
  fs.rmSync(root, { recursive: true, force: true });
});

test("追加監査P1: quarantine前の失敗ではゲートが解放され、残留lockが通常opsを拒否し続ける", () => {
  const root = makeWorkspace();
  staleLock(root, { token: "live-owner", pid: process.pid, actor: "Muse", acquired_at: "2026-12-23T22:00:00+09:00" });
  // Refused before quarantine (owner pid appears alive): gate released,
  // but the stale .ops.lock itself still refuses normal operations.
  assert.throws(() => ops.recoverLock(root, RECOVER), /生存/);
  assert.equal(fs.existsSync(ops.recoveryLockFileFor(root)), false);
  assert.equal(fs.existsSync(ops.lockFileFor(root)), true);
  assert.throws(() => ops.acquireLock(root, OPTS), /実行中/);
  fs.rmSync(root, { recursive: true, force: true });
});
