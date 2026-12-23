"use strict";
/* Regression tests for the P2s from the sixth self-audit round. */
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const { appendAuditEntry, validateEvidence } = require("../scripts/ss-first");
const { verifyEvidence } = require("../scripts/ss-first-evidence-verify");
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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ss-first-reaudit6-"));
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

// --- P2-1: unknown evidence kind must fail closed ---
test("再監査P2-1: verifyEvidence/validateEvidence/CLIの未知kindを拒否", async () => {
  const review = { source: "github-pr-review",
    reference: "https://github.com/garena123-git/seven-sisters/pull/8#pullrequestreview-123" };
  const bind = { bindingToken: "tok", notBefore: "2026-12-24T00:00:00+09:00", reviewerAi: "ChatGPT" };
  const record = () => ({ id: 123, state: "APPROVED", user: { login: "garena123-git" },
    pull_request_url: "https://api.github.com/repos/garena123-git/seven-sisters/pulls/8",
    body: "SS-FIRST-EVIDENCE-BINDING: tok\nSS-FIRST-EVIDENCE-REVIEWER: ChatGPT",
    submitted_at: "2026-12-24T01:00:00+09:00" });
  // Sanity: known kinds still pass.
  assert.equal((await verifyEvidence(review, "human", async () => record(), bind)).ok, true);
  assert.equal((await verifyEvidence(review, "peer", async () => record(), bind)).ok, true);
  // Unknown / typo / omitted kind: fail closed, and fetch is never called
  // (author allowlists must not be skipped by falling through both branches).
  for (const kind of ["peer-review", "Human", "PEER", "", null, undefined, 42]) {
    let fetched = false;
    const r = await verifyEvidence(review, kind, async () => { fetched = true; return record(); }, bind);
    assert.equal(r.ok, false, "kind=" + String(kind));
    assert.equal(fetched, false, "kind=" + String(kind) + " must fail before fetch");
    assert.ok(validateEvidence(review, "ev", kind === undefined ? "bogus" : kind).length > 0
      || kind === undefined, "validateEvidence kind=" + String(kind));
  }
  assert.ok(validateEvidence(review, "ev", "peer-review").length > 0);
  assert.deepEqual(validateEvidence(review, "ev", "peer"), []);
  assert.deepEqual(validateEvidence(review, "ev"), [], "omitted kind keeps human default");
  // CLI: unknown --kind exits 2 without needing a token.
  const cli = spawnSync(process.execPath,
    [path.join(__dirname, "..", "scripts", "ss-first-evidence-verify.js"),
     "--kind", "peer-review", "--source", review.source, "--reference", review.reference],
    { encoding: "utf8", env: { ...process.env, GITHUB_TOKEN: "" } });
  assert.equal(cli.status, 2, cli.stderr);
  assert.match(cli.stderr, /--kind/);
});

