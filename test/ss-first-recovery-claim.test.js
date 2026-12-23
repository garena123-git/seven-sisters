"use strict";
/* Regression tests: resuming recovery from the both-gates-residual state
 * must be serialized by the recovery claim. Two recover-lock processes
 * must never both proceed (previously: one quarantined a gate and rewrote
 * the remaining gate's owner in place while a second recovery could start
 * a takeover of the remaining gate, so both recoveries ran concurrently).
 * Also: previous_owner persistence failure must not be swallowed. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { appendAuditEntry } = require("../scripts/ss-first");
const ops = require("../scripts/ss-first-ops");

function makeWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ss-first-recovery-claim-"));
  const repo = path.join(__dirname, "..");
  fs.cpSync(path.join(repo, "characters"), path.join(root, "characters"), { recursive: true });
  fs.cpSync(path.join(repo, "schemas"), path.join(root, "schemas"), { recursive: true });
  for (const d of ["cards", "episodes", "ledger"]) fs.mkdirSync(path.join(root, "ss-first", d), { recursive: true });
  fs.writeFileSync(path.join(root, "ss-first", "state.json"), JSON.stringify({
    schema_version: "1.0", mode: "design_implementation_not_cutover", canon_writes_enabled: false,
    legacy_slot_status: "paused_do_not_resume_without_user_approval", cutover_approval: null,
    author_rotation: { authors: ["ChatGPT", "Muse"], next_author_ai: "Muse" },
    canon_approval_policy: { requires_human_approver: true, auto_approval: false },
    idempotency_reservations: [], updated_at: "2026-12-23T23:05:00+09:00"
  }, null, 2));
  const audit = appendAuditEntry({ schema_version: "1.0", entries: [] },
    { recorded_at: "2026-12-23T23:05:00+09:00", actor: "Muse", action: "started" });
  fs.writeFileSync(path.join(root, "ss-first", "audit_log.json"), JSON.stringify(audit, null, 2));
  return root;
}
const STALE = { token: "dead-owner", pid: 999999, actor: "Muse", acquired_at: "2026-12-23T22:00:00+09:00" };
// Both gates residual: a takeover crashed after creating the second gate.
// The stale .ops.lock was already quarantined by the interrupted recovery;
// previous_owner is noted on the gates, audit record not yet written.
function bothGates(root) {
  const [g0, g1] = ops.recoveryLockFilesFor(root);
  fs.writeFileSync(g0, JSON.stringify({
    token: "old-gate", pid: 999999, actor: "NarrativeGM",
    acquired_at: "2026-12-23T22:10:00+09:00", purpose: "lock-recovery",
    previous_owner: STALE
  }));
  fs.writeFileSync(g1, JSON.stringify({
    token: "takeover-gate", pid: 999998, actor: "NarrativeGM",
    acquired_at: "2026-12-23T22:11:00+09:00", purpose: "lock-recovery",
    previous_owner: STALE
  }));
}
function gatesPresent(root) {
  return ops.recoveryLockFilesFor(root).filter((f) => fs.existsSync(f));
}
function readAudit(root) {
  return JSON.parse(fs.readFileSync(path.join(root, "ss-first", "audit_log.json"), "utf8"));
}
function lockRecovered(root) {
  return readAudit(root).entries.filter((e) => e.action === "lock_recovered");
}
const OPTS = { actor: "NarrativeGM", at: "2026-12-23T23:10:00+09:00" };
const RECOVER = { ...OPTS, reason: "所有プロセス停止を確認", confirmProcessStopped: true };

test("両ゲート残留P1(2)(3)(4): 片方quarantine直後に2つ目の復旧と通常opsを注入しても二重進行しない", () => {
  const root = makeWorkspace();
  bothGates(root);
  let secondError = null, normalError = null;
  const r = ops.recoverLock(root, {
    ...RECOVER,
    // Exact race window from the audit: gate[0] quarantined, remaining
    // gate not yet claimed. The recovery claim serializes this whole
    // sequence, so a second recover-lock is refused, and the remaining
    // gate + claim keep normal operations refused.
    onBothGatesQuarantined: () => {
      assert.ok(gatesPresent(root).length >= 1, "引き継ぎ中もゲートが存在する");
      assert.ok(fs.existsSync(ops.recoveryClaimFileFor(root)), "復旧claimが保持されている");
      try { ops.recoverLock(root, RECOVER); } catch (e) { secondError = e; }
      try {
        ops.reserve(root, "during-claim", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" });
      } catch (e) { normalError = e; }
    }
  });
  assert.equal(r.recovered, true);
  assert.equal(r.previous_owner.token, STALE.token);
  assert.ok(secondError && /直列化|実行中/.test(secondError.message), String(secondError));
  assert.ok(normalError && /復旧/.test(normalError.message), String(normalError));
  assert.equal(lockRecovered(root).length, 1);
  assert.ok(lockRecovered(root)[0].detail.includes('"token":"dead-owner"'),
    "元のprevious_ownerが保持される: " + lockRecovered(root)[0].detail);
  assert.equal(gatesPresent(root).length, 0);
  assert.equal(fs.existsSync(ops.recoveryClaimFileFor(root)), false);
  fs.rmSync(root, { recursive: true, force: true });
});

test("両ゲート残留P1(1)(3)(4): 2つのrecover-lock同時起動で成功は1つだけ、監査は一度だけ", async () => {
  const root = makeWorkspace();
  bothGates(root);
  const cli = path.join(__dirname, "..", "scripts", "ss-first-ops.js");
  const run = (args) => new Promise((resolve) => {
    const child = spawn(process.execPath, [cli, ...args]);
    let stderr = "";
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("close", (code) => resolve({ code, stderr }));
  });
  const recoverArgs = ["recover-lock", "--root", root, "--actor", "NarrativeGM",
    "--reason", "停止確認済み", "--confirm-process-stopped", "yes"];
  const results = await Promise.all([run(recoverArgs), run(recoverArgs), run(recoverArgs)]);
  const successes = results.filter((r) => r.code === 0);
  assert.equal(successes.length, 1, JSON.stringify(results));
  assert.equal(lockRecovered(root).length, 1);
  assert.ok(lockRecovered(root)[0].detail.includes('"token":"dead-owner"'));
  assert.equal(gatesPresent(root).length, 0);
  assert.equal(fs.existsSync(ops.recoveryClaimFileFor(root)), false);
  // After recovery completes, normal operations run again.
  ops.reserve(root, "after-race", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" });
  fs.rmSync(root, { recursive: true, force: true });
});

test("両ゲート残留P1: 引き継ぎ途中でクラッシュしてもfail-closedで、再実行で一度だけ復旧する", () => {
  const root = makeWorkspace();
  bothGates(root);
  const crash = new Error("simulated crash after quarantining one gate");
  crash.simulatedCrash = true;
  assert.throws(() => ops.recoverLock(root, {
    ...RECOVER,
    onBothGatesQuarantined: () => { throw crash; }
  }), /simulated crash/);
  // Remaining gate + claim stay: normal operations refused, no audit yet.
  assert.ok(gatesPresent(root).length >= 1);
  assert.ok(fs.existsSync(ops.recoveryClaimFileFor(root)));
  assert.throws(() => ops.reserve(root, "k", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" }), /復旧/);
  assert.equal(lockRecovered(root).length, 0);
  const r = ops.recoverLock(root, { ...RECOVER, reason: "中断した両ゲート復旧を再開", forcePidAlive: true });
  assert.equal(r.recovered, true);
  assert.equal(r.previous_owner.token, STALE.token);
  assert.equal(lockRecovered(root).length, 1);
  assert.equal(gatesPresent(root).length, 0);
  assert.equal(fs.existsSync(ops.recoveryClaimFileFor(root)), false);
  fs.rmSync(root, { recursive: true, force: true });
});

test("復旧claim引き継ぎ窓: claim quarantine直後に別復旧が入っても監査は一度だけ", () => {
  const root = makeWorkspace();
  // Interrupted recovery: claim + gate remain, stale lock already gone.
  fs.writeFileSync(ops.recoveryClaimFileFor(root), JSON.stringify({
    token: "old-claim", pid: 999999, actor: "NarrativeGM",
    acquired_at: "2026-12-23T22:10:00+09:00", purpose: "lock-recovery-claim"
  }));
  const [g0] = ops.recoveryLockFilesFor(root);
  fs.writeFileSync(g0, JSON.stringify({
    token: "old-gate", pid: 999999, actor: "NarrativeGM",
    acquired_at: "2026-12-23T22:10:00+09:00", purpose: "lock-recovery",
    previous_owner: STALE
  }));
  let inner = null, normalError = null;
  // Outer recovery quarantines the old claim; at that exact moment the
  // claim file is absent. A normal operation is still refused (gate
  // present). A second recovery may win the fresh claim instead — that is
  // safe serialization as long as exactly one recovery completes and the
  // audit record is written once.
  assert.throws(() => ops.recoverLock(root, {
    ...RECOVER,
    onRecoveryClaimTakeoverQuarantined: () => {
      try {
        ops.reserve(root, "during-claim-takeover", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" });
      } catch (e) { normalError = e; }
      inner = ops.recoverLock(root, { ...RECOVER, forcePidAlive: true });
    }
  }), /lockfileが存在しません|競合|実行中/);
  assert.ok(normalError && /復旧/.test(normalError.message), String(normalError));
  assert.equal(inner.recovered, true);
  assert.equal(lockRecovered(root).length, 1);
  assert.ok(lockRecovered(root)[0].detail.includes('"token":"dead-owner"'));
  assert.equal(gatesPresent(root).length, 0);
  assert.equal(fs.existsSync(ops.recoveryClaimFileFor(root)), false);
  fs.rmSync(root, { recursive: true, force: true });
});

test("previous_owner保存P2(5)(6): 保存失敗時は古いlockをquarantineせずゲート保持、再実行で正常復旧", () => {
  const root = makeWorkspace();
  fs.writeFileSync(ops.lockFileFor(root), JSON.stringify(STALE));
  assert.throws(() => ops.recoverLock(root, {
    ...RECOVER,
    failPreviousOwnerSave: true
  }), /previous_owner/);
  // Stale lock untouched (original owner still recoverable from it),
  // gate held so normal operations stay refused, no audit record yet.
  assert.ok(fs.existsSync(ops.lockFileFor(root)), "古いlockがquarantineされていない");
  assert.equal(JSON.parse(fs.readFileSync(ops.lockFileFor(root), "utf8")).token, STALE.token);
  assert.equal(gatesPresent(root).length, 1);
  assert.throws(() => ops.reserve(root, "k", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" }), /復旧/);
  assert.equal(lockRecovered(root).length, 0);
  // Re-run completes normally and records the original previous_owner once.
  const r = ops.recoverLock(root, { ...RECOVER, reason: "previous_owner保存失敗から再実行", forcePidAlive: true });
  assert.equal(r.recovered, true);
  assert.equal(r.previous_owner.token, STALE.token);
  assert.equal(lockRecovered(root).length, 1);
  assert.ok(lockRecovered(root)[0].detail.includes('"token":"dead-owner"'));
  assert.equal(gatesPresent(root).length, 0);
  assert.equal(fs.existsSync(ops.recoveryClaimFileFor(root)), false);
  ops.reserve(root, "after-previous-owner-retry", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" });
  fs.rmSync(root, { recursive: true, force: true });
});
