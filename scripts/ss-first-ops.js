#!/usr/bin/env node
"use strict";
/*
 * SS-first operations: the formal write path for the SS-first workspace.
 *
 * Manual JSON authoring is possible, but the formal procedure is to go
 * through these operations so that state transitions, idempotency
 * reservations, author rotation, audit entries and validation happen
 * together. Every operation:
 *   1. loads the workspace,
 *   2. reserves/checks the idempotency key (double execution is refused),
 *   3. applies the transition in memory,
 *   4. validates the whole resulting workspace (fail-closed),
 *   5. writes files atomically (temp file + rename; on any failure the
 *      original files are restored — rollback),
 *   6. appends an audit entry with a known actor.
 *
 * reviewer_ai / author_ai strings are self-declared identifiers, not
 * cryptographic authentication of which AI actually ran. Peer review
 * therefore also requires external evidence (review.evidence).
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const {
  AUTHOR_AIS, CARD_TRANSITIONS, EPISODE_TRANSITIONS, canTransition,
  validateWorkspace, computeEpisodeHash, computeLedgerHash,
  appendAuditEntry, isKnownActor, validateEvidence, isAiApproverName,
  isAllowedHumanApprover, normalizeEvidenceReference
} = require("./ss-first");

function nowIso(opts) { return (opts && opts.at) || new Date().toISOString(); }
function requireActor(opts) {
  const actor = opts && opts.actor;
  if (!isKnownActor(actor)) throw new Error("actorが必須であり既知のactorである必要があります: " + actor);
  return actor;
}
function baseDir(root) { return path.join(root, "ss-first"); }
// lstat-based existence/type checks. fs.existsSync follows symlinks (a
// dangling symlink looks "absent") and reading a FIFO blocks forever, so
// every ops file read/write first proves the path is a plain regular
// file with a single link. A hardlink (nlink > 1) to a file outside the
// tree passes symlink checks, so it is rejected wherever external
// content could be imported or an external file overwritten in place.
function lstatOrNull(file) {
  try { return fs.lstatSync(file); } catch (e) { if (e.code === "ENOENT") return null; throw e; }
}
function regularFileError(file) {
  const st = lstatOrNull(file);
  if (!st) return null;
  if (st.isSymbolicLink()) return "symlink経由のパスは拒否されます（ツリー外参照防止）: " + file;
  if (!st.isFile()) return "通常ファイルではありません（FIFO等特殊ファイル拒否）: " + file;
  if (st.nlink > 1) return "hardlinkされたファイルは拒否されます（ツリー外参照防止、nlink=" + st.nlink + "）: " + file;
  return null;
}
function sha256File(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}
function devIno(file) {
  const st = fs.lstatSync(file, { bigint: true });
  return { dev: String(st.dev), ino: String(st.ino) };
}
function readJson(file) {
  const err = regularFileError(file);
  if (err) throw new Error("JSON読み込みを拒否します（fail-closed）: " + err);
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
function listJson(dir) {
  // Fail-closed, mirroring loadWorkspace: a missing directory or a
  // renamed/unknown file (e.g. .JSON) must stop the operation, not be
  // silently skipped (which would validate/write over a partial view).
  const dirStat = lstatOrNull(dir);
  if (!dirStat) throw new Error("ss-firstワークスペースのディレクトリが欠落しています（fail-closed）: " + dir);
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) throw new Error("ss-firstワークスペースのパスが通常ディレクトリではありません（fail-closed）: " + dir);
  const out = [];
  for (const f of fs.readdirSync(dir).sort()) {
    if (f === "README.md") continue;
    if (!f.endsWith(".json")) throw new Error("未知のファイルがあります（.json以外は読み飛ばさずエラー）: " + path.join(dir, f));
    out.push({ file: path.join(dir, f), data: readJson(path.join(dir, f)) });
  }
  return out;
}
function loadAll(root) {
  const base = baseDir(root);
  const stateFile = path.join(base, "state.json");
  const auditFile = path.join(base, "audit_log.json");
  if (!lstatOrNull(stateFile)) throw new Error("ss-first/state.jsonが欠落しています（fail-closed）。");
  if (!lstatOrNull(auditFile)) throw new Error("ss-first/audit_log.jsonが欠落しています（fail-closed）。");
  // Mirror loadWorkspace's top-level allowlist so ops and validate
  // never operate on different views of the workspace.
  const allowed = new Set(["README.md", "state.json", "audit_log.json", "cards", "episodes", "ledger", "evaluations"]);
  for (const f of fs.readdirSync(base).sort()) {
    if (allowed.has(f) || f.startsWith(".ops")) continue;
    throw new Error("ss-first/" + f + ": 未知のファイル/ディレクトリです（fail-closed、読み飛ばしません）。");
  }
  const evalDir = path.join(base, "evaluations");
  const evalStat = lstatOrNull(evalDir);
  if (evalStat) {
    if (evalStat.isSymbolicLink() || !evalStat.isDirectory()) {
      throw new Error("ss-first/evaluations: 通常ディレクトリではありません（fail-closed）。");
    }
    for (const f of fs.readdirSync(evalDir).sort()) {
      if (f === "README.md") continue;
      if (!f.endsWith(".json")) throw new Error("ss-first/evaluations/" + f + ": 未知のファイルです（fail-closed）。");
      const err = regularFileError(path.join(evalDir, f));
      if (err) throw new Error("ss-first/evaluations/" + f + "（fail-closed）: " + err);
    }
  }
  return {
    base, stateFile, auditFile,
    state: readJson(stateFile),
    auditLog: readJson(auditFile),
    cards: listJson(path.join(base, "cards")),
    episodes: listJson(path.join(base, "episodes")),
    ledgers: listJson(path.join(base, "ledger"))
  };
}
function characterContext(root) {
  const characterIds = new Set(), characterNames = {};
  const files = [];
  const studentsDir = path.join(root, "characters", "students");
  if (fs.existsSync(studentsDir)) for (const f of fs.readdirSync(studentsDir).sort()) if (f.endsWith(".json")) files.push(path.join(studentsDir, f));
  const teacher = path.join(root, "characters", "teacher.json");
  if (fs.existsSync(teacher)) files.push(teacher);
  for (const file of files) {
    const p = readJson(file);
    characterIds.add(p.character_id);
    const parts = String(p.name_ja || "").split(/\s+/).filter(Boolean);
    characterNames[p.character_id] = [parts.join(""), ...parts].filter(Boolean);
  }
  const interactionIds = new Set();
  const ilPath = path.join(root, "records", "interaction_log.json");
  if (fs.existsSync(ilPath)) {
    const il = readJson(ilPath);
    for (const e of [...(il.entries || []), ...(il.events || [])]) if (e.event_id) interactionIds.add(e.event_id);
  }
  return { characterIds, characterNames, knownRefs: { interaction_event: interactionIds } };
}
// --- Concurrency: exclusive lockfile (O_EXCL) around every operation.
// The lock carries a random owner token; release deletes the file only if
// the token still matches, so a process can never delete another's lock.
// There is NO automatic stale takeover: unlink-and-recreate has a race
// window where two processes both believe they hold the lock. A leftover
// lock (crashed process) is cleared only via the explicit recover-lock
// command, which requires a reason and confirmation that the owning
// process has stopped, and records the recovery in the audit log.
//
// Recovery is part of the same exclusion protocol, via a recovery gate
// (.ops-recovery.lock):
//   - recover-lock first acquires the gate (O_EXCL), only then quarantines
//     the stale .ops.lock and updates the audit log, and releases the gate
//     last. The audit update therefore happens entirely inside the gate.
//   - A normal operation creates .ops.lock (O_EXCL) and then re-checks the
//     gate; if a recovery is in progress it releases its own lock and is
//     refused. Because the gate is created before the stale lock is
//     quarantined, any operation that could create .ops.lock after the
//     quarantine necessarily observes the gate and backs off — recovery and
//     normal operations can never update the audit log concurrently, so a
//     lock_recovered entry cannot be lost to a stale read-modify-write.
//   - Recoveries are serialized among themselves by a recovery claim
//     (.ops-recovery-claim.lock, O_EXCL), acquired before any gate is
//     touched and held until the audit update completes. Normal operations
//     check the claim as well as both gates. A crashed recovery's claim is
//     taken over only after the owner pid is confirmed not alive (or force
//     is explicitly given): the old claim is quarantined by rename (one
//     winner), its owner token is verified against the confirmed owner
//     (a newer claim stolen by mistake is restored and the takeover
//     aborted), and a fresh claim is then created O_EXCL. Before writing
//     the audit record the recovery re-verifies (fencing) that the claim
//     and gate files still carry its own tokens; a recovery that lost
//     ownership aborts instead of writing. The lock_recovered record is
//     also deduplicated by previous-owner token, so even a duplicated
//     resume cannot record it twice.
//   - If recover-lock itself crashes, the gate (and claim) remain and
//     normal operations stay refused (fail-closed). Re-running
//     recover-lock (same reason + stopped-confirmation requirements)
//     takes over the claim and gate and completes the audit record,
//     noting the resume.
//   - Gate takeover never leaves a window with no gate: there are two
//     alternating gate files (.ops-recovery.lock / .ops-recovery-2.lock)
//     and normal operations check BOTH. A takeover first creates the
//     other gate (O_EXCL — the serialization point between concurrent
//     takeovers), and only then quarantines the old gate, so at least one
//     gate is present at every instant. If a takeover crashes after
//     creating the second gate but before quarantining the first, both
//     gates remain; the next recovery quarantines one (rename is the
//     serialization point) while the other stays in place, then claims
//     the remaining gate by rewriting its owner in place.
// The Git commit remains the final atomicity boundary across machines.
function lockFileFor(root) { return path.join(baseDir(root), ".ops.lock"); }
function recoveryLockFileFor(root) { return path.join(baseDir(root), ".ops-recovery.lock"); }
function recoveryLockFilesFor(root) {
  return [recoveryLockFileFor(root), path.join(baseDir(root), ".ops-recovery-2.lock")];
}
function recoveryClaimFileFor(root) { return path.join(baseDir(root), ".ops-recovery-claim.lock"); }
function readLockOwner(lockFile) {
  try { return JSON.parse(fs.readFileSync(lockFile, "utf8")); } catch (_) { return null; }
}
// An owner record is only trustworthy with a token and an integer pid.
// A lock/gate/claim file that EXISTS but whose owner record is corrupt
// or malformed must be treated as held by an unknown (possibly live)
// owner: pidAlive(null) is "unknown", and proceeding on "unknown" would
// roll back a live owner's journal and quarantine its lock. Recovery
// therefore refuses (fail-closed) unless the operator explicitly forces.
function isValidOwnerRecord(owner) {
  return !!owner && typeof owner === "object" && !Array.isArray(owner)
    && typeof owner.token === "string" && owner.token.length > 0
    && Number.isInteger(owner.pid) && owner.pid > 0;
}
function ownerRecordState(lockFile) {
  if (!fs.existsSync(lockFile)) return { exists: false, owner: null, readable: false };
  const owner = readLockOwner(lockFile);
  return { exists: true, owner, readable: isValidOwnerRecord(owner) };
}
// Auxiliary same-machine liveness probe. This is NOT authentication: a pid
// may have been reused, or belong to another machine sharing the tree.
function pidAlive(pid, killFn) {
  if (!Number.isInteger(pid) || pid <= 0) return "unknown";
  try { (killFn || process.kill)(pid, 0); return "alive"; }
  catch (e) {
    if (e.code === "ESRCH") return "dead";
    // EPERM means the process exists but belongs to another uid: that is
    // proof of life, not "unknown". Treating it as unknown would let a
    // different-uid operator steal a live process's lock without force.
    if (e.code === "EPERM") return "alive";
    return "unknown";
  }
}
function fsyncDir(dir) {
  try { const dfd = fs.openSync(dir, "r"); fs.fsyncSync(dfd); fs.closeSync(dfd); } catch (_) {}
}
// Atomic JSON file replacement: write a complete temp file in the same
// directory, fsync, then rename over the target. Readers therefore only
// ever observe the complete old or complete new content, never a partial
// write. Same-filesystem rename atomicity is assumed (see design doc).
function atomicWriteJsonFile(file, data) {
  const tmp = file + ".tmp-" + process.pid + "-" + crypto.randomBytes(6).toString("hex");
  const fd = fs.openSync(tmp, "wx");
  try {
    fs.writeSync(fd, JSON.stringify(data) + "\n");
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (_) {}
    throw e;
  }
  fsyncDir(path.dirname(file));
}
// Lock creation with atomic content: the complete owner record is written
// to a temp file first and hard-linked into place; link(2) fails with
// EEXIST if the lock already exists, so creation stays exclusive while no
// reader can observe a partially written owner record.
function createLockFile(lockFile, owner) {
  const tmp = lockFile + ".tmp-" + process.pid + "-" + crypto.randomBytes(6).toString("hex");
  const fd = fs.openSync(tmp, "wx");
  try {
    fs.writeSync(fd, JSON.stringify(owner) + "\n");
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  try {
    fs.linkSync(tmp, lockFile);
  } finally {
    try { fs.unlinkSync(tmp); } catch (_) {}
  }
  fsyncDir(path.dirname(lockFile));
}
function releaseLockFile(lockFile, token) {
  const owner = readLockOwner(lockFile);
  if (owner && owner.token === token) { try { fs.unlinkSync(lockFile); } catch (_) {} }
}
function acquireLock(root, opts = {}) {
  const base = baseDir(root);
  fs.mkdirSync(base, { recursive: true });
  const lockFile = lockFileFor(root);
  const recoveryFiles = [...recoveryLockFilesFor(root), recoveryClaimFileFor(root)];
  const presentGate = () => recoveryFiles.find((f) => fs.existsSync(f));
  const recoveryInProgress = () => { const f = presentGate(); return new Error("lock復旧処理が進行中（または中断）です（recovery lockfile: " + f + ", owner: " + JSON.stringify(f && readLockOwner(f)) + "）。復旧の監査ログ更新が完了するまで通常操作は拒否されます。復旧プロセスの停止を確認できた場合は recover-lock を再実行して復旧を完了してください。"); };
  if (presentGate()) throw recoveryInProgress();
  const token = crypto.randomBytes(16).toString("hex");
  try {
    createLockFile(lockFile, { token, pid: process.pid, actor: opts.actor || null, acquired_at: nowIso(opts) });
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
    const owner = readLockOwner(lockFile);
    throw new Error("別のSS-first操作が実行中です（lockfile: " + lockFile + ", owner: " + JSON.stringify(owner) + "）。並列実行は拒否されます。所有プロセスの停止を確認できた場合のみ recover-lock（理由必須）で明示的に復旧してください。stale lockの自動引き継ぎは競合窓があるため行いません。");
  }
  // Double-check the recovery gate after acquiring: recovery creates the
  // gate before quarantining the stale lock, so if we acquired .ops.lock in
  // the window after that quarantine, the gate is already visible here.
  if (presentGate()) {
    releaseLockFile(lockFile, token);
    throw recoveryInProgress();
  }
  return () => releaseLockFile(lockFile, token);
}
// Explicit stale-lock recovery, under the recovery gate described above.
// confirmProcessStopped is the operator's self-declaration, not proof: the
// code additionally probes the owner pid on this machine and refuses while
// it appears alive (unless forcePidAlive is given, e.g. pid reuse, which is
// recorded in the audit entry). Owner identity (pid/actor/token/acquired_at)
// and the probe result are recorded in the audit log.
// Recovery claim: serializes recover-lock processes among themselves,
// including the both-gates-residual resume path (where quarantining one
// gate and claiming the other must not interleave with a second recovery).
// Acquired before any gate is touched; normal operations treat the claim
// file as a third gate. Takeover of a crashed recovery's claim requires
// the owner pid to not appear alive (or explicit force, recorded by the
// caller in the audit entry): the old claim is quarantined by rename
// (exactly one winner), the quarantined owner token is verified against
// the owner that was confirmed stopped (a newer claim is restored and the
// takeover aborted), and only then is a fresh claim created O_EXCL. If a
// fresh claim appears in between, its creator holds the claim and this
// process backs off. Guarantee scope: single filesystem / single working
// tree; the Git commit remains the cross-machine boundary.
function acquireRecoveryClaim(root, opts, actor) {
  const claimFile = recoveryClaimFileFor(root);
  const token = crypto.randomBytes(16).toString("hex");
  const owner = { token, pid: process.pid, actor, acquired_at: nowIso(opts), purpose: "lock-recovery-claim" };
  let resumedClaim = false;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      createLockFile(claimFile, owner);
      if (opts.onRecoveryClaimAcquired) opts.onRecoveryClaimAcquired();
      return { file: claimFile, token, resumedClaim };
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
    let existing = readLockOwner(claimFile);
    // A claim whose owner record is momentarily unreadable is treated as
    // held by a live recovery (fail-closed), never silently taken over.
    for (let i = 0; existing === null && i < 25 && fs.existsSync(claimFile); i++) {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2);
      existing = readLockOwner(claimFile);
    }
    if (!fs.existsSync(claimFile)) continue; // released meanwhile; retry create
    if (existing && pidAlive(existing.pid) === "alive" && !opts.forcePidAlive) {
      throw new Error("別のlock復旧処理が実行中です（recovery claim owner: " + JSON.stringify(existing) + ", pid生存確認: alive）。復旧同士は直列化されます。停止を確認してから再実行してください。");
    }
    if (!isValidOwnerRecord(existing) && !opts.forcePidAlive) {
      throw new Error("復旧claimの所有者記録が読み取れません（fail-closed）。所有プロセスの停止を確認できた場合のみ --force-pid-alive yes で再実行してください: " + claimFile);
    }
    const quarantine = claimFile + ".recovered-" + process.pid + "-" + crypto.randomBytes(6).toString("hex");
    try {
      fs.renameSync(claimFile, quarantine);
    } catch (e) {
      if (e.code === "ENOENT") continue; // another takeover won the rename; retry
      throw e;
    }
    const actual = readLockOwner(quarantine);
    if (existing && existing.token && (!actual || actual.token !== existing.token)) {
      // We quarantined a newer claim than the one confirmed stopped:
      // restore it and abort rather than proceeding as a second recovery.
      try { fs.linkSync(quarantine, claimFile); fs.unlinkSync(quarantine); } catch (_) {}
      throw new Error("復旧claim所有者が確認時から変化しています（確認時: " + JSON.stringify(existing) + ", 実際: " + JSON.stringify(actual) + "）。復旧を中止しました。再実行してください。");
    }
    resumedClaim = true;
    if (opts.onRecoveryClaimTakeoverQuarantined) opts.onRecoveryClaimTakeoverQuarantined();
    try { fs.unlinkSync(quarantine); } catch (_) {}
    // Loop: create our claim O_EXCL. If a fresh claim won the window, the
    // next iteration observes its (live) owner and backs off.
  }
  throw new Error("復旧claimの取得競合が解消しませんでした。再実行してください。");
}

function recoverLock(root, opts = {}) {
  const actor = requireActor(opts);
  if (!opts.reason || !String(opts.reason).trim()) throw new Error("recover-lockには理由（reason）が必須です。");
  if (opts.confirmProcessStopped !== true) throw new Error("recover-lockには所有プロセス停止の確認（confirmProcessStopped）が必須です。");
  const base = baseDir(root);
  fs.mkdirSync(base, { recursive: true });
  if (!fs.existsSync(path.join(base, "audit_log.json"))) throw new Error("ss-first/audit_log.jsonが欠落しています（fail-closed）。");
  const claim = acquireRecoveryClaim(root, opts, actor);
  let crashed = false;
  try {
    return recoverLockUnderClaim(root, { ...opts, _recoveryClaim: claim });
  } catch (e) {
    // A simulated crash models process death: the claim remains, exactly
    // as a real crash would leave it, and the next recover-lock takes it
    // over. Ordinary failures release the claim (the gate itself is held
    // or released according to the recovery phase inside).
    if (e.simulatedCrash) crashed = true; else releaseLockFile(claim.file, claim.token);
    throw e;
  } finally {
    // (simulatedCrash path: claim intentionally left in place, see catch)
    // On success the audit record is complete and the gate already
    // released inside; releasing the claim last keeps normal operations
    // refused until recovery is fully done. Token-checked, so a claim
    // that was taken over is never deleted by its previous holder.
    if (!crashed) releaseLockFile(claim.file, claim.token);
  }
}

// The audit log must be readable and appendable before any recovery
// step whose only record is an audit entry (journal quarantine).
// Throws without touching anything when it is not.
function assertAuditLogReadable(auditFile) {
  if (!lstatOrNull(auditFile)) {
    throw new Error("ss-first/audit_log.jsonが欠落しています（fail-closed、journal隔離は実行しません）。");
  }
  let parsed;
  try {
    parsed = readJson(auditFile);
  } catch (e) {
    throw new Error("audit_log.jsonが読み取れません（fail-closed、監査記録を残せないためjournal隔離は実行しません）: " + e.message);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !Array.isArray(parsed.entries)) {
    throw new Error("audit_log.jsonの形式が不正です（entries配列がありません。fail-closed、journal隔離は実行しません）: " + auditFile);
  }
  return parsed;
}
function recoverLockUnderClaim(root, opts = {}) {
  const actor = requireActor(opts);
  if (!opts.reason || !String(opts.reason).trim()) throw new Error("recover-lockには理由（reason）が必須です。");
  if (opts.confirmProcessStopped !== true) throw new Error("recover-lockには所有プロセス停止の確認（confirmProcessStopped）が必須です。");
  const base = baseDir(root);
  fs.mkdirSync(base, { recursive: true });
  const lockFile = lockFileFor(root);
  const auditFile = path.join(base, "audit_log.json");
  if (!fs.existsSync(auditFile)) throw new Error("ss-first/audit_log.jsonが欠落しています（fail-closed）。");
  const gateToken = crypto.randomBytes(16).toString("hex");
  const gateFiles = recoveryLockFilesFor(root);
  const gateOwner = { token: gateToken, pid: process.pid, actor, acquired_at: nowIso(opts), purpose: "lock-recovery" };
  let previousGateOwner = null;
  let recoveryFile = null; // the gate file this process holds
  const quarantineGate = (file, expectedOwner) => {
    const q = file + ".recovered-" + process.pid + "-" + crypto.randomBytes(6).toString("hex");
    try {
      fs.renameSync(file, q);
    } catch (e) {
      if (e.code === "ENOENT") throw new Error("復旧ゲートの状態が変化しました（別の復旧処理と競合）。再実行してください。");
      throw e;
    }
    const actual = readLockOwner(q);
    if (expectedOwner && expectedOwner.token && (!actual || actual.token !== expectedOwner.token)) {
      // Not the gate whose owner was confirmed stopped: restore it.
      try { fs.linkSync(q, file); fs.unlinkSync(q); } catch (_) {}
      throw new Error("復旧ゲート所有者が確認時から変化しています（確認時: " + JSON.stringify(expectedOwner) + ", 実際: " + JSON.stringify(actual) + "）。復旧を中止しました。");
    }
    if (opts.onGateTakeoverQuarantined) opts.onGateTakeoverQuarantined();
    try { fs.unlinkSync(q); } catch (_) {}
  };
  const existingGates = gateFiles.filter((f) => fs.existsSync(f));
  let gateOwnerUnreadable = false;
  if (existingGates.length === 0) {
    try {
      createLockFile(gateFiles[0], gateOwner);
      recoveryFile = gateFiles[0];
    } catch (e) {
      if (e.code === "EEXIST") throw new Error("別のlock復旧処理が先にゲートを取得しました。再実行してください。");
      throw e;
    }
  } else {
    const owners = existingGates.map((f) => readLockOwner(f));
    gateOwnerUnreadable = owners.some((o) => !isValidOwnerRecord(o));
    for (let i = 0; i < owners.length; i++) {
      if (!isValidOwnerRecord(owners[i]) && !opts.forcePidAlive) {
        throw new Error("復旧ゲートの所有者記録が読み取れません（fail-closed、ゲート・journal・lockには触れていません）。所有プロセスの停止を確認できた場合のみ --force-pid-alive yes で再実行してください: " + existingGates[i]);
      }
      // A noted previous_owner that is malformed likewise cannot be
      // pid-checked; do not proceed past it without explicit force.
      if (owners[i] && owners[i].previous_owner !== undefined && owners[i].previous_owner !== null
          && !isValidOwnerRecord(owners[i].previous_owner) && !opts.forcePidAlive) {
        throw new Error("復旧ゲートのprevious_owner記録が不正です（fail-closed）。停止を確認できた場合のみ --force-pid-alive yes で再実行してください: " + existingGates[i]);
      }
    }
    for (const owner of owners) {
      if (pidAlive(owner && owner.pid) === "alive" && !opts.forcePidAlive) {
        throw new Error("別のlock復旧処理が実行中の可能性があります（recovery owner: " + JSON.stringify(owner) + ", pid生存確認: alive）。復旧プロセスの停止を確認してから再実行してください。");
      }
    }
    previousGateOwner = owners.length === 1 ? owners[0]
      : { ...(owners.find((o) => o && o.previous_owner) || owners[0]), gates: owners };
    if (previousGateOwner && previousGateOwner.previous_owner) {
      gateOwner.previous_owner = previousGateOwner.previous_owner;
    }
    if (existingGates.length === 1) {
      // Takeover without a protection gap: create the OTHER gate first
      // (O_EXCL serializes concurrent takeovers), then quarantine the old
      // gate. At least one gate exists at every instant, so a normal
      // operation can never observe "no recovery in progress" mid-handover.
      const other = gateFiles.find((f) => f !== existingGates[0]);
      try {
        createLockFile(other, gateOwner);
      } catch (e) {
        if (e.code === "EEXIST") throw new Error("別のlock復旧処理が先にゲートを引き継ぎました。再実行してください。");
        throw e;
      }
      recoveryFile = other;
      if (opts.onGateTakeoverCreated) opts.onGateTakeoverCreated();
      quarantineGate(existingGates[0], owners[0]);
    } else {
      // Both gates present: a previous takeover crashed after creating the
      // second gate. Quarantine one gate (rename serializes concurrent
      // resumes) while the other remains in place, then claim the
      // remaining gate by rewriting its owner in place — the file itself
      // never disappears, so protection is continuous.
      quarantineGate(gateFiles[0], owners[0]);
      if (opts.onBothGatesQuarantined) opts.onBothGatesQuarantined();
      recoveryFile = gateFiles[1];
      // Claim the remaining gate only if its owner is still the confirmed
      // one (never unconditionally overwrite another recovery's gate),
      // and replace the owner record atomically (temp + rename) so no
      // concurrent reader observes a partial write. The recovery claim
      // held by this process serializes this whole sequence against any
      // other recover-lock.
      const current = readLockOwner(recoveryFile);
      if (!current || current.token !== (owners[1] && owners[1].token)) {
        throw new Error("残留ゲート所有者が確認時から変化しています（確認時: " + JSON.stringify(owners[1]) + ", 実際: " + JSON.stringify(current) + "）。復旧を中止しました。");
      }
      atomicWriteJsonFile(recoveryFile, gateOwner);
    }
  }
  const resumed = previousGateOwner !== null;
  const gateExistedBefore = existingGates.length > 0;
  let completed = false;
  // Explicit recovery phase, governing whether the gate may be released on
  // failure:
  //   gate_acquired -> stale lock not yet quarantined and previous_owner
  //     persistence not yet attempted; releasing the gate on failure is
  //     safe (the stale .ops.lock still refuses normal ops).
  //   previous_owner_pending -> persisting previous_owner into the gate;
  //     on failure the gate is held and the stale lock is left untouched,
  //     so a re-run recovers the original owner from the lock itself.
  //   quarantined   -> stale lock isolated but the audit record is not yet
  //     written; the gate MUST be held on any failure, otherwise a normal
  //     operation could start and its audit update could interleave with /
  //     overwrite the pending lock_recovered record. Re-running
  //     recover-lock resumes and completes the record exactly once.
  //   completed     -> audit record written; gate is released.
  let phase = "gate_acquired";
  try {
    if (opts.onRecoveryGateAcquired) opts.onRecoveryGateAcquired();
    // Resolve any interrupted transaction journal BEFORE touching the stale
    // lock or the audit log. A normal operation that crashed mid-commit
    // leaves journal=committing + partially renamed files + a residual
    // .ops.lock; recover() is refused by that lock, so recover-lock is the
    // only sanctioned path. If it proceeded straight to its own journaled
    // audit write, the pending journal (and its rollback backups) would be
    // overwritten/deleted and the mixed state silently finalized. Rolling
    // the journal back to all-old (or cleaning a committed one) first,
    // while claim+gate exclude every other operation, preserves atomicity.
    // On journal recovery failure the phase is still gate_acquired: the
    // gate is released and the stale lock keeps refusing normal ops.
    // P1: confirm the lock owner is not alive BEFORE touching the journal.
    // recoverJournal rolls back the owner's in-progress transaction; doing
    // that and only then refusing because the owner is alive would destroy
    // a live operation's transaction. A live owner (without explicit
    // force) is refused with journal, lock and files untouched.
    const lockStateBeforeJournal = ownerRecordState(lockFile);
    const lockOwnerBeforeJournal = lockStateBeforeJournal.owner;
    if (lockStateBeforeJournal.exists && !lockStateBeforeJournal.readable && !opts.forcePidAlive) {
      // Corrupt owner record: pid cannot be probed, so liveness is
      // unknown. Proceeding would roll back the (possibly live) owner's
      // journal and quarantine its lock. Refuse untouched, fail-closed.
      throw new Error("lock所有者記録が読み取れません（fail-closed）。journal・lock・ファイルには触れずに復旧を拒否します。所有プロセスの停止を確認できた場合のみ --force-pid-alive yes を明示してください: " + lockFile);
    }
    if (lockOwnerBeforeJournal && pidAlive(lockOwnerBeforeJournal.pid) === "alive" && !opts.forcePidAlive) {
      throw new Error("lock所有プロセスが生存している可能性があります（owner: " + JSON.stringify(lockOwnerBeforeJournal) + ", pid生存確認: alive）。journalにも触れずに復旧を拒否します。pid再利用等で誤判定の場合は --force-pid-alive yes を明示してください（監査ログに記録されます）。");
    }
    if (resumed && previousGateOwner && previousGateOwner.previous_owner
        && pidAlive(previousGateOwner.previous_owner.pid) === "alive" && !opts.forcePidAlive) {
      throw new Error("中断復旧のprevious_ownerが生存している可能性があります（owner: " + JSON.stringify(previousGateOwner.previous_owner) + "）。journalにも触れずに復旧を拒否します。");
    }
    // A broken journal (dangling symlink, FIFO, corrupt shape, missing/
    // substituted backup) would otherwise brick every operation
    // forever: normal ops and plain recover-lock stay fail-closed.
    // Only with the explicit quarantineBrokenJournal flag (CLI
    // recover-broken-journal, reason + stopped-confirmation already
    // required above, lock owner already confirmed not alive) is the
    // journal isolated into .ops-quarantine/ and the decision recorded
    // in the audit log below. A journal that recovers normally is
    // always recovered normally first — the flag never bypasses a
    // valid rollback. Errors thrown mid-rollback (after files were
    // touched) are not quarantine-eligible.
    let journalQuarantine = null;
    try {
      recoverJournal(journalFileFor(root));
    } catch (e) {
      if (!opts.quarantineBrokenJournal || !e.brokenJournal) throw e;
      // The quarantine decision must be audit-recorded before the gate
      // is released. If audit_log itself is unreadable/corrupt, moving
      // the journal first would strand the quarantine with no record
      // (and a held gate). Verify the audit log can be read and
      // appended to BEFORE touching the journal; otherwise refuse with
      // journal and gate untouched (fail-closed).
      assertAuditLogReadable(auditFile);
      journalQuarantine = quarantineBrokenJournal(root, e);
      phase = "quarantined"; // audit record must complete before gate release
    }
    let previousOwner = readLockOwner(lockFile);
    let pidCheck = pidAlive(previousOwner && previousOwner.pid);
    if (previousOwner === null && !fs.existsSync(lockFile)) {
      const claimResumed = !!(opts._recoveryClaim && opts._recoveryClaim.resumedClaim);
      if (!resumed && !gateExistedBefore && !claimResumed && !journalQuarantine) throw new Error("lockfileが存在しません（既に復旧済み、またはロックなし）: " + lockFile);
      if (!resumed && !gateExistedBefore && claimResumed && !journalQuarantine) {
        // Claim-only resume with no lock and no gate: complete with an
        // audit record only if no recovery has been recorded yet. If a
        // concurrent recovery already completed inside our claim
        // takeover window, its lock_recovered entry exists and this run
        // must not append a second, owner-unknown record.
        const prior = readJson(auditFile);
        if ((prior.entries || []).some((e) => e.action === "lock_recovered")) {
          throw new Error("lockfileが存在しません（既に復旧済み、またはロックなし）: " + lockFile);
        }
      }
      // Interrupted recovery crashed after quarantining the stale lock but
      // before the audit update. Complete the record from the gate's note.
      previousOwner = (previousGateOwner && previousGateOwner.previous_owner) || null;
      pidCheck = pidAlive(previousOwner && previousOwner.pid);
      phase = "quarantined"; // quarantine already happened in the interrupted run
    } else {
      if (!isValidOwnerRecord(previousOwner) && !opts.forcePidAlive) {
        throw new Error("lock所有者記録が読み取れません（fail-closed）。古いlockはquarantineせず復旧を拒否します。停止を確認できた場合のみ --force-pid-alive yes を明示してください: " + lockFile);
      }
      if (pidCheck === "alive" && !opts.forcePidAlive) {
        throw new Error("lock所有プロセスが生存している可能性があります（owner: " + JSON.stringify(previousOwner) + ", pid生存確認: alive）。停止を確認できないため復旧を拒否します。pid再利用等で誤判定の場合は --force-pid-alive yes を明示してください（監査ログに記録されます）。");
      }
      // Note the intended previous owner in the gate so a crash after the
      // quarantine can still complete an accurate audit record on resume.
      // This persistence must not fail silently: if it cannot be saved and
      // verified, the stale lock is NOT quarantined, the gate is held
      // (phase leaves gate_acquired, so the failure path keeps it), and a
      // re-run can still read the original owner from the untouched lock.
      phase = "previous_owner_pending";
      if (opts.failPreviousOwnerSave) throw new Error("injected I/O error saving previous_owner");
      atomicWriteJsonFile(recoveryFile, { ...gateOwner, previous_owner: previousOwner });
      const noted = readLockOwner(recoveryFile);
      if (!noted || noted.token !== gateToken
          || JSON.stringify(noted.previous_owner || null) !== JSON.stringify(previousOwner || null)) {
        throw new Error("previous_ownerの保存を検証できませんでした。古いlockはquarantineせず、ゲートを保持して中止します（fail-closed）。recover-lockを再実行してください。");
      }
      const quarantine = lockFile + ".recovered-" + process.pid + "-" + crypto.randomBytes(6).toString("hex");
      try {
        fs.renameSync(lockFile, quarantine);
      } catch (e) {
        if (e.code === "ENOENT") throw new Error("lockfileが存在しません（既に復旧済み、またはロックなし）: " + lockFile);
        throw e;
      }
      phase = "quarantined";
      const quarantinedOwner = readLockOwner(quarantine);
      if (previousOwner && previousOwner.token && (!quarantinedOwner || quarantinedOwner.token !== previousOwner.token)) {
        // The lock was replaced between reading the owner and quarantining:
        // this is not the lock the operator confirmed stopped. Restore it.
        try { fs.linkSync(quarantine, lockFile); fs.unlinkSync(quarantine); } catch (_) {}
        throw new Error("lock所有者が確認時から変化しています（確認時: " + JSON.stringify(previousOwner) + ", 実際: " + JSON.stringify(quarantinedOwner) + "）。復旧を中止しました。");
      }
      previousOwner = quarantinedOwner || previousOwner;
      pidCheck = pidAlive(previousOwner && previousOwner.pid);
      if (opts.onLockQuarantined) opts.onLockQuarantined();
      try { fs.unlinkSync(quarantine); } catch (_) {}
    }
    // Fencing: write the audit record only while this process still owns
    // both the recovery claim and the gate. If ownership was lost, abort
    // (gate held, phase=quarantined) instead of racing the new owner.
    const claim = opts._recoveryClaim;
    const claimOwner = claim && readLockOwner(claim.file);
    const gateOwnerNow = readLockOwner(recoveryFile);
    if (!claim || !claimOwner || claimOwner.token !== claim.token
        || !gateOwnerNow || gateOwnerNow.token !== gateToken) {
      throw new Error("復旧の所有権（claim/gate）が失われています。監査記録を書かずに中止しました（fail-closed）。recover-lockを再実行してください。");
    }
    const existingAudit = readJson(auditFile);
    const alreadyRecorded = previousOwner && previousOwner.token
      && existingAudit.entries.some((e) => e.action === "lock_recovered"
        && typeof e.detail === "string"
        && e.detail.includes('"token":"' + previousOwner.token + '"'));
    let auditLog = existingAudit;
    let workspaceValidation = null;
    if (journalQuarantine) {
      // Surface the post-quarantine workspace state immediately: a
      // quarantine can finalize a mixed state, and that must not stay
      // invisible until the next operation. Validation failure does
      // not block the audit record (the quarantine already happened);
      // it is recorded in the entry and returned to the caller.
      try {
        validateOrThrow(root, loadAll(root));
        workspaceValidation = { ok: true };
      } catch (e) {
        workspaceValidation = { ok: false, error: e.message };
      }
      auditLog = appendAuditEntry(auditLog, {
        recorded_at: nowIso(opts), actor, action: "journal_quarantined", target_id: ".ops-journal",
        detail: "reason=" + opts.reason
          + " confirm_process_stopped=self-declared"
          + (opts.forcePidAlive ? " force_pid_alive=yes" : "")
          + " quarantine_dir=.ops-quarantine"
          + " quarantined_files=" + journalQuarantine.files.join(",")
          + " workspace_validation=" + (workspaceValidation.ok ? "ok" : "failed")
          + (workspaceValidation.ok ? "" : " workspace_error=" + JSON.stringify(workspaceValidation.error))
          + " error=" + JSON.stringify(journalQuarantine.error)
      });
    }
    // A journal-only quarantine (no lock/gate/claim context) is fully
    // recorded by the journal_quarantined entry; lock_recovered is
    // appended only when a lock recovery actually took place.
    const lockRecoveryContext = resumed || gateExistedBefore || !!previousOwner
      || !!(opts._recoveryClaim && opts._recoveryClaim.resumedClaim);
    if (!alreadyRecorded && (lockRecoveryContext || !journalQuarantine)) {
      auditLog = appendAuditEntry(auditLog, {
        recorded_at: nowIso(opts), actor, action: "lock_recovered", target_id: ".ops.lock",
        detail: "reason=" + opts.reason
          + " confirm_process_stopped=self-declared"
          + " pid_alive_check=" + pidCheck
          + (opts.forcePidAlive ? " force_pid_alive=yes" : "")
          + (resumed ? " resumed_interrupted_recovery=yes previous_gate_owner=" + JSON.stringify(previousGateOwner) : "")
          + (gateOwnerUnreadable ? " gate_owner_unreadable=yes" : "")
          + (journalQuarantine ? " journal_quarantined=yes" : "")
          + (!previousOwner ? " previous_owner_unknown=yes" : "")
          + " previous_owner=" + JSON.stringify(previousOwner)
      });
    }
    atomicWriteFiles([{ file: auditFile, data: auditLog }], { journalFile: journalFileFor(root) });
    phase = "completed";
    completed = true;
    return { recovered: true, previous_owner: previousOwner, pid_alive_check: pidCheck, resumed_interrupted_recovery: resumed, journal_quarantined: journalQuarantine, workspace_validation: workspaceValidation };
  } catch (e) {
    // Gate release on failure is allowed only before the quarantine. After
    // it, any failure (crash or ordinary I/O error alike) keeps the gate so
    // normal operations stay refused until recover-lock is re-run and the
    // lock_recovered audit record is completed.
    if (phase === "gate_acquired" && !e.simulatedCrash) releaseLockFile(recoveryFile, gateToken);
    throw e;
  } finally {
    // The gate is released only after the audit update has completed.
    if (completed) releaseLockFile(recoveryFile, gateToken);
  }
}
function journalFileFor(root) { return path.join(baseDir(root), ".ops-journal"); }
// Transaction journal + recovery. Phases:
//   prepared   -> journal written, temps/backups being created; originals untouched
//   committing -> renames in progress; recovery rolls everything back
//   committed  -> all renames done; recovery only cleans up
// A process crash mid-rename therefore leaves a journal that recover()
// (run automatically at the start of the next operation, under lock)
// resolves to all-old or all-new. Guarantee scope: single filesystem;
// the Git commit is the final boundary for sharing the result.
function atomicWriteFiles(writes, opts = {}) {
  const journalFile = opts.journalFile || path.join(path.dirname(writes[0].file), ".ops-journal");
  // Fail-closed: never overwrite a pending transaction journal. An existing
  // journal means a previous transaction was interrupted and not yet
  // recovered; starting a new one would destroy its rollback information
  // and finalize a mixed state. Callers must run recoverJournal first
  // (normal operations do so under lock; recover-lock does so under
  // claim+gate).
  if (lstatOrNull(journalFile) || lstatOrNull(journalFile + ".prev")) {
    throw new Error("未解決のトランザクションjournalが存在します（fail-closed）。先にjournal復旧（recover / recover-lock）を実行してください: " + journalFile);
  }
  // Refuse symlink-redirected write targets (or journal path) before any
  // file is read or written: copying a symlinked target into its backup
  // would pull external content into the tree, and predictable tmp/backup
  // names must not be pre-planted symlinks either.
  const treeRoot = path.resolve(path.dirname(journalFile), "..");
  for (const f of [journalFile, ...writes.map((w) => w.file)]) {
    const err = symlinkEscapeError(treeRoot, f);
    if (err) throw new Error("原子的書き込みを拒否します（fail-closed）: " + err);
  }
  // Write targets are allowlisted to the SS-first workspace data files
  // ops actually writes. A crafted journal (or a direct atomicWriteFiles
  // call) must not overwrite arbitrary tree files (scripts, guides) or
  // delete the lock/gate/claim/journal/audit machinery itself.
  const seenFiles = new Set();
  for (const { file } of writes) {
    const err = journalEntryFileError(journalFile, file);
    if (err) throw new Error("原子的書き込みを拒否します（fail-closed）: " + err);
    const resolved = path.resolve(file);
    if (seenFiles.has(resolved)) throw new Error("原子的書き込みを拒否します（fail-closed）: 対象ファイルが重複しています: " + file);
    seenFiles.add(resolved);
  }
  // tmp/backup names carry a random suffix and are created with O_EXCL
  // below, so a pre-planted symlink at a predictable name cannot redirect
  // the write outside the tree.
  // Existing targets must be plain single-link regular files: copying a
  // FIFO would hang, and backing up a hardlink would import content
  // from outside the tree into the rollback path.
  for (const { file } of writes) {
    const err = regularFileError(file);
    if (err) throw new Error("原子的書き込みを拒否します（fail-closed）: " + err);
  }
  const suffix = process.pid + "-" + crypto.randomBytes(8).toString("hex");
  // backup_sha256 binds the journal to the exact pre-transaction bytes:
  // recovery refuses a backup whose content hash differs, so a backup
  // swapped (or hardlinked) after journal creation cannot smuggle
  // external content into the tree. backup/tmp dev+ino are recorded in
  // the committing journal (after creation) for the same reason.
  const entries = writes.map(({ file }) => {
    const existed = !!lstatOrNull(file);
    return {
      file,
      tmp: file + ".tmp-" + suffix,
      backup: file + ".bak-" + suffix,
      existed,
      backup_sha256: existed ? sha256File(file) : null,
      backup_dev: null, backup_ino: null, tmp_dev: null, tmp_ino: null
    };
  });
  // Journal updates are atomic (temp + fsync + rename), keeping the
  // previous journal as .prev so a crash mid-journal-update still leaves
  // a parseable journal (current or previous phase) for recovery.
  let journalTmp = null;
  const writeJournal = (phase) => {
    // Random suffix + O_EXCL: a pre-planted symlink at a predictable
    // journal tmp name must not redirect this write outside the tree.
    const tmp = journalFile + ".tmp-" + process.pid + "-" + crypto.randomBytes(8).toString("hex");
    journalTmp = tmp;
    const fd = fs.openSync(tmp, "wx");
    let tmpInode;
    try {
      fs.writeSync(fd, JSON.stringify({ phase, entries }, null, 2) + "\n");
      fs.fsyncSync(fd);
      const st = fs.fstatSync(fd, { bigint: true });
      tmpInode = { dev: String(st.dev), ino: String(st.ino) };
    } finally { fs.closeSync(fd); }
    if (opts.failDuringJournalWrite === phase) throw new Error("injected I/O error during journal write: " + phase);
    if (opts.onBeforeJournalRename) opts.onBeforeJournalRename(tmp, phase);
    // TOCTOU: the tmp we wrote must still be the same inode at rename
    // time; a swapped tmp must not become the journal.
    const nowTmp = devIno(tmp);
    if (nowTmp.dev !== tmpInode.dev || nowTmp.ino !== tmpInode.ino || regularFileError(tmp)) {
      throw new Error("journal tmpがrename直前に差し替えられています（fail-closed）: " + tmp);
    }
    if (fs.existsSync(journalFile)) fs.renameSync(journalFile, journalFile + ".prev");
    fs.renameSync(tmp, journalFile);
    try { const dfd = fs.openSync(path.dirname(journalFile), "r"); fs.fsyncSync(dfd); fs.closeSync(dfd); } catch (_) {}
  };
  const cleanup = () => {
    // Delete .prev BEFORE the journal itself. If the process dies after the
    // journal is gone but .prev (an older phase) and no backups remain,
    // recovery would fall back to .prev, assume phase=committing, and throw
    // forever on the missing backups — bricking every later operation.
    // Dying after .prev deletion instead leaves journal=committed, which
    // recovery simply cleans up.
    try { fs.unlinkSync(journalFile + ".prev"); } catch (_) {}
    if (opts.simulateCrashDuringCleanup === "after-prev") {
      const crash = new Error("simulated crash during cleanup after .prev deletion");
      crash.simulatedCrash = true;
      throw crash;
    }
    for (const e of entries) { for (const f of [e.tmp, e.backup]) { try { fs.unlinkSync(f); } catch (_) {} } }
    for (const f of [journalFile, journalTmp].filter(Boolean)) { try { fs.unlinkSync(f); } catch (_) {} }
  };
  try {
    for (const e of entries) fs.mkdirSync(path.dirname(e.file), { recursive: true });
    writeJournal("prepared");
    writes.forEach(({ data }, i) => {
      if (entries[i].existed) {
        fs.copyFileSync(entries[i].file, entries[i].backup, fs.constants.COPYFILE_EXCL);
        if (sha256File(entries[i].backup) !== entries[i].backup_sha256) {
          throw new Error("バックアップ内容がjournalのbackup_sha256と一致しません（対象が書き込み中に変化した可能性、fail-closed）: " + entries[i].file);
        }
        const b = devIno(entries[i].backup);
        entries[i].backup_dev = b.dev; entries[i].backup_ino = b.ino;
      }
      fs.writeFileSync(entries[i].tmp, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
      const t = devIno(entries[i].tmp);
      entries[i].tmp_dev = t.dev; entries[i].tmp_ino = t.ino;
    });
    writeJournal("committing");
    let renames = 0;
    for (const e of entries) {
      if (opts.onBeforeRename) opts.onBeforeRename(e);
      // TOCTOU: verify the tmp is still the inode recorded in the
      // committing journal right before renaming it into place. A tmp
      // swapped after the journal was written must not be committed;
      // throwing here rolls the whole transaction back to all-old.
      const nowTmp = devIno(e.tmp);
      if (e.tmp_ino !== null && (nowTmp.dev !== String(e.tmp_dev) || nowTmp.ino !== String(e.tmp_ino))) {
        throw new Error("tmpファイルがrename直前に差し替えられています（inode不一致、fail-closed）: " + e.tmp);
      }
      const tmpErr = regularFileError(e.tmp);
      if (tmpErr) throw new Error("tmpファイルが不正です（fail-closed）: " + tmpErr);
      fs.renameSync(e.tmp, e.file);
      renames++;
      if (opts.simulateCrashAfterRenames === renames) {
        const crash = new Error("simulated crash after " + renames + " renames");
        crash.simulatedCrash = true;
        throw crash;
      }
      if (opts.failAfterRenames === renames) throw new Error("injected I/O error after " + renames + " renames");
    }
    writeJournal("committed");
    cleanup();
  } catch (e) {
    if (e.simulatedCrash) throw e; // journal/backups remain for recover()
    recoverJournal(journalFile);
    throw e;
  }
}
const JOURNAL_PHASES = ["prepared", "committing", "committed", "rolled_back"];
// Real-path containment: a path string inside the tree is not enough —
// any symlink component below the tree root (the file itself or a parent
// directory) could redirect reads/writes outside the tree (e.g. a
// journal backup symlink making rollback copy external content in).
// Reject symlink components outright; also verify the nearest existing
// ancestor's realpath stays inside the tree's realpath.
function symlinkEscapeError(treeRoot, f) {
  const resolved = path.resolve(f);
  if (resolved !== treeRoot && !resolved.startsWith(treeRoot + path.sep)) {
    return "パスが作業ツリー外です: " + f;
  }
  const rel = path.relative(treeRoot, resolved);
  let cur = treeRoot;
  for (const seg of rel.split(path.sep).filter(Boolean)) {
    cur = path.join(cur, seg);
    let st;
    try { st = fs.lstatSync(cur); } catch (_) { break; } // does not exist yet
    if (st.isSymbolicLink()) return "symlink経由のパスは拒否されます（ツリー外参照防止）: " + cur;
  }
  // Nearest existing ancestor realpath containment (covers symlinked
  // ancestors above/at the tree root itself being resolved consistently).
  let ancestor = resolved;
  while (!fs.existsSync(ancestor) && ancestor !== path.dirname(ancestor)) ancestor = path.dirname(ancestor);
  try {
    const realTree = fs.realpathSync(treeRoot);
    const realAncestor = fs.realpathSync(ancestor);
    if (realAncestor !== realTree && !realAncestor.startsWith(realTree + path.sep)) {
      return "実パスが作業ツリー外です: " + f;
    }
  } catch (_) { /* tree root may not exist in shape-only validation */ }
  return null;
}
function validateJournalShape(journal, journalFile) {
  // Fail-closed schema check: an unknown phase (e.g. one corrupted byte),
  // missing entries, or paths escaping the working tree must never be
  // treated as "nothing to recover" — that would silently finalize a
  // mixed state. Returns an error string or null.
  if (!journal || typeof journal !== "object" || Array.isArray(journal)) return "journalがobjectではありません";
  if (!JOURNAL_PHASES.includes(journal.phase)) return "journal phaseが不正です: " + journal.phase;
  if (!Array.isArray(journal.entries) || journal.entries.length === 0) return "journal entriesが欠落/空です";
  const treeRoot = path.resolve(path.dirname(journalFile), "..");
  const seen = new Set();
  for (const e of journal.entries) {
    if (!e || typeof e.file !== "string" || typeof e.tmp !== "string" || typeof e.backup !== "string"
        || typeof e.existed !== "boolean") return "journal entryの形式が不正です: " + JSON.stringify(e);
    // Backup content is hash-bound at journal creation. A journal
    // without the binding (or with a binding inconsistent with
    // `existed`) is not a journal ops could have written: refuse it
    // rather than trusting whatever bytes sit at the backup path.
    if (e.existed && !/^[0-9a-f]{64}$/.test(e.backup_sha256 || "")) {
      return "journal entryのbackup_sha256が欠落/不正です（hash束縛なしjournalは拒否）: " + JSON.stringify(e);
    }
    if (!e.existed && e.backup_sha256 !== null) {
      return "journal entryのbackup_sha256はexisted=falseではnullでなければなりません: " + JSON.stringify(e);
    }
    for (const k of ["backup_dev", "backup_ino", "tmp_dev", "tmp_ino"]) {
      if (e[k] !== undefined && e[k] !== null && !/^\d+$/.test(String(e[k]))) {
        return "journal entryの" + k + "が不正です: " + JSON.stringify(e);
      }
    }
    for (const f of [e.file, e.tmp, e.backup]) {
      const err = symlinkEscapeError(treeRoot, f);
      if (err) return "journal entryの" + err;
      // File-kind check: an existing target/tmp/backup must be a plain
      // single-link regular file. FIFO/device/socket entries would hang
      // or misbehave on copy; a hardlink (nlink > 1) can point at
      // content outside the tree while passing every symlink check.
      const typeErr = regularFileError(f);
      if (typeErr) return "journal entryの" + typeErr;
    }
    const fileErr = journalEntryFileError(journalFile, e.file);
    if (fileErr) return "journal entryの" + fileErr;
    // state.json / audit_log.json always exist in a workspace (loadAll
    // refuses without them); an entry claiming they did not exist would
    // make rollback DELETE them. Refuse that shape.
    const relFile = path.relative(path.dirname(path.resolve(journalFile)), path.resolve(e.file));
    if ((relFile === "state.json" || relFile === "audit_log.json") && e.existed !== true) {
      return "journal entryのstate.json/audit_log.jsonはexisted=trueでなければなりません（削除細工防止）: " + JSON.stringify(e);
    }
    // Compare NORMALIZED paths: a raw startsWith check is bypassed by
    // "state.json.tmp-/../audit_log.json", whose resolved path is a
    // different file that rollback/cleanup would delete or reuse.
    for (const [kind, p] of [["tmp", e.tmp], ["backup", e.backup]]) {
      const marker = kind === "tmp" ? ".tmp-" : ".bak-";
      const resolvedFile = path.resolve(e.file);
      const resolved = path.resolve(p);
      const rest = resolved.startsWith(resolvedFile + marker)
        ? resolved.slice(resolvedFile.length + marker.length) : null;
      if (!rest || !/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(rest)
          || path.dirname(resolved) !== path.dirname(resolvedFile)) {
        return "journal entryのtmp/backupがfileに対応していません（正規化後照合）: " + JSON.stringify(e);
      }
    }
    for (const f of [e.file, e.tmp, e.backup]) {
      const resolved = path.resolve(f);
      if (seen.has(resolved)) return "journal entryのパスが重複しています: " + f;
      seen.add(resolved);
    }
  }
  return null;
}
// Allowlist for journal entry / atomic-write target files, relative to
// the journal's directory (the ss-first workspace): only the data files
// ops actually writes. Lock/gate/claim/journal files and anything else
// in the tree (scripts, guides, records) are refused, so a crafted
// journal cannot overwrite or delete them during rollback/cleanup.
function journalEntryFileError(journalFile, file) {
  const base = path.dirname(path.resolve(journalFile));
  const rel = path.relative(base, path.resolve(file));
  const segs = rel.split(path.sep);
  const nameOk = (n) => typeof n === "string" && n.endsWith(".json") && !n.startsWith(".") && n.length > 5;
  if (segs.length === 1 && (segs[0] === "state.json" || segs[0] === "audit_log.json")) return null;
  // evaluations/*.json is deliberately NOT allowlisted: ops never
  // writes evaluation records, so a journal entry targeting one (e.g.
  // existed=false, which rollback would turn into a deletion) can only
  // be crafted. Evaluation records are placed manually, outside ops.
  if (segs.length === 2 && ["cards", "episodes", "ledger"].includes(segs[0]) && nameOk(segs[1])) return null;
  return "対象ファイルがSS-firstワークスペースの許可リスト外です: " + file;
}
function writeJournalAtomic(journalFile, journal) {
  const tmp = journalFile + ".tmp-" + process.pid + "-" + crypto.randomBytes(6).toString("hex");
  const fd = fs.openSync(tmp, "wx");
  let tmpInode;
  try {
    fs.writeSync(fd, JSON.stringify(journal, null, 2) + "\n"); fs.fsyncSync(fd);
    const st = fs.fstatSync(fd, { bigint: true });
    tmpInode = { dev: String(st.dev), ino: String(st.ino) };
  } finally { fs.closeSync(fd); }
  const nowTmp = devIno(tmp);
  if (nowTmp.dev !== tmpInode.dev || nowTmp.ino !== tmpInode.ino || regularFileError(tmp)) {
    throw new Error("journal tmpがrename直前に差し替えられています（fail-closed）: " + tmp);
  }
  if (fs.existsSync(journalFile)) fs.renameSync(journalFile, journalFile + ".prev");
  fs.renameSync(tmp, journalFile);
  fsyncDir(path.dirname(journalFile));
}
// Errors that mean "this journal can never be recovered as-is" (as
// opposed to a transient I/O failure mid-rollback). Only these are
// eligible for the explicit quarantine path in recover-lock.
function brokenJournalError(message) {
  const e = new Error(message);
  e.brokenJournal = true;
  return e;
}
function recoverJournal(journalFile, opts = {}) {
  // The journal files themselves must be plain single-link regular
  // files: following a symlink (including a dangling one, which
  // existsSync reports as absent) would let external content dictate
  // rollback targets, reading a FIFO would hang, and a hardlink could
  // alias a file outside the tree. Normal operations stay fail-closed
  // on any of these; the explicit recover-broken-journal path
  // (recover-lock --quarantine-broken-journal) is the sanctioned way
  // out, with reason + audit record.
  for (const f of [journalFile, journalFile + ".prev"]) {
    const err = regularFileError(f);
    if (err) throw brokenJournalError("トランザクションjournalが不正です（fail-closed、手動確認またはrecover-broken-journalが必要）: " + err);
  }
  const candidates = [journalFile, journalFile + ".prev"];
  if (!candidates.some((f) => lstatOrNull(f))) {
    const dir = path.dirname(journalFile);
    if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (f.startsWith(path.basename(journalFile) + ".tmp-")) { try { fs.unlinkSync(path.join(dir, f)); } catch (_) {} }
    return { recovered: false };
  }
  let journal = null, usedPrev = false, shapeError = null;
  for (const f of candidates) {
    if (!lstatOrNull(f)) continue;
    let parsed = null;
    try { parsed = JSON.parse(fs.readFileSync(f, "utf8")); } catch (_) { continue; }
    const err = validateJournalShape(parsed, journalFile);
    if (err) { shapeError = err; continue; }
    journal = parsed; usedPrev = f.endsWith(".prev"); break;
  }
  if (!journal) {
    throw brokenJournalError("トランザクションjournalが破損/不正であり復旧できません（fail-closed、手動確認またはrecover-broken-journalが必要）"
      + (shapeError ? ": " + shapeError : "") + ": " + journalFile);
  }
  const entries = journal.entries;
  if (usedPrev) {
    // Current phase uncertain (crash during journal update): roll back to
    // all-old, unless this is the legacy cleanup shape (journal gone,
    // only .prev, backups/tmp gone) which is only reachable post-commit.
    journal = { ...journal, phase: "committing" };
    if (!lstatOrNull(journalFile)
        && entries.every((e) => !lstatOrNull(e.backup) && !lstatOrNull(e.tmp) && (!e.existed || lstatOrNull(e.file)))) {
      journal.phase = "committed";
    }
  }
  if (journal.phase === "committing") {
    // Precheck every backup before touching any file, so a missing or
    // substituted backup cannot leave a half-rolled-back tree. The
    // backup must hash to the journal's backup_sha256 and, when the
    // committing journal recorded it, still be the same inode: a
    // backup replaced after journal creation (copy, hardlink to an
    // external file, ...) is refused before anything is restored.
    for (const e of entries) {
      if (!e.existed) continue;
      if (!lstatOrNull(e.backup)) throw brokenJournalError("復旧用バックアップがありません: " + e.backup);
      if (sha256File(e.backup) !== e.backup_sha256) {
        throw brokenJournalError("復旧用バックアップの内容がjournalのbackup_sha256と一致しません（差し替え検出、fail-closed）: " + e.backup);
      }
      if (e.backup_ino !== undefined && e.backup_ino !== null) {
        const now = devIno(e.backup);
        if (now.dev !== String(e.backup_dev) || now.ino !== String(e.backup_ino)) {
          throw brokenJournalError("復旧用バックアップのinodeがjournal記録と一致しません（差し替え検出、fail-closed）: " + e.backup);
        }
      }
    }
    for (const e of entries) {
      if (e.existed) {
        // Restore via temp + rename, never in-place truncation: if the
        // target name was meanwhile hardlinked outside the tree,
        // copyFileSync onto it would write backup bytes into the
        // external file. Rename replaces only the tree-side name.
        const restoreTmp = e.file + ".tmp-restore-" + process.pid + "-" + crypto.randomBytes(6).toString("hex");
        fs.copyFileSync(e.backup, restoreTmp, fs.constants.COPYFILE_EXCL);
        fs.renameSync(restoreTmp, e.file);
      } else if (lstatOrNull(e.file)) fs.unlinkSync(e.file);
    }
    // Record rolled_back BEFORE cleanup deletions. Crashing during
    // cleanup then leaves journal=rolled_back (originals already all-old;
    // recovery just cleans up) instead of journal=committing with backups
    // deleted, which used to brick every later recovery. Crashing during
    // this phase update leaves .prev=committing with backups intact, so
    // the rollback simply re-runs idempotently.
    writeJournalAtomic(journalFile, { phase: "rolled_back", entries });
    journal = { phase: "rolled_back", entries };
    if (opts.simulateCrashDuringRecoveryCleanup) {
      const crash = new Error("simulated crash during recovery cleanup");
      crash.simulatedCrash = true;
      throw crash;
    }
  }
  // prepared: originals untouched. committed/rolled_back: final contents
  // already in place; cleanup only. .prev first (see atomicWriteFiles).
  try { fs.unlinkSync(journalFile + ".prev"); } catch (_) {}
  for (const e of entries) { for (const f of [e.tmp, e.backup]) { try { fs.unlinkSync(f); } catch (_) {} } }
  try { fs.unlinkSync(journalFile); } catch (_) {}
  const dir = path.dirname(journalFile);
  if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (f.startsWith(path.basename(journalFile) + ".tmp-")) { try { fs.unlinkSync(path.join(dir, f)); } catch (_) {} }
  // Orphaned ops temp/backup names (e.g. a restore temp from a crash
  // mid-rollback) would otherwise surface as unknown files and brick
  // loadAll. They are ops artifacts by naming convention and recovery
  // runs under lock/gate, so sweep them from the entry directories.
  const entryDirs = new Set(entries.map((e) => path.dirname(path.resolve(e.file))));
  for (const d of entryDirs) {
    let names = [];
    try { names = fs.readdirSync(d); } catch (_) { continue; }
    for (const f of names) {
      if (/\.json\.(tmp|bak)-[A-Za-z0-9][A-Za-z0-9-]*$/.test(f)) {
        try { fs.unlinkSync(path.join(d, f)); } catch (_) {}
      }
    }
  }
  return { recovered: true, phase: journal.phase };
}
// Explicit escape hatch for a journal that can never recover (dangling
// symlink, FIFO, corrupt shape, missing/substituted backup). Called
// only from recover-lock with quarantineBrokenJournal, i.e. under
// claim+gate, with reason + stopped-confirmation, after the lock owner
// was confirmed not alive. The journal and its tmp/backup artifacts
// are renamed (never followed, never deleted) into .ops-quarantine/
// for manual inspection; the caller records the decision in the audit
// log before releasing the gate. Entry artifacts are moved first and
// the journal last, so a crash mid-quarantine leaves the journal in
// place (still fail-closed) and re-running completes the quarantine.
function quarantineBrokenJournal(root, cause) {
  const base = baseDir(root);
  const journalFile = journalFileFor(root);
  const qdir = path.join(base, ".ops-quarantine");
  const qstat = lstatOrNull(qdir);
  if (qstat && (qstat.isSymbolicLink() || !qstat.isDirectory())) {
    throw new Error("隔離先 .ops-quarantine が通常ディレクトリではありません（fail-closed）: " + qdir);
  }
  // Pre-validate every directory the orphan sweep will read BEFORE
  // moving anything: if e.g. ss-first/cards is a symlink to a directory
  // outside the tree, readdir+rename through it would move external
  // *.json.tmp-* files into the quarantine. A symlinked/non-directory
  // sweep target (or a realpath escaping the workspace) refuses the
  // whole quarantine, fail-closed, with nothing moved.
  const sweepDirs = [base, path.join(base, "cards"), path.join(base, "episodes"), path.join(base, "ledger")];
  const realBase = (() => { try { return fs.realpathSync(base); } catch (_) { return path.resolve(base); } })();
  for (const d of sweepDirs) {
    const st = lstatOrNull(d);
    if (!st) continue;
    if (st.isSymbolicLink() || !st.isDirectory()) {
      throw new Error("journal隔離のsweep対象が通常ディレクトリではありません（fail-closed、何も隔離していません）: " + d);
    }
    let real;
    try { real = fs.realpathSync(d); } catch (_) { real = path.resolve(d); }
    if (real !== realBase && !real.startsWith(realBase + path.sep)) {
      throw new Error("journal隔離のsweep対象の実パスがワークスペース外です（fail-closed、何も隔離していません）: " + d);
    }
  }
  fs.mkdirSync(qdir, { recursive: true });
  const stamp = process.pid + "-" + crypto.randomBytes(6).toString("hex");
  const moved = [];
  const move = (file) => {
    if (!lstatOrNull(file)) return;
    // Defense in depth: the file's parent must be a real directory
    // inside the workspace (referenced artifacts already passed
    // symlinkEscapeError, orphan sweep dirs were pre-validated).
    const parent = path.dirname(path.resolve(file));
    const pst = lstatOrNull(parent);
    if (!pst || pst.isSymbolicLink() || !pst.isDirectory()) return;
    const rel = path.relative(base, path.resolve(file));
    const name = rel.split(path.sep).join("__") + ".quarantined-" + stamp;
    fs.renameSync(file, path.join(qdir, name));
    moved.push(name);
  };
  // Referenced tmp/backup artifacts, but only ones that pass the same
  // allowlist/normalization checks recovery would apply — a crafted
  // journal must not turn quarantine into an arbitrary-file mover.
  const treeRoot = path.resolve(base, "..");
  for (const f of [journalFile, journalFile + ".prev"]) {
    if (regularFileError(f)) continue;
    let parsed = null;
    try { parsed = JSON.parse(fs.readFileSync(f, "utf8")); } catch (_) { continue; }
    for (const e of (parsed && Array.isArray(parsed.entries)) ? parsed.entries : []) {
      if (!e || typeof e.file !== "string" || journalEntryFileError(journalFile, e.file)) continue;
      for (const [kind, p] of [["tmp", e.tmp], ["backup", e.backup]]) {
        if (typeof p !== "string") continue;
        const marker = kind === "tmp" ? ".tmp-" : ".bak-";
        const resolvedFile = path.resolve(e.file);
        const resolved = path.resolve(p);
        const rest = resolved.startsWith(resolvedFile + marker)
          ? resolved.slice(resolvedFile.length + marker.length) : null;
        if (!rest || !/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(rest)
            || path.dirname(resolved) !== path.dirname(resolvedFile)) continue;
        if (symlinkEscapeError(treeRoot, resolved)) continue;
        move(resolved);
      }
    }
  }
  // Orphaned ops artifacts whose journal is unreadable (e.g. dangling
  // symlink): sweep the naming-convention leftovers so loadAll does
  // not brick on unknown files after quarantine.
  for (const d of sweepDirs) {
    let names = [];
    try { names = fs.readdirSync(d); } catch (_) { continue; }
    for (const f of names) {
      if (/\.json\.(tmp|bak)-[A-Za-z0-9][A-Za-z0-9-]*$/.test(f) || f.startsWith(".ops-journal.tmp-")) {
        move(path.join(d, f));
      }
    }
  }
  move(journalFile + ".prev");
  move(journalFile);
  fsyncDir(qdir);
  fsyncDir(base);
  return { files: moved, error: cause && cause.message ? cause.message : String(cause) };
}
function recoverWorkspace(root) { return recoverJournal(journalFileFor(root)); }
function validateOrThrow(root, ws) {
  const ctx = characterContext(root);
  const result = validateWorkspace({
    cards: ws.cards.map((x) => x.data),
    episodes: ws.episodes.map((x) => x.data),
    ledgers: ws.ledgers.map((x) => x.data),
    state: ws.state, auditLog: ws.auditLog, ...ctx
  });
  if (result.errors.length) throw new Error("SS-first検証エラー:\n- " + result.errors.join("\n- "));
  return result;
}
function commit(root, ws, writes, auditFields) {
  ws.auditLog = appendAuditEntry(ws.auditLog, auditFields);
  validateOrThrow(root, ws);
  atomicWriteFiles([...writes, { file: ws.stateFile, data: ws.state }, { file: ws.auditFile, data: ws.auditLog }], { journalFile: journalFileFor(root) });
}
const TARGETED_ACTIONS = ["issue-card", "register-episode"];
function reserveKey(ws, key, action, opts, targetId) {
  if (!key) throw new Error("idempotency_keyが必須です。");
  if (!targetId) throw new Error("idempotency_keyの実行には対象（target_id）が必須です: " + action);
  ws.state.idempotency_reservations = ws.state.idempotency_reservations || [];
  const existing = ws.state.idempotency_reservations.find((r) => r.key === key);
  if (existing) {
    if ((existing.status || "reserved") === "consumed") throw new Error("idempotency_keyは既に消費済みです（二重実行防止）: " + key + " (" + existing.action + ")");
    // A prior reserve() is consumed by the matching operation only.
    if (existing.action !== action) throw new Error("idempotency_keyは別action用に予約されています（流用拒否）: " + key + " reserved=" + existing.action + " actual=" + action);
    if (!existing.target_id || !targetId) throw new Error("idempotency_keyの予約・実行には対象（target_id）が必須です（対象未指定の流用防止）: " + key);
    if (existing.target_id !== targetId) throw new Error("idempotency_keyは別対象用に予約されています（流用拒否）: " + key + " reserved=" + existing.target_id + " actual=" + targetId);
    existing.status = "consumed";
    existing.consumed_at = nowIso(opts);
    if (targetId) existing.target_id = targetId;
    return existing;
  }
  const usedInRecords = [...ws.cards, ...ws.episodes].some((x) => x.data.idempotency_key === key);
  if (usedInRecords) throw new Error("idempotency_keyは既存レコードで使用済みです: " + key);
  const entry = { key, action, target_id: targetId, actor: requireActor(opts), reserved_at: nowIso(opts), status: "consumed", consumed_at: nowIso(opts) };
  ws.state.idempotency_reservations.push(entry);
  return entry;
}
function findCard(ws, cardId) {
  const found = ws.cards.find((x) => x.data.card_id === cardId);
  if (!found) throw new Error("カードが見つかりません: " + cardId);
  return found;
}
function findEpisode(ws, episodeId) {
  const found = ws.episodes.find((x) => x.data.episode_id === episodeId);
  if (!found) throw new Error("エピソードが見つかりません: " + episodeId);
  return found;
}
function findLedger(ws, episodeId) {
  const found = ws.ledgers.find((x) => x.data.episode_id === episodeId);
  if (!found) throw new Error("台帳が見つかりません: " + episodeId);
  return found;
}
function transition(table, from, to, label) {
  if (!canTransition(table, from, to)) throw new Error(label + ": 状態遷移 " + from + " -> " + to + " は許可されません。");
}