// --- P2-2: orphan sweep must not follow a symlinked sweep directory ---
test("再監査P2-2: sweep対象ディレクトリが外部symlinkなら隔離を拒否し外部ファイルを動かさない", () => {
  const root = makeWorkspace();
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "ss-first-outside6-"));
  try {
    const base = path.join(root, "ss-first");
    // Broken journal (dangling symlink) so quarantine would be eligible.
    fs.symlinkSync(path.join(base, "no-such-target"), path.join(base, ".ops-journal"));
    // cards/ is a symlink to an external directory holding a tmp-looking file.
    const externalTmp = path.join(outside, "victim.json.tmp-123");
    fs.writeFileSync(externalTmp, "EXTERNAL");
    fs.rmSync(path.join(base, "cards"), { recursive: true });
    fs.symlinkSync(outside, path.join(base, "cards"), "dir");
    assert.throws(() => ops.recoverBrokenJournal(root, RECOVER), /sweep対象|fail-closed/);
    assert.equal(fs.readFileSync(externalTmp, "utf8"), "EXTERNAL", "外部ファイルは移動されていない");
    assert.ok(fs.lstatSync(path.join(base, ".ops-journal")).isSymbolicLink(), "journalも未隔離");
    assert.equal(fs.existsSync(path.join(base, ".ops-quarantine")), false, "隔離先も作られていない");
    // Removing the symlink restores the explicit quarantine path.
    fs.unlinkSync(path.join(base, "cards"));
    fs.mkdirSync(path.join(base, "cards"));
    const r = ops.recoverBrokenJournal(root, RECOVER);
    assert.ok(r.journal_quarantined.files.length >= 1);
    assert.equal(r.workspace_validation.ok, true);
    assert.equal(fs.readFileSync(externalTmp, "utf8"), "EXTERNAL");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

// --- P2-3: corrupt audit_log blocks quarantine before anything moves ---
test("再監査P2-3: audit_log破損時はjournal隔離を実行せず拒否する", () => {
  const root = makeWorkspace();
  try {
    const base = path.join(root, "ss-first");
    fs.symlinkSync(path.join(base, "no-such-target"), path.join(base, ".ops-journal"));
    const auditFile = path.join(base, "audit_log.json");
    fs.writeFileSync(auditFile, "{ broken json");
    assert.throws(() => ops.recoverBrokenJournal(root, RECOVER), /audit_log.*読み取れません|監査記録を残せない/);
    assert.ok(fs.lstatSync(path.join(base, ".ops-journal")).isSymbolicLink(), "journalは隔離されていない");
    assert.equal(fs.existsSync(path.join(base, ".ops-quarantine")), false);
    assert.equal(fs.readFileSync(auditFile, "utf8"), "{ broken json", "audit_logも不変");
    // Shape-corrupt audit (valid JSON, no entries) is refused the same way.
    fs.writeFileSync(auditFile, JSON.stringify({ schema_version: "1.0" }));
    assert.throws(() => ops.recoverBrokenJournal(root, RECOVER), /audit_log.*形式が不正/);
    assert.ok(fs.lstatSync(path.join(base, ".ops-journal")).isSymbolicLink());
    // Restoring a readable audit log lets the quarantine complete WITH record.
    fs.writeFileSync(auditFile, JSON.stringify(makeAudit(), null, 2));
    const r = ops.recoverBrokenJournal(root, RECOVER);
    assert.ok(r.journal_quarantined.files.length >= 1);
    const audit = JSON.parse(fs.readFileSync(auditFile, "utf8"));
    const rec = audit.entries.find((e) => e.action === "journal_quarantined");
    assert.ok(rec, "journal_quarantined監査記録がある");
    assert.match(rec.detail, /workspace_validation=ok/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// --- P3: tmp swap TOCTOU + quarantine artifacts are gitignored ---
test("再監査P3: tmp差し替えをrename直前inode照合で拒否し全戻し、.ops-*はgitignore対象", () => {
  const root = makeWorkspace();
  try {
    const base = path.join(root, "ss-first");
    const target = path.join(base, "cards", "SS-CARD-0001.json");
    const original = JSON.stringify({ v: 1 });
    fs.writeFileSync(target, original);
    assert.throws(() => ops.atomicWriteFiles([{ file: target, data: { v: 2 } }], {
      journalFile: path.join(base, ".ops-journal"),
      onBeforeRename: (e) => { fs.unlinkSync(e.tmp); fs.writeFileSync(e.tmp, JSON.stringify({ v: "SWAPPED" })); }
    }), /差し替え|inode/);
    assert.equal(fs.readFileSync(target, "utf8"), original, "差し替え内容はコミットされず全戻し");
    assert.equal(fs.existsSync(path.join(base, ".ops-journal")), false, "journalは復旧済み");
    const gitignore = fs.readFileSync(path.join(__dirname, "..", ".gitignore"), "utf8");
    assert.match(gitignore, /^ss-first\/\.ops-\*$/m);
    assert.match(gitignore, /^ss-first\/\.ops-quarantine\/$/m);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
