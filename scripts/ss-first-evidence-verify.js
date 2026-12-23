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
 *     --reference https://github.com/garena123-git/seven-sisters/pull/8#pullrequestreview-123
 */
const { EVIDENCE_REPO, normalizeEvidenceReference, validateEvidence } = require("./ss-first");

// Human approvals must come from the repository owner's account.
const HUMAN_GITHUB_LOGINS = ["garena123-git"];

function evidenceApiPath(evidence) {
  const ref = String((evidence && evidence.reference) || "");
  let m = new RegExp("^https://github\\.com/" + EVIDENCE_REPO + "/pull/(\\d+)#pullrequestreview-(\\d+)$").exec(ref);
  if (m) return { type: "review", path: "/repos/" + EVIDENCE_REPO + "/pulls/" + Number(m[1]) + "/reviews/" + Number(m[2]) };
  m = new RegExp("^https://github\\.com/" + EVIDENCE_REPO + "/(?:pull|issues)/(\\d+)#issuecomment-(\\d+)$").exec(ref);
  if (m) return { type: "comment", path: "/repos/" + EVIDENCE_REPO + "/issues/comments/" + Number(m[2]) };
  m = new RegExp("^https://github\\.com/" + EVIDENCE_REPO + "/(?:pull|issues)/(\\d+)#discussion_r-?(\\d+)$").exec(ref);
  if (m) return { type: "review-comment", path: "/repos/" + EVIDENCE_REPO + "/pulls/comments/" + Number(m[2]) };
  return null;
}

// fetchJson(path) -> parsed JSON (throws on HTTP error). Injected in tests.
async function verifyEvidence(evidence, kind, fetchJson) {
  const formatErrors = validateEvidence(evidence, "evidence", kind);
  if (formatErrors.length) return { ok: false, errors: formatErrors };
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
  if (target.type === "review" && record.state !== "APPROVED") {
    errors.push("PRレビューevidenceのstateがAPPROVEDではありません: " + record.state);
  }
  return {
    ok: errors.length === 0,
    errors,
    canonical_key: normalizeEvidenceReference(evidence.reference),
    author_login: login || null,
    state: record.state || null,
    submitted_at: record.submitted_at || record.created_at || null
  };
}

if (require.main === module) {
  const opt = {};
  const rest = process.argv.slice(2);
  for (let i = 0; i < rest.length; i++) if (rest[i].startsWith("--")) opt[rest[i].slice(2)] = rest[++i];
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
    verifyEvidence({ source: opt.source, reference: opt.reference }, opt.kind || "human", fetchJson)
      .then((r) => {
        process.stdout.write(JSON.stringify(r, null, 2) + "\n");
        if (!r.ok) process.exitCode = 1;
      })
      .catch((e) => { process.stderr.write("エラー: " + e.message + "\n"); process.exitCode = 1; });
  }
}

module.exports = { evidenceApiPath, verifyEvidence, HUMAN_GITHUB_LOGINS };
