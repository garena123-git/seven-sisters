"use strict";
/* Regression tests: recovery-gate takeover must never leave a window with
 * no gate present (dual alternating gates; new gate created before the old
 * gate is quarantined). Normal operations check both gate files. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { appendAuditEntry } = require("../scripts/ss-first");
const ops = require("../scripts/ss-first-ops");

function makeWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ss-first-gate-takeover-"));
  const repo = path.join(__dirname, "..");
  fs.cpSync(path.join(repo, "characters"), path.join(root, "characters"), { recursive: true });
  fs.cpSync(path.join(repo, "schemas"), path.join(root, "schemas"), { recursive: true });
  for (const d of ["cards", "episodes", "ledger"]) fs.mkdirSync(path.join(root, "ss-first", d), { recursive: true });
  fs.writeFileSync(path.join(root, "ss-first", "state.json"), JSON.stringify({
    schema_version: "1.0", mode: "design_implementation_not_cutover", canon_writes_enabled: false,
    legacy_slot_status: "paused_do_not_resume_without_user_approval", cutover_approval: null,
    author_rotation: { authors: ["ChatGPT", "Muse"], next_author_ai: "Muse" },
    canon_approval_policy: { requires_human_approver: true, auto_approval: false },
    idempotency_reservations: [], updated_at: "2026-12-23T22:50:00+09:00"
  }, null, 2));
  const audit = appendAuditEntry({ schema_version: "1.0", entries: [] },
    { recorded_at: "2026-12-23T22:50:00+09:00", actor: "Muse", action: "started" });
  fs.writeFileSync(path.join(root, "ss-first", "audit_log.json"), JSON.stringify(audit, null, 2));
  return root;
}
const STALE = { token: "dead-owner", pid: 999999, actor: "Muse", acquired_at: "2026-12-23T22:00:00+09:00" };
// Interrupted recovery: stale lock already quarantined, gate remains with
// the previous owner noted, audit record not yet written.
function interruptedGate(root) {
  const gate = ops.recoveryLockFilesFor(root)[0];
  fs.writeFileSync(gate, JSON.stringify({
    token: "old-gate", pid: 999999, actor: "NarrativeGM",
    acquired_at: "2026-12-23T22:10:00+09:00", purpose: "lock-recovery",
    previous_owner: STALE
  }));
  return gate;
}
function gatesPresent(root) {
  return ops.recoveryLockFilesFor(root).filter((f) => fs.existsSync(f));
}
function readAudit(root) {
  return JSON.parse(fs.readFileSync(path.join(root, "ss-first", "audit_log.json"), "utf8"));
}
function lockRecoveredCount(root) {
  return readAudit(root).entries.filter((e) => e.action === "lock_recovered").length;
}
const OPTS = { actor: "NarrativeGM", at: "2026-12-23T22:55:00+09:00" };
const RECOVER = { ...OPTS, reason: "所有プロセス停止を確認", confirmProcessStopped: true };

test("ゲート引き継ぎP1(1): 旧ゲートquarantine直後・引き継ぎ完了前に通常opsを注入しても拒否される", () => {
  const root = makeWorkspace();
  interruptedGate(root);
  let normalError = null;
  const r = ops.recoverLock(root, {
    ...RECOVER,
    // Exact audit window: old gate quarantined, takeover not yet complete.
    // The new gate was created BEFORE the quarantine, so protection never
    // lapses and the normal operation must be refused.
    onGateTakeoverQuarantined: () => {
      assert.ok(gatesPresent(root).length >= 1, "引き継ぎ中もゲートが存在する");
      try {
        ops.reserve(root, "during-takeover", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" });
      } catch (e) { normalError = e; }
    }
  });
  assert.equal(r.recovered, true);
  assert.equal(r.resumed_interrupted_recovery, true);
  assert.ok(normalError && /復旧/.test(normalError.message), String(normalError));
  assert.equal(gatesPresent(root).length, 0);
  assert.equal(lockRecoveredCount(root), 1);
  assert.equal(readAudit(root).entries.some((e) => e.action === "idempotency_reserved"), false);
  fs.rmSync(root, { recursive: true, force: true });
});

test("ゲート引き継ぎP1(2)(3): 引き継ぎ途中でクラッシュしても通常opsは拒否され、再実行で完了する", () => {
  const root = makeWorkspace();
  interruptedGate(root);
  const crash = new Error("simulated crash during gate takeover");
  crash.simulatedCrash = true;
  assert.throws(() => ops.recoverLock(root, {
    ...RECOVER,
    onGateTakeoverQuarantined: () => { throw crash; }
  }), /simulated crash/);
  // New gate remains: fail-closed.
  assert.ok(gatesPresent(root).length >= 1);
  assert.throws(() => ops.reserve(root, "k", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" }), /復旧/);
  assert.equal(lockRecoveredCount(root), 0);
  const r = ops.recoverLock(root, { ...RECOVER, reason: "中断した引き継ぎを再開", forcePidAlive: true });
  assert.equal(r.recovered, true);
  assert.equal(r.previous_owner.token, STALE.token);
  assert.equal(gatesPresent(root).length, 0);
  assert.equal(lockRecoveredCount(root), 1);
  ops.reserve(root, "after-takeover", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" });
  fs.rmSync(root, { recursive: true, force: true });
});

test("ゲート引き継ぎP1(2)(3): 新ゲート作成直後（両ゲート存在）でクラッシュしても再実行で完了する", () => {
  const root = makeWorkspace();
  interruptedGate(root);
  const crash = new Error("simulated crash after takeover gate created");
  crash.simulatedCrash = true;
  assert.throws(() => ops.recoverLock(root, {
    ...RECOVER,
    onGateTakeoverCreated: () => { throw crash; }
  }), /simulated crash/);
  // Both gates remain; normal operations stay refused.
  assert.equal(gatesPresent(root).length, 2);
  assert.throws(() => ops.acquireLock(root, OPTS), /復旧/);
  assert.equal(lockRecoveredCount(root), 0);
  const r = ops.recoverLock(root, { ...RECOVER, reason: "両ゲート残留から再開", forcePidAlive: true });
  assert.equal(r.recovered, true);
  assert.equal(r.previous_owner.token, STALE.token);
  assert.equal(gatesPresent(root).length, 0);
  assert.equal(lockRecoveredCount(root), 1);
  fs.rmSync(root, { recursive: true, force: true });
});

test("ゲート引き継ぎP1(4)(5): 複数のrecover-lockと通常opsが競合しても監査記録は欠落・重複しない", async () => {
  const root = makeWorkspace();
  interruptedGate(root);
  const cli = path.join(__dirname, "..", "scripts", "ss-first-ops.js");
  const run = (args) => new Promise((resolve) => {
    const child = spawn(process.execPath, [cli, ...args]);
    let stderr = "";
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("close", (code) => resolve({ code, stderr }));
  });
  const recoverArgs = ["recover-lock", "--root", root, "--actor", "NarrativeGM",
    "--reason", "停止確認済み", "--confirm-process-stopped", "yes"];
  const results = await Promise.all([
    run(recoverArgs),
    run(recoverArgs),
    run(["reserve", "--root", root, "--actor", "NarrativeGM",
      "--key", "race-key", "--action", "issue-card", "--target", "SS-CARD-0001"])
  ]);
  // At least one recovery completes; the audit record exists exactly once
  // regardless of interleaving, and no gate is left behind.
  assert.ok(results.slice(0, 2).some((r) => r.code === 0), JSON.stringify(results));
  assert.equal(lockRecoveredCount(root), 1);
  assert.equal(gatesPresent(root).length, 0);
  if (results[2].code === 0) {
    assert.ok(readAudit(root).entries.some((e) => e.action === "idempotency_reserved"));
  }
  fs.rmSync(root, { recursive: true, force: true });
});

test("ゲート引き継ぎP1(6): quarantine前・後・監査完了後の各失敗でゲートの扱いが正しい", () => {
  // Before quarantine (live owner): gate released, stale lock still refuses.
  let root = makeWorkspace();
  fs.writeFileSync(ops.lockFileFor(root),
    JSON.stringify({ token: "live-owner", pid: process.pid, actor: "Muse", acquired_at: "2026-12-23T22:00:00+09:00" }));
  assert.throws(() => ops.recoverLock(root, RECOVER), /生存/);
  assert.equal(gatesPresent(root).length, 0);
  assert.throws(() => ops.acquireLock(root, OPTS), /実行中/);
  fs.rmSync(root, { recursive: true, force: true });

  // After stale-lock quarantine, ordinary error: gate held, resume completes once.
  root = makeWorkspace();
  fs.writeFileSync(ops.lockFileFor(root), JSON.stringify(STALE));
  assert.throws(() => ops.recoverLock(root, {
    ...RECOVER,
    onLockQuarantined: () => { throw new Error("injected I/O error after quarantine"); }
  }), /injected I\/O error/);
  assert.equal(gatesPresent(root).length, 1);
  assert.throws(() => ops.reserve(root, "k", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" }), /復旧/);
  const r = ops.recoverLock(root, { ...RECOVER, forcePidAlive: true });
  assert.equal(r.recovered, true);
  assert.equal(lockRecoveredCount(root), 1);
  // After audit completion: no gate remains and normal operations run.
  assert.equal(gatesPresent(root).length, 0);
  ops.reserve(root, "after-completion", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" });
  fs.rmSync(root, { recursive: true, force: true });
});
