"use strict";
/* Regression tests for the third self-audit residual P1s on PR #8. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { validateState, validateWorkspace, appendAuditEntry } = require("../scripts/ss-first");
const ops = require("../scripts/ss-first-ops");

const HUMAN_EVIDENCE = { source: "github-pr-review", reference: "https://github.com/garena123-git/seven-sisters/pull/8#pullrequestreview-333333333" };

function makeState(overrides = {}) {
  return {
    schema_version: "1.0", mode: "design_implementation_not_cutover", canon_writes_enabled: false,
    legacy_slot_status: "paused_do_not_resume_without_user_approval", cutover_approval: null,
    author_rotation: { authors: ["ChatGPT", "Muse"], next_author_ai: "Muse" },
    canon_approval_policy: { requires_human_approver: true, auto_approval: false },
    idempotency_reservations: [], updated_at: "2026-12-24T00:00:00+09:00", ...overrides
  };
}
function cutoverApproval(scopes, target) {
  return {
    approver_type: "human", approver: "garena", approved_at: "2026-12-24T09:00:00+09:00",
    scopes, bound_scopes: [...scopes], target, evidence: { ...HUMAN_EVIDENCE }
  };
}
function makeAudit() {
  return appendAuditEntry({ schema_version: "1.0", entries: [] },
    { recorded_at: "2026-12-24T00:00:00+09:00", actor: "Muse", action: "started" });
}
function makeWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ss-first-reaudit3-"));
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
function writeOwner(file, owner) { fs.writeFileSync(file, JSON.stringify(owner) + "\n"); }
function deadOwner(token) {
  return { token, pid: 999999, actor: "Muse", acquired_at: "2026-12-24T00:00:00+09:00" };
}

// --- P1-1: dormant cutover approval cannot be pre-placed ---
test("残P1-1: 切替前stateへの休眠切替承認はscope/target一致でも拒否", () => {
  const pre = { mode: "design_implementation_not_cutover", canon_writes_enabled: false, legacy_slot_status: "paused_do_not_resume_without_user_approval" };
  // Counterexample from the audit: target describes the CURRENT pre-cutover
  // state, so target binding alone passes; all scopes dormant.
  let r = validateState(makeState({
    cutover_approval: cutoverApproval(["production", "canon_writes", "legacy_slot"], { ...pre })
  }));
  assert.ok(r.errors.some((e) => e.includes("休眠")), r.errors.join("\n"));
  // Each single scope dormant in its non-active state is refused.
  for (const scope of ["production", "canon_writes", "legacy_slot"]) {
    r = validateState(makeState({ cutover_approval: cutoverApproval([scope], { ...pre }) }));
    assert.ok(r.errors.some((e) => e.includes("休眠")), scope + ": " + r.errors.join("\n"));
  }
  // Partial dormancy: production active but canon_writes scope pre-placed.
  r = validateState(makeState({ mode: "production",
    cutover_approval: cutoverApproval(["production", "canon_writes"],
      { mode: "production", canon_writes_enabled: false, legacy_slot_status: "paused_do_not_resume_without_user_approval" }) }));
  assert.ok(r.errors.some((e) => e.includes("休眠")), r.errors.join("\n"));
  // Legitimate simultaneous transition: approval + state change in one
  // state remains valid for every scope combination that is fully active.
  r = validateState(makeState({ mode: "production",
    cutover_approval: cutoverApproval(["production"],
      { mode: "production", canon_writes_enabled: false, legacy_slot_status: "paused_do_not_resume_without_user_approval" }) }));
  assert.deepEqual(r.errors, []);
  r = validateState(makeState({ mode: "production", canon_writes_enabled: true, legacy_slot_status: "running",
    cutover_approval: cutoverApproval(["production", "canon_writes", "legacy_slot"],
      { mode: "production", canon_writes_enabled: true, legacy_slot_status: "running" }) }));
  assert.deepEqual(r.errors, []);
});

// --- Cheap P2: audit detail matching is token-exact, not substring ---
test("監査detail照合はトークン完全一致（approver=garenaがgarena123-gitに一致しない）", () => {
  // Build a workspace whose ledger is approved but whose audit entry names
  // a different (substring-related) approver; correspondence must fail.
  const { validateWorkspace: vw } = require("../scripts/ss-first");
  const ep = {
    episode_id: "SS-EP-0001", story_card_id: "SS-CARD-0001", author_ai: "Muse",
    status: "approved", canonical_status: "approved", content_hash: "abc",
    review: { status: "peer_approved", reviewer_ai: "ChatGPT", decision: "approve" }
  };
  const ledger = {
    ledger_id: "SS-LEDGER-0001", episode_id: "SS-EP-0001", canonical_status: "approved",
    approval: { approver: "garena", evidence: { source: "github-pr-review", reference: "https://github.com/garena123-git/seven-sisters/pull/8#pullrequestreview-333333333" } },
    facts: []
  };
  let audit = makeAudit();
  audit = appendAuditEntry(audit, { recorded_at: "2026-12-24T01:00:00+09:00", actor: "ChatGPT", action: "review_recorded", target_id: "SS-EP-0001", detail: "reviewer=ChatGPT decision=approve" });
  audit = appendAuditEntry(audit, { recorded_at: "2026-12-24T02:00:00+09:00", actor: "NarrativeGM", action: "ledger_candidate", target_id: "SS-LEDGER-0001", detail: "SS-EP-0001" });
  audit = appendAuditEntry(audit, { recorded_at: "2026-12-24T03:00:00+09:00", actor: "human:garena123-git", action: "ledger_approved", target_id: "SS-LEDGER-0001",
    detail: "approver=garena123-git episode_hash=abc evidence=https://github.com/garena123-git/seven-sisters/pull/8#pullrequestreview-333333333" });
  const r = vw({ cards: [], episodes: [ep], ledgers: [ledger], state: makeState(), auditLog: audit });
  assert.ok(r.errors.some((e) => e.includes("ledger_approved")), r.errors.join("\n"));
});
