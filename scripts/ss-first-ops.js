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
const fs = require("node:fs");
const path = require("node:path");
const {
  AUTHOR_AIS, CARD_TRANSITIONS, EPISODE_TRANSITIONS, canTransition,
  validateWorkspace, computeEpisodeHash, computeLedgerHash,
  appendAuditEntry, isKnownActor
} = require("./ss-first");

function nowIso(opts) { return (opts && opts.at) || new Date().toISOString(); }
function requireActor(opts) {
  const actor = opts && opts.actor;
  if (!isKnownActor(actor)) throw new Error("actorが必須であり既知のactorである必要があります: " + actor);
  return actor;
}
function baseDir(root) { return path.join(root, "ss-first"); }
function readJson(file) { return JSON.parse(fs.readFileSync(file, "utf8")); }
function listJson(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort()
    .map((f) => ({ file: path.join(dir, f), data: readJson(path.join(dir, f)) }));
}
function loadAll(root) {
  const base = baseDir(root);
  const stateFile = path.join(base, "state.json");
  const auditFile = path.join(base, "audit_log.json");
  if (!fs.existsSync(stateFile)) throw new Error("ss-first/state.jsonが欠落しています（fail-closed）。");
  if (!fs.existsSync(auditFile)) throw new Error("ss-first/audit_log.jsonが欠落しています（fail-closed）。");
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
// Atomic multi-file write with rollback: write temp files first, rename
// all, and restore originals if any step fails.
function atomicWriteFiles(writes) {
  const backups = new Map();
  const temps = [];
  try {
    for (const { file, data } of writes) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      backups.set(file, fs.existsSync(file) ? fs.readFileSync(file) : null);
      const tmp = file + ".tmp-" + process.pid;
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
      temps.push({ tmp, file });
    }
    for (const { tmp, file } of temps) fs.renameSync(tmp, file);
  } catch (e) {
    for (const { tmp } of temps) { try { fs.unlinkSync(tmp); } catch (_) {} }
    for (const [file, content] of backups) {
      try {
        if (content === null) { if (fs.existsSync(file)) fs.unlinkSync(file); }
        else fs.writeFileSync(file, content);
      } catch (_) {}
    }
    throw e;
  }
}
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
  atomicWriteFiles([...writes, { file: ws.stateFile, data: ws.state }, { file: ws.auditFile, data: ws.auditLog }]);
}
function reserveKey(ws, key, action, opts) {
  if (!key) throw new Error("idempotency_keyが必須です。");
  ws.state.idempotency_reservations = ws.state.idempotency_reservations || [];
  const existing = ws.state.idempotency_reservations.find((r) => r.key === key);
  if (existing) throw new Error("idempotency_keyは既に予約済みです（二重実行防止）: " + key + " (" + existing.action + ")");
  const usedInRecords = [...ws.cards, ...ws.episodes].some((x) => x.data.idempotency_key === key);
  if (usedInRecords) throw new Error("idempotency_keyは既存レコードで使用済みです: " + key);
  ws.state.idempotency_reservations.push({ key, action, actor: requireActor(opts), reserved_at: nowIso(opts), status: "reserved" });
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
  reserveKey(ws, key, action, opts);
  commit(root, ws, [], { recorded_at: nowIso(opts), actor: requireActor(opts), action: "idempotency_reserved", target_id: key, detail: action });
  return { reserved: key };
}
function issueCard(root, card, opts = {}) {
  const ws = loadAll(root);
  reserveKey(ws, card.idempotency_key, "issue-card", opts);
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
  entry.data.status = "assigned";
  entry.data.assigned_author_ai = authorAi;
  commit(root, ws, [{ file: entry.file, data: entry.data }], { recorded_at: nowIso(opts), actor: requireActor(opts), action: "card_assigned", target_id: cardId, detail: "author=" + authorAi });
  return entry.data;
}
function registerEpisode(root, episode, ledger, opts = {}) {
  const ws = loadAll(root);
  reserveKey(ws, episode.idempotency_key, "register-episode", opts);
  const card = findCard(ws, episode.story_card_id);
  if (card.data.assigned_author_ai !== episode.author_ai) throw new Error("author_aiがカードのassigned_author_aiと一致しません。");
  transition(CARD_TRANSITIONS, card.data.status, "draft", "card " + card.data.card_id);
  episode.status = "draft";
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
  const ep = findEpisode(ws, episodeId);
  const card = findCard(ws, ep.data.story_card_id);
  const ledger = findLedger(ws, episodeId);
  if (ep.data.status !== "peer_review") throw new Error("レビュー登録はpeer_review状態でのみ可能です: " + ep.data.status);
  if (!AUTHOR_AIS.includes(review.reviewer_ai)) throw new Error("reviewer_aiが不正です: " + review.reviewer_ai);
  if (!["approve", "request_changes"].includes(review.decision)) throw new Error("decisionはapprove/request_changesである必要があります。");
  if (!review.evidence || !review.evidence.source || !review.evidence.reference) {
    throw new Error("Peerレビューには外部証跡 evidence {source, reference} が必須です（reviewer_ai文字列は自己申告であり実AI認証ではないため）。");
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
  let detail = "reviewer=" + review.reviewer_ai + " decision=" + review.decision;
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
  const ep = findEpisode(ws, episodeId);
  const led = findLedger(ws, episodeId);
  if (!(ep.data.status === "approved" && ep.data.review.status === "peer_approved" && ep.data.review.decision === "approve")) {
    throw new Error("candidate化にはEpisodeのapproved + peer_approved（decision=approve）が必要です。");
  }
  led.data.canonical_status = "candidate";
  ep.data.canonical_status = "candidate";
  commit(root, ws, [{ file: led.file, data: led.data }, { file: ep.file, data: ep.data }],
    { recorded_at: nowIso(opts), actor: requireActor(opts), action: "ledger_candidate", target_id: led.data.ledger_id, detail: episodeId });
  return led.data;
}
function approveLedger(root, episodeId, approval, opts = {}) {
  const ws = loadAll(root);
  const ep = findEpisode(ws, episodeId);
  const led = findLedger(ws, episodeId);
  if (!approval || approval.approver_type !== "human" || !approval.approver || !["approved", "rejected"].includes(approval.decision)) {
    throw new Error("正史承認には人間の承認者記録 {approver_type:human, approver, decision} が必須です。");
  }
  if (led.data.canonical_status !== "candidate") throw new Error("承認はcandidate状態の台帳に対してのみ可能です: " + led.data.canonical_status);
  led.data.approval = { ...approval, approved_at: approval.approved_at || nowIso(opts) };
  led.data.canonical_status = approval.decision;
  ep.data.canonical_status = approval.decision;
  commit(root, ws, [{ file: led.file, data: led.data }, { file: ep.file, data: ep.data }],
    { recorded_at: nowIso(opts), actor: requireActor(opts), action: "ledger_" + approval.decision, target_id: led.data.ledger_id, detail: "approver=" + approval.approver });
  return led.data;
}

if (require.main === module) {
  const [command, ...rest] = process.argv.slice(2);
  const opt = {};
  for (let i = 0; i < rest.length; i++) if (rest[i].startsWith("--")) opt[rest[i].slice(2)] = rest[++i];
  const root = path.resolve(opt.root || path.join(__dirname, ".."));
  const opts = { actor: opt.actor, at: opt.at };
  const input = opt.input ? readJson(path.resolve(opt.input)) : null;
  try {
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
      default:
        process.stderr.write("使い方: node scripts/ss-first-ops.js <reserve|issue-card|assign|register-episode|submit-review|record-review|revise-episode|ledger-candidate|approve-ledger> --actor <actor> [--root dir] [--input file.json] [--card id] [--episode id] [--author ai] [--key k] [--action a]\n");
        process.exitCode = 2;
    }
    if (result) process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  } catch (e) {
    process.stderr.write("エラー: " + e.message + "\n");
    process.exitCode = 1;
  }
}

module.exports = {
  reserve, issueCard, assignCard, registerEpisode, submitForReview,
  recordReview, reviseEpisode, setLedgerCandidate, approveLedger,
  atomicWriteFiles, loadAll
};