function reserve(root, key, action, opts = {}) {
  const ws = loadAll(root);
  if (!key || !action) throw new Error("reserveにはkeyとactionが必須です。");
  if (!TARGETED_ACTIONS.includes(action)) throw new Error("reserveできるactionは " + TARGETED_ACTIONS.join("/") + " のみです: " + action);
  if (!opts.targetId) throw new Error("reserveには対象（targetId）が必須です（対象未指定予約は流用検出できないため拒否）: " + action);
  ws.state.idempotency_reservations = ws.state.idempotency_reservations || [];
  if (ws.state.idempotency_reservations.some((r) => r.key === key)) throw new Error("idempotency_keyは既に予約済みです（二重実行防止）: " + key);
  if ([...ws.cards, ...ws.episodes].some((x) => x.data.idempotency_key === key)) throw new Error("idempotency_keyは既存レコードで使用済みです: " + key);
  ws.state.idempotency_reservations.push({ key, action, target_id: opts.targetId, actor: requireActor(opts), reserved_at: nowIso(opts), status: "reserved" });
  commit(root, ws, [], { recorded_at: nowIso(opts), actor: requireActor(opts), action: "idempotency_reserved", target_id: key, detail: action });
  return { reserved: key };
}
function issueCard(root, card, opts = {}) {
  const ws = loadAll(root);
  reserveKey(ws, card.idempotency_key, "issue-card", opts, card.card_id);
  card.status = "ready";
  card.assigned_author_ai = null;
  const file = path.join(ws.base, "cards", card.card_id + ".json");
  if (fs.existsSync(file)) throw new Error("カードファイルが既に存在します: " + card.card_id);
  ws.cards.push({ file, data: card });
  commit(root, ws, [{ file, data: card }], { recorded_at: nowIso(opts), actor: requireActor(opts), action: "card_issued", target_id: card.card_id, detail: card.location + " / " + card.activity });
  return card;
}
function assignCard(root, cardId, authorAi, opts = {}) {
  const ws = loadAll(root);
  if (!AUTHOR_AIS.includes(authorAi)) throw new Error("author_aiが不正です: " + authorAi);
  const entry = findCard(ws, cardId);
  transition(CARD_TRANSITIONS, entry.data.status, "assigned", "card " + cardId);
  const nextAuthor = ws.state.author_rotation && ws.state.author_rotation.next_author_ai;
  if (!nextAuthor || !AUTHOR_AIS.includes(nextAuthor)) throw new Error("state.author_rotation.next_author_aiが欠落/不正です。作者交代制約を検証できないため割当を拒否します（fail-closed）。");
  let detail = "author=" + authorAi;
  if (authorAi !== nextAuthor) {
    if (!opts.exceptionReason || !String(opts.exceptionReason).trim()) {
      throw new Error("作者交代違反: 次作者は " + nextAuthor + " です。" + authorAi + " への割当には例外理由（exceptionReason）が必須です。");
    }
    detail += " / rotation_exception=yes next_author_ai=" + nextAuthor
      + " assigned_author_ai=" + authorAi + " reason=" + opts.exceptionReason;
  }
  entry.data.status = "assigned";
  entry.data.assigned_author_ai = authorAi;
  commit(root, ws, [{ file: entry.file, data: entry.data }], { recorded_at: nowIso(opts), actor: requireActor(opts), action: "card_assigned", target_id: cardId, detail });
  return entry.data;
}
function registerEpisode(root, episode, ledger, opts = {}) {
  const ws = loadAll(root);
  validateOrThrow(root, ws); // never wash a pre-existing inconsistency
  if (requireActor(opts) !== episode.author_ai) throw new Error("register-episodeのactorはauthor_ai本人である必要があります: actor=" + opts.actor + " author_ai=" + episode.author_ai);
  if (episode.review && episode.review.status !== "not_reviewed") throw new Error("登録時点でreviewが事前埋め込みされています（peer_approved等の保持は不可）: " + episode.review.status);
  if (episode.canonical_status && episode.canonical_status !== "experimental_noncanonical") throw new Error("登録直後のEpisodeはexperimental_noncanonicalである必要があります。");
  if (ledger && ledger.approval) throw new Error("登録時点で台帳にapprovalが事前埋め込みされています。");
  reserveKey(ws, episode.idempotency_key, "register-episode", opts, episode.episode_id);
  const card = findCard(ws, episode.story_card_id);
  if (card.data.assigned_author_ai !== episode.author_ai) throw new Error("author_aiがカードのassigned_author_aiと一致しません。");
  transition(CARD_TRANSITIONS, card.data.status, "draft", "card " + card.data.card_id);
  episode.status = "draft";
  episode.canonical_status = "experimental_noncanonical";
  episode.version = episode.version || 1;
  episode.content_hash = computeEpisodeHash(episode);
  episode.review = episode.review || { status: "not_reviewed", declared_review_kind: null, reviewer_ai: null, decision: null, notes: "", reviewed_at: null, reviewed_version: null, reviewed_episode_hash: null, reviewed_ledger_hash: null, evidence: null };
  if (!ledger || ledger.episode_id !== episode.episode_id) throw new Error("対応する台帳が必須です（episode_id一致）。");
  ledger.canonical_status = ledger.canonical_status || "experimental_noncanonical";
  if (ledger.canonical_status !== "experimental_noncanonical") throw new Error("登録直後の台帳はexperimental_noncanonicalである必要があります。candidate化はPeer承認後。");
  const epFile = path.join(ws.base, "episodes", episode.episode_id + ".json");
  const ledgerFile = path.join(ws.base, "ledger", ledger.ledger_id + ".json");
  if (fs.existsSync(epFile) || fs.existsSync(ledgerFile)) throw new Error("エピソード/台帳ファイルが既に存在します。");
  card.data.status = "draft";
  ws.episodes.push({ file: epFile, data: episode });
  ws.ledgers.push({ file: ledgerFile, data: ledger });
  commit(root, ws, [{ file: card.file, data: card.data }, { file: epFile, data: episode }, { file: ledgerFile, data: ledger }],
    { recorded_at: nowIso(opts), actor: requireActor(opts), action: "episode_registered", target_id: episode.episode_id, detail: episode.title });
  return episode;
}
function submitForReview(root, episodeId, opts = {}) {
  const ws = loadAll(root);
  const ep = findEpisode(ws, episodeId);
  const card = findCard(ws, ep.data.story_card_id);
  transition(EPISODE_TRANSITIONS, ep.data.status, "peer_review", "episode " + episodeId);
  transition(CARD_TRANSITIONS, card.data.status, "peer_review", "card " + card.data.card_id);
  ep.data.status = "peer_review";
  ep.data.updated_at = nowIso(opts);
  card.data.status = "peer_review";
  commit(root, ws, [{ file: ep.file, data: ep.data }, { file: card.file, data: card.data }],
    { recorded_at: nowIso(opts), actor: requireActor(opts), action: "episode_submitted_for_review", target_id: episodeId, detail: "version=" + ep.data.version });
  return ep.data;
}
function recordReview(root, episodeId, review, opts = {}) {
  const ws = loadAll(root);
  validateOrThrow(root, ws);
  if (requireActor(opts) !== review.reviewer_ai) throw new Error("record-reviewのactorはreviewer_ai本人である必要があります（他AI名義のレビュー登録は拒否）: actor=" + opts.actor + " reviewer_ai=" + review.reviewer_ai);
  const ep = findEpisode(ws, episodeId);
  const card = findCard(ws, ep.data.story_card_id);
  const ledger = findLedger(ws, episodeId);
  if (ep.data.status !== "peer_review") throw new Error("レビュー登録はpeer_review状態でのみ可能です: " + ep.data.status);
  if (!AUTHOR_AIS.includes(review.reviewer_ai)) throw new Error("reviewer_aiが不正です: " + review.reviewer_ai);
  if (!["approve", "request_changes"].includes(review.decision)) throw new Error("decisionはapprove/request_changesである必要があります。");
  const evidenceErrors = validateEvidence(review.evidence, "review.evidence", "peer");
  if (!review.evidence || evidenceErrors.length) {
    throw new Error("Peerレビューには形式の正しい外部証跡 evidence {source, reference} が必須です（reviewer_ai文字列は自己申告であり実AI認証ではないため）: " + evidenceErrors.join(" / "));
  }
  const isPeer = review.reviewer_ai !== ep.data.author_ai;
  const at = nowIso(opts);
  ep.data.review = {
    status: isPeer ? (review.decision === "approve" ? "peer_approved" : "peer_changes_requested") : "self_reviewed",
    declared_review_kind: isPeer ? "peer" : "self",
    reviewer_ai: review.reviewer_ai,
    decision: review.decision,
    notes: review.notes || "",
    reviewed_at: at,
    reviewed_version: ep.data.version,
    reviewed_episode_hash: ep.data.content_hash,
    reviewed_ledger_hash: computeLedgerHash(ledger.data),
    evidence: { source: review.evidence.source, reference: review.evidence.reference, recorded_at: review.evidence.recorded_at || at }
  };
  ep.data.updated_at = at;
  const writes = [{ file: ep.file, data: ep.data }];
  let detail = "reviewer=" + review.reviewer_ai + " decision=" + review.decision + " evidence=" + normalizeEvidenceReference(review.evidence.reference) + " episode_hash=" + ep.data.content_hash;
  if (isPeer && review.decision === "approve") {
    transition(EPISODE_TRANSITIONS, ep.data.status, "approved", "episode " + episodeId);
    transition(CARD_TRANSITIONS, card.data.status, "approved", "card " + card.data.card_id);
    ep.data.status = "approved";
    card.data.status = "approved";
    writes.push({ file: card.file, data: card.data });
    // Author rotation: next episode goes to the other AI.
    const authors = (ws.state.author_rotation && ws.state.author_rotation.authors) || AUTHOR_AIS;
    const next = authors.find((a) => a !== ep.data.author_ai) || ep.data.author_ai;
    ws.state.author_rotation = ws.state.author_rotation || { authors: AUTHOR_AIS };
    ws.state.author_rotation.next_author_ai = next;
    ws.state.updated_at = at;
    detail += " / next_author_ai=" + next;
  } else if (isPeer && review.decision === "request_changes") {
    transition(EPISODE_TRANSITIONS, ep.data.status, "revision_requested", "episode " + episodeId);
    transition(CARD_TRANSITIONS, card.data.status, "revision_requested", "card " + card.data.card_id);
    ep.data.status = "revision_requested";
    card.data.status = "revision_requested";
    writes.push({ file: card.file, data: card.data });
  }
  commit(root, ws, writes, { recorded_at: at, actor: requireActor(opts), action: "review_recorded", target_id: episodeId, detail });
  return ep.data;
}
function reviseEpisode(root, episodeId, episode, ledger, opts = {}) {
  const ws = loadAll(root);
  const ep = findEpisode(ws, episodeId);
  const card = findCard(ws, ep.data.story_card_id);
  const led = findLedger(ws, episodeId);
  transition(EPISODE_TRANSITIONS, ep.data.status, "draft", "episode " + episodeId);
  transition(CARD_TRANSITIONS, card.data.status, "draft", "card " + card.data.card_id);
  episode.episode_id = episodeId;
  episode.idempotency_key = ep.data.idempotency_key;
  episode.story_card_id = ep.data.story_card_id;
  episode.author_ai = ep.data.author_ai;
  episode.status = "draft";
  episode.canonical_status = "experimental_noncanonical";
  episode.version = ep.data.version + 1;
  episode.content_hash = computeEpisodeHash(episode);
  episode.review = { status: "not_reviewed", declared_review_kind: null, reviewer_ai: null, decision: null, notes: "", reviewed_at: null, reviewed_version: null, reviewed_episode_hash: null, reviewed_ledger_hash: null, evidence: null };
  episode.created_at = ep.data.created_at;
  episode.updated_at = nowIso(opts);
  if (!ledger || ledger.episode_id !== episodeId) throw new Error("対応する台帳が必須です。");
  ledger.ledger_id = led.data.ledger_id;
  ledger.canonical_status = "experimental_noncanonical";
  ledger.approval = null;
  ep.data = episode;
  led.data = ledger;
  card.data.status = "draft";
  commit(root, ws, [{ file: ep.file, data: episode }, { file: led.file, data: ledger }, { file: card.file, data: card.data }],
    { recorded_at: nowIso(opts), actor: requireActor(opts), action: "episode_revised", target_id: episodeId, detail: "version=" + episode.version });
  return episode;
}
function setLedgerCandidate(root, episodeId, opts = {}) {
  const ws = loadAll(root);
  validateOrThrow(root, ws);
  const ep = findEpisode(ws, episodeId);
  const led = findLedger(ws, episodeId);
  if (ep.data.canonical_status !== led.data.canonical_status || led.data.approval) {
    throw new Error("遷移前状態が不整合です（episode/台帳canonical_status不一致、またはapproval事前埋め込み）。直接編集の不整合をcandidate化で洗浄しません。approved/rejectedからの再候補化は人間の明示的な再審査手順が必要です。");
  }
  if (!(ep.data.status === "approved" && ep.data.review.status === "peer_approved" && ep.data.review.decision === "approve")) {
    throw new Error("candidate化にはEpisodeのapproved + peer_approved（decision=approve）が必要です。");
  }
  // Only experimental_noncanonical -> candidate. A human-approved/rejected
  // ledger must never be silently re-candidated by an AI operation;
  // re-examination requires an explicit human re-review procedure
  // (not implemented; see design doc section 21).
  if (led.data.canonical_status !== "experimental_noncanonical") {
    throw new Error("candidate化はexperimental_noncanonical状態の台帳に対してのみ可能です（現在: " + led.data.canonical_status + "）。approved/rejectedからの再候補化は人間の明示的な再審査手順が必要です。");
  }
  led.data.canonical_status = "candidate";
  ep.data.canonical_status = "candidate";
  commit(root, ws, [{ file: led.file, data: led.data }, { file: ep.file, data: ep.data }],
    { recorded_at: nowIso(opts), actor: requireActor(opts), action: "ledger_candidate", target_id: led.data.ledger_id, detail: episodeId });
  return led.data;
}
function approveLedger(root, episodeId, approval, opts = {}) {
  const ws = loadAll(root);
  validateOrThrow(root, ws);
  const ep = findEpisode(ws, episodeId);
  const led = findLedger(ws, episodeId);
  if (ep.data.canonical_status !== "candidate" || led.data.approval
      || !(ep.data.status === "approved" && ep.data.review.status === "peer_approved" && ep.data.review.decision === "approve")) {
    throw new Error("遷移前状態がcandidate（Episode/台帳一致・Peer承認済み・approvalなし）ではありません。直接編集の不整合を承認で洗浄しません。");
  }
  if (!approval || approval.approver_type !== "human" || !approval.approver || !isAllowedHumanApprover(approval.approver) || !["approved", "rejected"].includes(approval.decision)) {
    throw new Error("正史承認にはallowlist内の人間の承認者記録 {approver_type:human, approver, decision} が必須です。");
  }
  // The executing actor must be that human. An AI actor registering a
  // "human approved" record is refused. Note: the actor string itself is
  // still self-declared, not authentication — hence mandatory external
  // evidence (authenticated GitHub review etc.) below.
  const actor = requireActor(opts);
  // Surrounding whitespace in the approver name / actor is normalized
  // away (allowlist check already trims); the stored record and audit
  // detail use the trimmed name so token matching stays exact.
  approval = { ...approval, approver: String(approval.approver).trim() };
  if (actor.trim() !== "human:" + approval.approver) {
    throw new Error("人間承認の登録は承認者本人のactor（human:" + approval.approver + "）でのみ可能です。AI actorによる人間承認の偽装登録は拒否されます: actor=" + actor);
  }
  const approvalEvidenceErrors = validateEvidence(approval.evidence, "approval.evidence", "human");
  if (!approval.evidence || approvalEvidenceErrors.length) {
    throw new Error("正史承認には形式の正しい外部証跡 approval.evidence {source, reference} が必須です: " + approvalEvidenceErrors.join(" / "));
  }
  if (led.data.canonical_status !== "candidate") throw new Error("承認はcandidate状態の台帳に対してのみ可能です: " + led.data.canonical_status);
  led.data.approval = { ...approval, approved_at: approval.approved_at || nowIso(opts),
    episode_hash: ep.data.content_hash, ledger_hash: computeLedgerHash(led.data) };
  led.data.canonical_status = approval.decision;
  ep.data.canonical_status = approval.decision;
  commit(root, ws, [{ file: led.file, data: led.data }, { file: ep.file, data: ep.data }],
    { recorded_at: nowIso(opts), actor: requireActor(opts), action: "ledger_" + approval.decision, target_id: led.data.ledger_id, detail: "approver=" + approval.approver + " episode_hash=" + ep.data.content_hash
      + " ledger_hash=" + computeLedgerHash(led.data)
      + " evidence=" + normalizeEvidenceReference(approval.evidence.reference) });
  return led.data;
}

