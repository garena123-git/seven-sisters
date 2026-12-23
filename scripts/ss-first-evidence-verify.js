#!/usr/bin/env node
"use strict";
/*
 * Optional external verification of SS-first evidence pointers.
 *
 * The workspace validator only checks evidence FORMAT (this repository's
 * PR review/comment URLs). Authenticity — that the referenced review or
 * comment exists, who authored it, and (for reviews) its state — can only
 * be established against GitHub itself. This script performs that check
 * via the GitHub API and is meant to run in a trust boundary (CI with a
 * token, or an operator machine), NOT as part of offline validation.
 * Until it (or an equivalent check) has run, evidence is a pointer and
 * authenticity is NOT established; cutover / canon approval must not be
 * treated as authenticated on format alone. See design doc section 22.
 *
 * Usage:
 *   GITHUB_TOKEN=... node scripts/ss-first-evidence-verify.js \
 *     --kind human|peer --source github-pr-review|github-pr-comment \
 *     --reference https://github.com/garena123-git/seven-sisters/pull/8#pullrequestreview-123 \
 *     --binding-token <episode_hash/ledger_hash/cutover対象を特定する文字列> \
 *     --not-before <対象レコード作成時刻ISO>
 *
 * Binding: existence/author/state alone do not prove the referenced
 * review approved THIS target (an old "typo fix ok" review on another PR
 * would pass). Verification therefore also requires:
 *   - the record's parent PR/issue number matches the URL,
 *   - the record id matches the URL fragment id,
 *   - the body contains the line "SS-FIRST-EVIDENCE-BINDING: <token>"
 *     where <token> identifies the approval target (e.g. episode_hash,
 *     ledger_hash, or cutover scopes+target hash), and
 *   - submitted_at/created_at is not before the target was created
 *     (--not-before).
 * Without a binding token and not-before bound, verification fails.
 *
 * Peer reviews additionally require:
 *   - the GitHub author login to be in the peer author allowlist
 *     (PEER_GITHUB_LOGINS, overridable via --peer-logins), and
 *   - the declared reviewer_ai (--reviewer-ai, ChatGPT or Muse) to be
 *     named in the body line "SS-FIRST-EVIDENCE-REVIEWER: <reviewer_ai>".
 * Both participating AIs act through the repository owner's GitHub
 * account, so the login alone cannot distinguish which AI reviewed;
 * the allowlist proves the review came from the project's account,
 * and the reviewer line binds the declared AI identity into the
 * authenticated body. It remains a declaration, not cryptographic
 * proof of which AI actually ran — see design doc section 25.
 */
const { AUTHOR_AIS, EVIDENCE_KINDS, EVIDENCE_REPO, normalizeEvidenceReference, validateEvidence } = require("./ss-first");

// Human approvals must come from the repository owner's account.
const HUMAN_GITHUB_LOGINS = ["garena123-git"];
// Peer reviews must also come from a known project account. Both
// participating AIs (ChatGPT / Muse) operate through the owner's
// account, so this allowlist cannot by itself tell them apart; it
// rejects reviews by unrelated accounts, and the reviewer_ai body
// line (below) binds the declared identity.
const PEER_GITHUB_LOGINS = ["garena123-git"];
const REVIEWER_LINE_PREFIX = "SS-FIRST-EVIDENCE-REVIEWER: ";

