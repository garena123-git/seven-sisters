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

// --- P2-3: dangling-symlink / broken journal must not brick forever ---
test("残P2-3: dangling symlink journalは通常ops fail-closed、明示隔離で監査記録付き復旧", (t) => {
  const root = makeWorkspace();
  const base = path.join(root, "ss-first");
  const journalFile = path.join(base, ".ops-journal");
  try { fs.symlinkSync(path.join(base, "no-such-target"), journalFile); }
  catch (e) { t.skip("symlink不可: " + e.code); fs.rmSync(root, { recursive: true, force: true }); return; }
  // Normal operation: refused, journal untouched.
  assert.throws(() => ops.reserve(root, "k1", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" }), /journal/);
  assert.ok(fs.lstatSync(journalFile).isSymbolicLink(), "journal left in place");
  // Plain recover-lock (no quarantine flag): still refused.
  assert.throws(() => ops.recoverLock(root, RECOVER), /journal/);
  assert.ok(fs.lstatSync(journalFile).isSymbolicLink());
  // Reason is mandatory for the explicit path.
  assert.throws(() => ops.recoverBrokenJournal(root, { ...OPTS, confirmProcessStopped: true }), /理由/);
  assert.ok(fs.lstatSync(journalFile).isSymbolicLink());
  // Explicit quarantine: isolated (not deleted), audit-recorded, usable.
  const r = ops.recoverBrokenJournal(root, RECOVER);
  assert.equal(r.recovered, true);
  assert.ok(r.journal_quarantined.files.length >= 1);
  assert.equal(fs.existsSync(journalFile), false);
  const qdir = path.join(base, ".ops-quarantine");
  const quarantined = fs.readdirSync(qdir);
  assert.ok(quarantined.some((f) => f.startsWith(".ops-journal.quarantined-")), quarantined.join(","));
  assert.ok(fs.lstatSync(path.join(qdir, quarantined.find((f) => f.startsWith(".ops-journal.quarantined-")))).isSymbolicLink(),
    "symlink itself quarantined, not followed");
  const audit = JSON.parse(fs.readFileSync(path.join(base, "audit_log.json"), "utf8"));
  const recs = audit.entries.filter((e) => e.action === "journal_quarantined");
  assert.equal(recs.length, 1);
  assert.ok(recs[0].detail.includes("reason=" + RECOVER.reason), recs[0].detail);
  ops.reserve(root, "k1", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" });
  fs.rmSync(root, { recursive: true, force: true });
});

test("残P2-3: 破損journal+残留lockは隔離フラグ時のみ監査記録付きで完了、正常journalは通常復旧", () => {
  const root = makeWorkspace();
  const base = path.join(root, "ss-first");
  const target = path.join(base, "cards", "SS-CARD-0001.json");
  const original = JSON.stringify({ v: 1 });
  fs.writeFileSync(target, original);
  // Valid committing journal: even with the flag, rollback runs and no
  // quarantine record is written (flag never bypasses valid recovery).
  fs.writeFileSync(target + ".bak-123", original);
  fs.writeFileSync(target, JSON.stringify({ v: 2 }));
  writeJournal(root, [{ file: target, tmp: target + ".tmp-123", backup: target + ".bak-123",
    existed: true, backup_sha256: sha256(original) }]);
  fs.writeFileSync(ops.lockFileFor(root), JSON.stringify({ token: "dead", pid: 999999, actor: "Muse" }));
  const r1 = ops.recoverBrokenJournal(root, RECOVER);
  assert.equal(r1.journal_quarantined, null);
  assert.equal(fs.readFileSync(target, "utf8"), original, "rolled back all-old");
  let audit = JSON.parse(fs.readFileSync(path.join(base, "audit_log.json"), "utf8"));
  assert.equal(audit.entries.filter((e) => e.action === "journal_quarantined").length, 0);
  // Corrupt journal + dead lock: plain recover-lock refuses untouched;
  // the explicit path quarantines journal+backup and records both.
  fs.writeFileSync(path.join(base, ".ops-journal"), "{corrupt journal");
  fs.writeFileSync(target + ".bak-456", original);
  fs.writeFileSync(ops.lockFileFor(root), JSON.stringify({ token: "dead2", pid: 999999, actor: "Muse" }));
  assert.throws(() => ops.recoverLock(root, RECOVER), /journal/);
  assert.ok(fs.existsSync(path.join(base, ".ops-journal")), "journal untouched without flag");
  assert.ok(fs.existsSync(ops.lockFileFor(root)), "lock untouched without flag");
  const r2 = ops.recoverBrokenJournal(root, RECOVER);
  assert.ok(r2.journal_quarantined.files.some((f) => f.includes(".bak-456")), r2.journal_quarantined.files.join(","));
  assert.equal(fs.existsSync(path.join(base, ".ops-journal")), false);
  assert.equal(fs.existsSync(ops.lockFileFor(root)), false);
  audit = JSON.parse(fs.readFileSync(path.join(base, "audit_log.json"), "utf8"));
  assert.equal(audit.entries.filter((e) => e.action === "journal_quarantined").length, 1);
  assert.ok(audit.entries.some((e) => e.action === "lock_recovered" && e.detail.includes("journal_quarantined=yes")));
  fs.unlinkSync(target); // {v:1} is not a valid card; remove before normal ops
  ops.reserve(root, "after-quarantine", "issue-card", { ...OPTS, targetId: "SS-CARD-0002" });
  fs.rmSync(root, { recursive: true, force: true });
});

// --- P2-5: peer evidence author allowlist + reviewer binding ---
test("残P2-5: Peer evidenceは作者allowlistとreviewer宣言行を照合する", async () => {
  const { verifyEvidence } = require("../scripts/ss-first-evidence-verify");
  const review = { source: "github-pr-review", reference: "https://github.com/garena123-git/seven-sisters/pull/8#pullrequestreview-123" };
  const bind = { bindingToken: "episode-hash-xyz", notBefore: "2026-12-24T00:00:00Z", reviewerAi: "ChatGPT" };
  const record = (over = {}) => ({ id: 123, user: { login: "garena123-git" }, state: "APPROVED",
    submitted_at: "2026-12-24T09:00:00Z",
    pull_request_url: "https://api.github.com/repos/garena123-git/seven-sisters/pulls/8",
    body: "ok\nSS-FIRST-EVIDENCE-BINDING: episode-hash-xyz\nSS-FIRST-EVIDENCE-REVIEWER: ChatGPT", ...over });
  assert.equal((await verifyEvidence(review, "peer", async () => record(), bind)).ok, true);
  // Unrelated GitHub account: rejected even with binding lines.
  const stranger = await verifyEvidence(review, "peer",
    async () => record({ user: { login: "someone-else" } }), bind);
  assert.equal(stranger.ok, false);
  assert.ok(stranger.errors.some((e) => e.includes("allowlist")), stranger.errors.join("/"));
  // Declared reviewer not named in the authenticated body.
  assert.equal((await verifyEvidence(review, "peer",
    async () => record({ body: "SS-FIRST-EVIDENCE-BINDING: episode-hash-xyz" }), bind)).ok, false);
  // Body declares the other AI than the record claims.
  assert.equal((await verifyEvidence(review, "peer", async () => record(),
    { ...bind, reviewerAi: "Muse" })).ok, false);
  // No declared reviewer at all: unverifiable.
  assert.equal((await verifyEvidence(review, "peer", async () => record(),
    { bindingToken: bind.bindingToken, notBefore: bind.notBefore })).ok, false);
  // Explicit allowlist override is honoured.
  assert.equal((await verifyEvidence(review, "peer",
    async () => record({ user: { login: "peer-bot" } }),
    { ...bind, peerLogins: ["peer-bot"] })).ok, true);
});

// --- Cheap residual P2s: cycles, structured exception, time, loading ---
test("残P2(安価): 参照循環（長さ2以上）を検出する", () => {
  const { validateWorkspace } = require("../scripts/ss-first");
  const base = { cards: [], ledgers: [], state: makeState(), auditLog: makeAudit() };
  const ep = (id, refs) => ({ episode_id: id, story_card_id: "SS-CARD-0001", author_ai: "Muse",
    status: "approved", continuity_refs: refs });
  const cycle = validateWorkspace({ ...base, episodes: [
    ep("SS-EP-0001", [{ type: "episode", id: "SS-EP-0002" }]),
    ep("SS-EP-0002", [{ type: "episode", id: "SS-EP-0001" }])] });
  assert.ok(cycle.errors.some((e) => e.includes("参照循環")), cycle.errors.join("\n"));
  const factCycle = validateWorkspace({ ...base, episodes: [], ledgers: [
    { ledger_id: "SS-LEDGER-0001", episode_id: "SS-EP-0001",
      facts: [{ fact_id: "SS-FACT-0001-01", source_ref: "fact:SS-FACT-0002-01" }] },
    { ledger_id: "SS-LEDGER-0002", episode_id: "SS-EP-0002",
      facts: [{ fact_id: "SS-FACT-0002-01", source_ref: "fact:SS-FACT-0001-01" }] }] });
  assert.ok(factCycle.errors.some((e) => e.includes("参照循環")), factCycle.errors.join("\n"));
  const acyclic = validateWorkspace({ ...base, episodes: [
    ep("SS-EP-0001", []),
    ep("SS-EP-0002", [{ type: "episode", id: "SS-EP-0001" }])] });
  assert.ok(!acyclic.errors.some((e) => e.includes("参照循環")), acyclic.errors.join("\n"));
});

test("残P2(安価): 作者交代例外は構造化トークン束縛が必須", () => {
  const { validateWorkspace } = require("../scripts/ss-first");
  const episodes = [1, 2].map((n) => ({ episode_id: "SS-EP-000" + n, story_card_id: "SS-CARD-000" + n,
    author_ai: "Muse", status: "approved", continuity_refs: [] }));
  const withDetail = (detail) => validateWorkspace({ cards: [], episodes, ledgers: [],
    state: { ...makeState(), author_rotation: { authors: ["ChatGPT", "Muse"], next_author_ai: "ChatGPT" } },
    auditLog: appendAuditEntry(makeAudit(),
      { recorded_at: "2026-12-24T01:00:00+09:00", actor: "NarrativeGM", action: "card_assigned",
        target_id: "SS-CARD-0002", detail }) });
  const alternationError = (r) => r.errors.some((e) => e.includes("作者交代違反"));
  assert.equal(alternationError(withDetail("author=Muse rotation_exception")), true, "bare mention does not count");
  assert.equal(alternationError(withDetail(
    "author=Muse / rotation_exception=yes next_author_ai=ChatGPT assigned_author_ai=ChatGPT reason=x")), true,
    "assigned author mismatch does not count");
  assert.equal(alternationError(withDetail(
    "author=Muse / rotation_exception=yes next_author_ai=ChatGPT assigned_author_ai=Muse")), true,
    "missing reason does not count");
  assert.equal(alternationError(withDetail(
    "author=Muse / rotation_exception=yes next_author_ai=ChatGPT assigned_author_ai=Muse reason=相手AI実行不可")), false,
    "structured exception counts");
});

test("残P2(安価): 時刻形式・前後関係の妥当性を検証する", () => {
  const { validateState, verifyAuditLog } = require("../scripts/ss-first");
  for (const bad of ["2026-02-30T00:00:00+09:00", "2026/12/24 09:00", "2026-12-24T09:00:00", "2026-12-24"]) {
    const r = validateState({ ...makeState(), updated_at: bad });
    assert.ok(r.errors.some((e) => e.includes("updated_at")), bad + ": " + r.errors.join("/"));
  }
  const reversed = validateState({ ...makeState(), idempotency_reservations: [
    { key: "k", action: "issue-card", target_id: "SS-CARD-0001", actor: "Muse", status: "consumed",
      reserved_at: "2026-12-24T10:00:00+09:00", consumed_at: "2026-12-24T09:00:00+09:00" }] });
  assert.ok(reversed.errors.some((e) => e.includes("consumed_at")), reversed.errors.join("/"));
  const audit = appendAuditEntry({ schema_version: "1.0", entries: [] },
    { recorded_at: "2026-13-01T00:00:00+09:00", actor: "Muse", action: "started" });
  assert.ok(verifyAuditLog(audit).errors.some((e) => e.includes("recorded_at")));
});

test("残P2(安価): ops読み込みとvalidate読み込みが乖離しない", (t) => {
  const { loadWorkspace } = require("../scripts/ss-first");
  const root = makeWorkspace();
  const base = path.join(root, "ss-first");
  fs.writeFileSync(path.join(base, "unknown.txt"), "x");
  assert.ok(loadWorkspace(root).loadErrors.some((e) => e.includes("unknown.txt")));
  assert.throws(() => ops.reserve(root, "k", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" }), /unknown\.txt/);
  fs.unlinkSync(path.join(base, "unknown.txt"));
  fs.writeFileSync(path.join(base, "evaluations", "notes.txt"), "x");
  assert.ok(loadWorkspace(root).loadErrors.some((e) => e.includes("evaluations/notes.txt")));
  assert.throws(() => ops.reserve(root, "k", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" }), /evaluations/);
  fs.unlinkSync(path.join(base, "evaluations", "notes.txt"));
  // Symlinked record file: load error in validate, refusal in ops.
  const outside = path.join(root, "outside.json");
  fs.writeFileSync(outside, "{}");
  try { fs.symlinkSync(outside, path.join(base, "cards", "SS-CARD-0001.json")); }
  catch (e) { t.skip("symlink不可: " + e.code); fs.rmSync(root, { recursive: true, force: true }); return; }
  assert.ok(loadWorkspace(root).loadErrors.some((e) => e.includes("symlink")));
  assert.throws(() => ops.reserve(root, "k", "issue-card", { ...OPTS, targetId: "SS-CARD-0001" }), /symlink/);
  fs.rmSync(root, { recursive: true, force: true });
});