if (require.main === module) {
  const [command, ...rest] = process.argv.slice(2);
  const opt = {};
  for (let i = 0; i < rest.length; i++) if (rest[i].startsWith("--")) opt[rest[i].slice(2)] = rest[++i];
  const root = path.resolve(opt.root || path.join(__dirname, ".."));
  const opts = { actor: opt.actor, at: opt.at, exceptionReason: opt["exception-reason"], targetId: opt.target, reason: opt.reason, confirmProcessStopped: opt["confirm-process-stopped"] === "yes", forcePidAlive: opt["force-pid-alive"] === "yes", quarantineBrokenJournal: opt["quarantine-broken-journal"] === "yes" };
  const input = opt.input ? readJson(path.resolve(opt.input)) : null;
  let releaseLock = null;
  try {
    if (command === "recover-lock" || command === "recover-broken-journal") {
      // recover-broken-journal: recover-lock plus explicit quarantine
      // of a journal that can never recover (reason + stopped
      // confirmation required, decision recorded in the audit log).
      if (command === "recover-broken-journal") opts.quarantineBrokenJournal = true;
      process.stdout.write(JSON.stringify(recoverLock(root, opts), null, 2) + "\n");
    } else {
    releaseLock = acquireLock(root, opts);
    recoverWorkspace(root);
    let result;
    switch (command) {
      case "reserve": result = reserve(root, opt.key, opt.action, opts); break;
      case "issue-card": result = issueCard(root, input, opts); break;
      case "assign": result = assignCard(root, opt.card, opt.author, opts); break;
      case "register-episode": result = registerEpisode(root, input.episode, input.ledger, opts); break;
      case "submit-review": result = submitForReview(root, opt.episode, opts); break;
      case "record-review": result = recordReview(root, opt.episode, input, opts); break;
      case "revise-episode": result = reviseEpisode(root, opt.episode, input.episode, input.ledger, opts); break;
      case "ledger-candidate": result = setLedgerCandidate(root, opt.episode, opts); break;
      case "approve-ledger": result = approveLedger(root, opt.episode, input, opts); break;
      case "recover": result = recoverWorkspace(root); break;
      default:
        process.stderr.write("使い方: node scripts/ss-first-ops.js <reserve|issue-card|assign|register-episode|submit-review|record-review|revise-episode|ledger-candidate|approve-ledger|recover|recover-lock|recover-broken-journal> --actor <actor> [--root dir] [--input file.json] [--card id] [--episode id] [--author ai] [--key k] [--action a]\n");
        process.exitCode = 2;
    }
    if (result) process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    }
  } catch (e) {
    process.stderr.write("エラー: " + e.message + "\n");
    process.exitCode = 1;
  } finally { if (releaseLock) releaseLock(); }
}

// Every public operation runs under the lockfile and first recovers any
// interrupted transaction journal.
function withLock(fn) {
  return function (root, ...args) {
    const opts = args[args.length - 1] && typeof args[args.length - 1] === "object" ? args[args.length - 1] : {};
    const release = acquireLock(root, opts);
    try {
      recoverWorkspace(root);
      return fn(root, ...args);
    } finally { release(); }
  };
}
module.exports = {
  reserve: withLock(reserve), issueCard: withLock(issueCard), assignCard: withLock(assignCard),
  registerEpisode: withLock(registerEpisode), submitForReview: withLock(submitForReview),
  recordReview: withLock(recordReview), reviseEpisode: withLock(reviseEpisode),
  setLedgerCandidate: withLock(setLedgerCandidate), approveLedger: withLock(approveLedger),
  atomicWriteFiles, recoverWorkspace, recoverJournal, validateJournalShape, acquireLock, recoverLock, loadAll,
  recoverBrokenJournal: (root, opts = {}) => recoverLock(root, { ...opts, quarantineBrokenJournal: true }),
  lockFileFor, recoveryLockFileFor, recoveryLockFilesFor, recoveryClaimFileFor, pidAlive
};