function evidenceApiPath(evidence) {
  const ref = String((evidence && evidence.reference) || "");
  let m = new RegExp("^https://github\\.com/" + EVIDENCE_REPO + "/pull/(\\d+)#pullrequestreview-(\\d+)$").exec(ref);
  if (m) return { type: "review", parentNumber: Number(m[1]), id: Number(m[2]), path: "/repos/" + EVIDENCE_REPO + "/pulls/" + Number(m[1]) + "/reviews/" + Number(m[2]) };
  m = new RegExp("^https://github\\.com/" + EVIDENCE_REPO + "/(?:pull|issues)/(\\d+)#issuecomment-(\\d+)$").exec(ref);
  if (m) return { type: "comment", parentNumber: Number(m[1]), id: Number(m[2]), path: "/repos/" + EVIDENCE_REPO + "/issues/comments/" + Number(m[2]) };
  m = new RegExp("^https://github\\.com/" + EVIDENCE_REPO + "/(?:pull|issues)/(\\d+)#discussion_r-?(\\d+)$").exec(ref);
  if (m) return { type: "review-comment", parentNumber: Number(m[1]), id: Number(m[2]), path: "/repos/" + EVIDENCE_REPO + "/pulls/comments/" + Number(m[2]) };
  return null;
}
const BINDING_LINE_PREFIX = "SS-FIRST-EVIDENCE-BINDING: ";

// fetchJson(path) -> parsed JSON (throws on HTTP error). Injected in tests.
// opts.bindingToken (required): string identifying the approval target;
//   the referenced body must contain "SS-FIRST-EVIDENCE-BINDING: <token>".
// opts.notBefore (required): ISO timestamp; the record must not predate it.
async function verifyEvidence(evidence, kind, fetchJson, opts = {}) {
  // kind selects which allowlist/binding checks run below; an unknown
  // kind must fail closed BEFORE any fetch, never skip both the human
  // and peer author checks and return ok:true.
  if (!EVIDENCE_KINDS.includes(kind)) {
    return { ok: false, errors: ["evidence kindは " + EVIDENCE_KINDS.join("/") + " のいずれかである必要があります: " + kind] };
  }
  const formatErrors = validateEvidence(evidence, "evidence", kind);
  if (formatErrors.length) return { ok: false, errors: formatErrors };
  const bindingToken = typeof opts.bindingToken === "string" ? opts.bindingToken.trim() : "";
  const notBeforeMs = Date.parse(opts.notBefore || "");
  if (!bindingToken) return { ok: false, errors: ["evidence束縛トークン（bindingToken）が必須です。対象を特定できない証跡は真正性未担保として扱います。"] };
  if (kind === "peer" && !AUTHOR_AIS.includes(opts.reviewerAi)) {
    return { ok: false, errors: ["Peer evidence検証には宣言reviewer_ai（reviewerAi: " + AUTHOR_AIS.join("/") + "）が必須です: " + opts.reviewerAi] };
  }
  const peerLogins = Array.isArray(opts.peerLogins) && opts.peerLogins.length > 0
    ? opts.peerLogins : PEER_GITHUB_LOGINS;
  if (!Number.isFinite(notBeforeMs)) return { ok: false, errors: ["evidence時刻下限（notBefore、対象作成時刻）が必須です: " + opts.notBefore] };
  const target = evidenceApiPath(evidence);
  if (!target) return { ok: false, errors: ["evidence.referenceをAPI参照へ変換できません: " + evidence.reference] };
  let record;
  try {
    record = await fetchJson(target.path);
  } catch (e) {
    return { ok: false, errors: ["evidence参照先を取得できません（実在未確認）: " + target.path + " (" + e.message + ")"] };
  }
  const login = record && record.user && record.user.login;
  const errors = [];
  if (!login) errors.push("evidence参照先に作者情報がありません: " + target.path);
  if (kind === "human" && login && !HUMAN_GITHUB_LOGINS.includes(login)) {
    errors.push("人間承認evidenceの作者がallowlist外です: " + login);
  }
  if (kind === "peer" && login && !peerLogins.includes(login)) {
    errors.push("Peerレビューevidenceの作者がallowlist外です: " + login + "（allowlist: " + peerLogins.join("/") + "）");
  }
  if (target.type === "review" && record.state !== "APPROVED") {
    errors.push("PRレビューevidenceのstateがAPPROVEDではありません: " + record.state);
  }
  // Parent binding: the API record must belong to the PR/issue named in
  // the URL (the URL's parent number was previously never checked).
  const parentUrl = target.type === "comment" ? record.issue_url : record.pull_request_url;
  const parentMatch = typeof parentUrl === "string"
    && new RegExp("/repos/" + EVIDENCE_REPO + "/(?:pulls|issues)/" + target.parentNumber + "$").test(parentUrl);
  if (!parentMatch) {
    errors.push("evidence参照先の親PR/issueがURLと一致しません: url=#" + target.parentNumber + " record=" + parentUrl);
  }
  if (record.id !== undefined && Number(record.id) !== target.id) {
    errors.push("evidence参照先のidがURLと一致しません: url=" + target.id + " record=" + record.id);
  }
  // Body binding: the review/comment must explicitly name this target.
  const body = typeof record.body === "string" ? record.body : "";
  if (!body.split(/\r?\n/).some((line) => line.trim() === BINDING_LINE_PREFIX + bindingToken)) {
    errors.push("evidence本文に束縛行がありません（対象への承認と特定できません）: " + BINDING_LINE_PREFIX + bindingToken);
  }
  if (kind === "peer"
      && !body.split(/\r?\n/).some((line) => line.trim() === REVIEWER_LINE_PREFIX + opts.reviewerAi)) {
    errors.push("Peer evidence本文にreviewer宣言行がありません（宣言reviewer_aiと束縛できません）: " + REVIEWER_LINE_PREFIX + opts.reviewerAi);
  }
  // Time binding: a review predating the target cannot approve it.
  const submittedMs = Date.parse(record.submitted_at || record.created_at || "");
  if (!Number.isFinite(submittedMs)) {
    errors.push("evidence参照先に提出時刻がありません: " + target.path);
  } else if (submittedMs < notBeforeMs) {
    errors.push("evidence参照先が対象作成より前です: submitted=" + (record.submitted_at || record.created_at) + " not_before=" + opts.notBefore);
  }
  return {
    ok: errors.length === 0,
    errors,
    canonical_key: normalizeEvidenceReference(evidence.reference),
    author_login: login || null,
    reviewer_ai: kind === "peer" ? opts.reviewerAi : null,
    state: record.state || null,
    submitted_at: record.submitted_at || record.created_at || null
  };
}

if (require.main === module) {
  const opt = {};
  const rest = process.argv.slice(2);
  for (let i = 0; i < rest.length; i++) if (rest[i].startsWith("--")) opt[rest[i].slice(2)] = rest[++i];
  if (opt.kind !== undefined && !EVIDENCE_KINDS.includes(opt.kind)) {
    process.stderr.write("--kindは " + EVIDENCE_KINDS.join("|") + " のいずれかである必要があります: " + opt.kind + "\n");
    process.exitCode = 2;
  } else {
  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    process.stderr.write("GITHUB_TOKENが必要です（外部検証は信頼境界でのみ実行）。\n");
    process.exitCode = 2;
  } else {
    const fetchJson = async (apiPath) => {
      const res = await fetch("https://api.github.com" + apiPath, {
        headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "User-Agent": "ss-first-evidence-verify" }
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    };
    verifyEvidence({ source: opt.source, reference: opt.reference }, opt.kind || "human", fetchJson,
      { bindingToken: opt["binding-token"], notBefore: opt["not-before"],
        reviewerAi: opt["reviewer-ai"],
        peerLogins: opt["peer-logins"] ? opt["peer-logins"].split(",").map((x) => x.trim()).filter(Boolean) : undefined })
      .then((r) => {
        process.stdout.write(JSON.stringify(r, null, 2) + "\n");
        if (!r.ok) process.exitCode = 1;
      })
      .catch((e) => { process.stderr.write("エラー: " + e.message + "\n"); process.exitCode = 1; });
  }
  }
}

module.exports = { evidenceApiPath, verifyEvidence, EVIDENCE_KINDS, HUMAN_GITHUB_LOGINS, PEER_GITHUB_LOGINS, BINDING_LINE_PREFIX, REVIEWER_LINE_PREFIX };
