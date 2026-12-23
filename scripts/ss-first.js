#!/usr/bin/env node
"use strict";
/*
 * SS-first narrative model: validation library + CLI.
 *
 * Design decisions (see docs/SS_FIRST_NARRATIVE_MODEL.md):
 * - Body length: 800-1500 Japanese characters is the target band.
 *   Outside the band is a WARNING; below 600 or above 1800 is an ERROR.
 * - Review kind is derived mechanically from reviewer_ai vs author_ai.
 *   Declaring a self-review as "peer" is an ERROR. Episode approval
 *   requires an actual peer approval (reviewer != author).
 * - Canon approval requires a recorded human approver. Automatic
 *   approval (approved status without human approval record) is an ERROR.
 * - Fact Ledger entries must match episode fact_extraction exactly,
 *   cite real beats, and use a fact type consistent with those beats.
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { validateWithSchema, loadSchemas } = require("./ss-first-schema");

const AUTHOR_AIS = ["ChatGPT", "Muse"];
const BEAT_TYPES = ["narration", "dialogue", "action", "inner_monologue"];
const FACT_TYPES = ["observed_event", "dialogue_fact", "knowledge_fact", "commitment_candidate", "relationship_event"];
const CARD_STATUSES = ["ready", "assigned", "draft", "peer_review", "approved", "revision_requested", "rejected", "cancelled"];
const EPISODE_STATUSES = ["draft", "peer_review", "approved", "revision_requested", "rejected"];
const CANON_STATUSES = ["experimental_noncanonical", "candidate", "approved", "rejected"];
const CUTOVER_SCOPES = ["production", "canon_writes", "legacy_slot"];
// External evidence: approval/review records are self-declared strings, not
// authentication. They must point at externally checkable evidence in THIS
// repository, so a third party (or CI, as the trust boundary) can verify
// that the referenced review/comment exists and who authored it. Free-form
// pointers (chat:/record:, other repositories, bare commit URLs) are not
// accepted: they cannot be bound to an authenticated actor or gate.
//   kind="peer"  -> GitHub PR review in garena123-git/seven-sisters only
//   kind="human" -> GitHub PR review or PR/issue comment in this repo only
const EVIDENCE_REPO = "garena123-git/seven-sisters";
const EVIDENCE_SOURCES = ["github-pr-review", "github-pr-comment"];
const EVIDENCE_KINDS = ["human", "peer"];
const EVIDENCE_PATTERNS = {
  "github-pr-review": new RegExp("^https://github\\.com/" + EVIDENCE_REPO + "/pull/\\d+#pullrequestreview-\\d+$"),
  "github-pr-comment": new RegExp("^https://github\\.com/" + EVIDENCE_REPO + "/(pull|issues)/\\d+#(issuecomment|discussion_r)-?\\d+$")
};
function validateEvidence(evidence, label, kind) {
  const errors = [];
  const ev = evidence || {};
  // kind is an enum, never a free-form string: an unknown kind (e.g. a
  // CLI typo like "peer-review") must fail closed instead of silently
  // falling through to the human branch and skipping the peer-only
  // source restriction. Omitted kind keeps the historical human default
  // for internal callers/tests that predate the parameter.
  if (kind !== undefined && !EVIDENCE_KINDS.includes(kind)) {
    errors.push(label + ": evidence kindは " + EVIDENCE_KINDS.join("/") + " のいずれかである必要があります: " + kind);
    return errors;
  }
  const allowed = kind === "peer" ? ["github-pr-review"] : EVIDENCE_SOURCES;
  if (!allowed.includes(ev.source)) {
    errors.push(label + ": evidence.sourceは " + allowed.join("/") + " のいずれかである必要があります（chat:/record:等の自己申告ポインタは不可）: " + ev.source);
    return errors;
  }
  const ref = ev.reference || "";
  if (!EVIDENCE_PATTERNS[ev.source].test(ref)) {
    errors.push(label + ": evidence.referenceは対象リポジトリ " + EVIDENCE_REPO + " の" + (ev.source === "github-pr-review" ? "PRレビュー（#pullrequestreview-<id>）" : "PR/issueコメント（#issuecomment-<id>等）") + "URLである必要があります: " + ref);
  }
  if (ev.recorded_at !== undefined && ev.recorded_at !== null && !isTimestamp(ev.recorded_at)) errors.push(label + ": evidence.recorded_atが不正です。");
  return errors;
}
// Canonical evidence key: spelling variants of the same GitHub object
// (leading zeros, pull/ vs issues/, discussion_r with/without hyphen)
// must not bypass the one-evidence-one-gate reuse check.
function normalizeEvidenceReference(reference) {
  const ref = String(reference || "");
  let m = new RegExp("^https://github\\.com/" + EVIDENCE_REPO + "/pull/(\\d+)#pullrequestreview-(\\d+)$").exec(ref);
  if (m) return "github-pr-review:" + Number(m[1]) + ":" + Number(m[2]);
  m = new RegExp("^https://github\\.com/" + EVIDENCE_REPO + "/(?:pull|issues)/(\\d+)#(issuecomment|discussion_r)-?(\\d+)$").exec(ref);
  if (m) return "github-pr-comment:" + Number(m[1]) + ":" + m[2] + ":" + Number(m[3]);
  return ref;
}
// Approver names are compared after normalization (NFKC full-width folding,
// zero-width removal, whitespace/case) and human approval is allowlist-only:
// a blocklist cannot enumerate every AI-name variant or invented name.
function normalizeApproverName(name) {
  return String(name || "").normalize("NFKC").replace(/[\u200b-\u200d\ufeff]/g, "")
    .trim().replace(/\s+/g, " ").toLowerCase();
}
const AI_APPROVER_NAMES = new Set(["chatgpt", "muse", "narrativegm", "gm"]);
function isAiApproverName(name) { return AI_APPROVER_NAMES.has(normalizeApproverName(name).replace(/\s/g, "")); }
// The only human who can approve canon/cutover in this project.
const HUMAN_APPROVER_ALLOWLIST = ["がれな", "garena", "garena123-git"];
function isAllowedHumanApprover(name) {
  return HUMAN_APPROVER_ALLOWLIST.includes(normalizeApproverName(name));
}
const CARD_TRANSITIONS = {
  ready: ["assigned", "cancelled"],
  assigned: ["draft", "cancelled"],
  draft: ["peer_review", "cancelled"],
  peer_review: ["approved", "revision_requested", "rejected"],
  revision_requested: ["draft", "rejected", "cancelled"],
  approved: [],
  rejected: [],
  cancelled: []
};
const EPISODE_TRANSITIONS = {
  draft: ["peer_review", "rejected"],
  peer_review: ["approved", "revision_requested", "rejected"],
  revision_requested: ["draft", "rejected"],
  approved: [],
  rejected: []
};
// Words that indicate a mere proposal / one-sided statement, not agreement.
const PROPOSAL_MARKERS = ["提案", "と言った", "と発言", "つもり", "かもしれない", "したらどう", "しませんか", "しない？", "しようか"];
const AGREEMENT_MARKERS = ["いいよ", "いいですよ", "うん", "分かった", "わかりました", "しましょう", "しよう", "約束", "決めた", "決めましょう", "お願いします", "ありがとう、そうする", "そうしよう"];
// Agreement detection must not fire on substrings of unrelated words
// (うんざり, しようか=proposal, 約束できない=refusal).
function hasAgreementMarker(text) {
  const t = String(text || "")
    .replace(/うんざり|うんと|うんち/g, "")
    .replace(/しようか/g, "")
    .replace(/約束(は)?できない|約束(は)?できません/g, "");
  return AGREEMENT_MARKERS.some((m) => t.includes(m));
}
const MOJIBAKE_PATTERNS = [
  /�/,                       // U+FFFD replacement character
  /ã[-¿]/,                  // UTF-8 read as Latin-1
  /â€[™œ“”]/,
  /縺|繧|譁|荳|螟|髢|逕|蜿|蛹|蟄/, // common Japanese mojibake kanji clusters
  /\?{3,}/                   // runs of question marks from lost encoding
];

function isText(v) { return typeof v === "string" && v.trim().length > 0; }
function isDate(v) {
  // Real calendar dates only: Date.parse rolls 2026-02-30 over to
  // March, so round-trip the components instead of trusting it.
  const m = typeof v === "string" && /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
function isTimestamp(v) {
  // ISO 8601 with explicit timezone only. Date.parse alone accepts
  // "2026/12/24", naive local times, and impossible dates (rolled
  // over); all of those make cross-record time ordering meaningless.
  const m = typeof v === "string"
    && /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.exec(v);
  if (!m || !isDate(m[1])) return false;
  if (+m[2] > 23 || +m[3] > 59 || (m[4] !== undefined && +m[4] > 59)) return false;
  if (m[5] !== "Z" && +m[5].slice(1, 3) > 14) return false;
  return Number.isFinite(Date.parse(v));
}
function timeBefore(a, b) {
  return isTimestamp(a) && isTimestamp(b) && Date.parse(a) < Date.parse(b);
}
function detectMojibake(text) {
  if (typeof text !== "string") return false;
  return MOJIBAKE_PATTERNS.some((re) => re.test(text));
}
function normalizeNumbers(text) {
  return String(text).replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}
const KANJI_DIGITS = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const KANJI_UNITS = { 十: 10, 百: 100, 千: 1000 };
function parseKanjiNumber(token) {
  // Compound kanji numerals: 二十三=23, 百五=105, 二百三十四=234, 千=1000, 一万二千=12000.
  let total = 0, section = 0, digit = 0, seen = false;
  for (const ch of token) {
    if (KANJI_DIGITS[ch] !== undefined) { digit = KANJI_DIGITS[ch]; seen = true; }
    else if (KANJI_UNITS[ch]) { section += (digit || 1) * KANJI_UNITS[ch]; digit = 0; seen = true; }
    else if (ch === "万") { total += ((section + digit) || 1) * 10000; section = 0; digit = 0; seen = true; }
    else return null;
  }
  return seen ? total + section + digit : null;
}
function extractNumbers(text) {
  const t = normalizeNumbers(text);
  const found = new Set();
  for (const m of t.matchAll(/\d+(?:\.\d+)?/g)) found.add(m[0]);
  // Kanji numerals (incl. compounds) before counters, normalized so 二十三人 == 23人.
  for (const m of t.matchAll(/([一二三四五六七八九十百千万]+)(?=[つ個枚人回日時分年月円本冊杯])/g)) {
    const v = parseKanjiNumber(m[1]);
    if (v !== null) found.add(String(v));
  }
  return [...found];
}
function canTransition(table, from, to) {
  return Array.isArray(table[from]) && table[from].includes(to);
}
// Canonical JSON (sorted keys) + sha256. Episode content_hash covers the
// story content only, so a body change without a version bump is detected.
// Ledger hash covers episode_id + facts. Review records both hashes; any
// later change invalidates the old review mechanically.
function canonicalJson(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((k) => JSON.stringify(k) + ":" + canonicalJson(value[k])).join(",") + "}";
  }
  return JSON.stringify(value);
}
function sha256Hex(text) { return crypto.createHash("sha256").update(text).digest("hex"); }
// Review-target payload: everything the peer reviewer is approving,
// including metadata (ids, author, continuity context), not just the body.
const EPISODE_HASH_FIELDS = ["episode_id", "story_card_id", "author_ai", "title", "game_date", "participants", "scenes", "continuity_refs", "fact_extraction"];
function computeEpisodeHash(episode) {
  const payload = {};
  for (const field of EPISODE_HASH_FIELDS) payload[field] = episode ? episode[field] : undefined;
  return sha256Hex(canonicalJson(payload));
}
function computeLedgerHash(ledger) {
  const { episode_id, facts } = ledger || {};
  return sha256Hex(canonicalJson({ episode_id, facts }));
}
const REQUIRED_FIELDS = {
  card: ["schema_version", "card_id", "idempotency_key", "game_date", "time_window", "participants", "location", "activity", "opening_state", "tone", "constraints", "avoid", "continuity_refs", "variety_tags", "status", "created_by", "created_at"],
  episode: ["schema_version", "episode_id", "idempotency_key", "story_card_id", "title", "game_date", "author_ai", "participants", "scenes", "continuity_refs", "fact_extraction", "canonical_status", "status", "version", "content_hash", "review", "created_at", "updated_at"],
  ledger: ["schema_version", "ledger_id", "episode_id", "canonical_status", "facts"],
  state: ["schema_version", "mode", "canon_writes_enabled", "legacy_slot_status", "author_rotation", "canon_approval_policy", "cutover_approval", "idempotency_reservations", "updated_at"]
};
const LEGACY_SLOT_STATUSES = ["paused_do_not_resume_without_user_approval", "running"];
function applySchema(errors, label, kind, obj, ctx) {
  const schemas = (ctx && ctx.schemas) || loadSchemas();
  const schema = schemas && schemas[kind];
  if (!schema) { errors.push(label + ": JSON Schema (ss_first_" + kind + ") が読み込めません。schema欠落はfail-closedでエラーです。"); return; }
  errors.push(...validateWithSchema(obj, schema, label));
}

function checkCommon(errors, label, obj, required) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) { errors.push(label + ": objectではありません。"); return false; }
  for (const key of required) if (obj[key] === undefined || obj[key] === null || obj[key] === "") errors.push(label + ": 必須フィールド " + key + " がありません。");
  return true;
}
function checkParticipants(errors, label, participants, characterIds) {
  if (!Array.isArray(participants) || participants.length < 2 || participants.length > 4) {
    errors.push(label + ": participantsは2〜4人である必要があります。");
    return;
  }
  if (new Set(participants).size !== participants.length) errors.push(label + ": participantsに重複があります。");
  if (characterIds) for (const id of participants) if (!characterIds.has(id)) errors.push(label + ": 実在しないcharacter_idです: " + id);
}
function checkContinuityRefs(errors, label, refs, knownRefs, ctx = {}, own = {}) {
  if (refs === undefined) return;
  if (!Array.isArray(refs)) { errors.push(label + ": continuity_refsは配列である必要があります。"); return; }
  for (const ref of refs) {
    if (!ref || !["episode", "fact", "interaction_event"].includes(ref.type) || !isText(ref.id)) {
      errors.push(label + ": continuity_refsの形式が不正です: " + JSON.stringify(ref));
      continue;
    }
    // Self-reference / circular reference is never a valid continuity anchor.
    if (ref.type === "episode" && own.episodeId && ref.id === own.episodeId) {
      errors.push(label + ": continuity_refsが自分自身のEpisodeを参照しています: " + ref.id);
      continue;
    }
    if (ref.type === "fact" && ctx.factInfoById && ctx.factInfoById.has(ref.id)) {
      const info = ctx.factInfoById.get(ref.id);
      if (own.episodeId && info.episodeId === own.episodeId) {
        errors.push(label + ": continuity_refsが自Episodeのfactを参照しています（循環）: " + ref.id);
        continue;
      }
      // Draft/rejected (experimental_noncanonical/rejected) facts are not
      // established continuity; only candidate/approved ledgers resolve.
      if (!["candidate", "approved"].includes(info.ledgerCanonical)) {
        errors.push(label + ": continuity_refsのfactはcandidate/approved台帳のもののみ参照できます（実際: " + info.ledgerCanonical + "）: " + ref.id);
        continue;
      }
    }
    if (ref.type === "episode" && ctx.episodeStatusById && ctx.episodeStatusById.has(ref.id)) {
      if (ctx.episodeStatusById.get(ref.id) !== "approved") {
        errors.push(label + ": continuity_refsのEpisodeはapproved状態のもののみ参照できます（実際: " + ctx.episodeStatusById.get(ref.id) + "）: " + ref.id);
        continue;
      }
    } else if (knownRefs && knownRefs[ref.type] && !knownRefs[ref.type].has(ref.id)) {
      errors.push(label + ": continuity_refsが解決できません: " + ref.type + ":" + ref.id);
    }
  }
}

function validateCard(card, ctx = {}) {
  const errors = [], warnings = [];
  const label = "card " + ((card && card.card_id) || "(unknown)");
  if (!checkCommon(errors, label, card, REQUIRED_FIELDS.card)) return { errors, warnings };
  applySchema(errors, label, "card", card, ctx);
  if (!/^SS-CARD-\d{4,}$/.test(card.card_id)) errors.push(label + ": card_id形式が不正です（SS-CARD-NNNN）。");
  if (!isDate(card.game_date)) errors.push(label + ": game_dateが不正です。");
  if (!isTimestamp(card.created_at)) errors.push(label + ": created_atが不正です。");
  checkParticipants(errors, label, card.participants, ctx.characterIds);
  if (!CARD_STATUSES.includes(card.status)) errors.push(label + ": statusが不正です: " + card.status);
  if (card.assigned_author_ai !== undefined && card.assigned_author_ai !== null && !AUTHOR_AIS.includes(card.assigned_author_ai)) errors.push(label + ": assigned_author_aiが不正です: " + card.assigned_author_ai);
  if (["assigned", "draft", "peer_review", "approved", "revision_requested"].includes(card.status) && !AUTHOR_AIS.includes(card.assigned_author_ai)) errors.push(label + ": status=" + card.status + " にはassigned_author_aiが必要です。");
  if (!Array.isArray(card.constraints) || card.constraints.length === 0) errors.push(label + ": constraintsが空です。");
  if (!Array.isArray(card.variety_tags) || card.variety_tags.length === 0) warnings.push(label + ": variety_tagsが空です（多様性管理に必要）。");
  checkContinuityRefs(errors, label, card.continuity_refs, ctx.knownRefs, ctx, {});
  for (const field of ["location", "activity", "opening_state"]) if (detectMojibake(card[field])) errors.push(label + ": " + field + "に文字化けが疑われます。");
  return { errors, warnings };
}

function episodeBeats(episode) {
  const beats = [];
  for (const scene of (episode && episode.scenes) || []) for (const beat of scene.beats || []) beats.push({ scene_id: scene.scene_id, ...beat });
  return beats;
}
function episodeBodyText(episode) {
  return episodeBeats(episode).map((b) => b.text || "").join("\n");
}

function validateEpisode(episode, ctx = {}) {
  const errors = [], warnings = [];
  const label = "episode " + ((episode && episode.episode_id) || "(unknown)");
  if (!checkCommon(errors, label, episode, REQUIRED_FIELDS.episode)) return { errors, warnings };
  applySchema(errors, label, "episode", episode, ctx);
  if (episode.content_hash !== computeEpisodeHash(episode)) {
    errors.push(label + ": content_hashが本文から再計算したhashと一致しません（version更新を伴わない本文変更、またはhash未更新）。");
  }
  if (!/^SS-EP-\d{4,}$/.test(episode.episode_id)) errors.push(label + ": episode_id形式が不正です（SS-EP-NNNN）。");
  if (!/^SS-CARD-\d{4,}$/.test(episode.story_card_id)) errors.push(label + ": story_card_id形式が不正です。");
  if (!isDate(episode.game_date)) errors.push(label + ": game_dateが不正です。");
  if (!AUTHOR_AIS.includes(episode.author_ai)) errors.push(label + ": author_aiが不正です: " + episode.author_ai);
  if (!EPISODE_STATUSES.includes(episode.status)) errors.push(label + ": statusが不正です: " + episode.status);
  if (!CANON_STATUSES.includes(episode.canonical_status)) errors.push(label + ": canonical_statusが不正です: " + episode.canonical_status);
  if (!Number.isInteger(episode.version) || episode.version < 1) errors.push(label + ": versionが不正です。");
  checkParticipants(errors, label, episode.participants, ctx.characterIds);
  checkContinuityRefs(errors, label, episode.continuity_refs, ctx.knownRefs, ctx, { episodeId: episode.episode_id });
  const participants = new Set(episode.participants || []);
  const beats = episodeBeats(episode);
  if (!Array.isArray(episode.scenes) || episode.scenes.length === 0) errors.push(label + ": scenesが空です。");
  const beatIds = new Set();
  let dialogueCount = 0;
  for (const beat of beats) {
    if (!isText(beat.beat_id)) errors.push(label + ": beat_idのないbeatがあります。");
    else if (beatIds.has(beat.beat_id)) errors.push(label + ": beat_idが重複しています: " + beat.beat_id);
    else beatIds.add(beat.beat_id);
    if (!BEAT_TYPES.includes(beat.type)) errors.push(label + ": beat typeが不正です: " + beat.type);
    if (!isText(beat.text)) errors.push(label + ": textが空のbeatがあります: " + beat.beat_id);
    if (detectMojibake(beat.text)) errors.push(label + ": beat " + beat.beat_id + " に文字化けが疑われます。");
    if (beat.type === "dialogue") {
      dialogueCount++;
      if (!participants.has(beat.speaker_id)) errors.push(label + ": speaker_idがparticipants外です: " + beat.speaker_id + " (" + beat.beat_id + ")");
      if (beat.character_id !== undefined && beat.character_id !== beat.speaker_id) errors.push(label + ": dialogue beatのcharacter_idがspeaker_idと一致しません: " + beat.beat_id);
    }
    if (beat.type === "narration" && (beat.speaker_id !== undefined || beat.character_id !== undefined)) {
      errors.push(label + ": narration beatにspeaker_id/character_idは付けられません（actor水増し防止）: " + beat.beat_id);
    }
    if ((beat.type === "action" || beat.type === "inner_monologue") && beat.speaker_id !== undefined) {
      errors.push(label + ": " + beat.type + " beatにspeaker_idは付けられません: " + beat.beat_id);
    }
    if ((beat.type === "action" || beat.type === "inner_monologue") && beat.character_id !== undefined && !participants.has(beat.character_id)) {
      errors.push(label + ": character_idがparticipants外です: " + beat.character_id + " (" + beat.beat_id + ")");
    }
    if (beat.type === "inner_monologue" && !participants.has(beat.character_id)) errors.push(label + ": inner_monologueにはparticipants内のcharacter_idが必要です: " + beat.beat_id);
  }
  const bodyLength = [...episodeBodyText(episode).replace(/\s/g, "")].length;
  if (bodyLength < 600 || bodyLength > 1800) errors.push(label + ": 本文文字数が許容範囲外です（" + bodyLength + "字、許容600〜1800字）。");
  else if (bodyLength < 800 || bodyLength > 1500) warnings.push(label + ": 本文文字数が目標帯域外です（" + bodyLength + "字、目標800〜1500字）。");
  if (beats.length > 0 && dialogueCount / beats.length < 0.4) warnings.push(label + ": 会話beat比率が低めです（" + dialogueCount + "/" + beats.length + "）。");
  if (!Array.isArray(episode.fact_extraction) || episode.fact_extraction.length < 1 || episode.fact_extraction.length > 5) errors.push(label + ": fact_extractionは1〜5件である必要があります。");
  for (const fact of episode.fact_extraction || []) if (detectMojibake(fact)) errors.push(label + ": fact_extractionに文字化けが疑われます: " + fact);

  // Review: kind is derived mechanically; declaration must match reality.
  const review = episode.review || {};
  const derivedKind = review.reviewer_ai ? (review.reviewer_ai === episode.author_ai ? "self" : "peer") : null;
  if (review.declared_review_kind !== undefined && review.declared_review_kind !== null) {
    if (!["self", "peer"].includes(review.declared_review_kind)) errors.push(label + ": declared_review_kindが不正です: " + review.declared_review_kind);
    else if (derivedKind && review.declared_review_kind !== derivedKind) {
      errors.push(label + ": 自己レビューをpeerレビューとして申告しています（author=" + episode.author_ai + ", reviewer=" + review.reviewer_ai + "）。");
    }
  }
  if (review.reviewer_ai !== undefined && review.reviewer_ai !== null && !AUTHOR_AIS.includes(review.reviewer_ai)) errors.push(label + ": reviewer_aiが不正です: " + review.reviewer_ai);
  const reviewStatuses = ["not_reviewed", "self_reviewed", "peer_approved", "peer_changes_requested"];
  if (!reviewStatuses.includes(review.status)) errors.push(label + ": review.statusが不正です: " + review.status);
  if (review.status === "peer_approved" || review.status === "peer_changes_requested") {
    if (derivedKind !== "peer") errors.push(label + ": " + review.status + " にはauthorと異なるreviewer_aiが必要です（自己承認は不可）。");
    if (!isTimestamp(review.reviewed_at)) errors.push(label + ": peerレビューにはreviewed_atが必要です。");
    if (review.reviewed_version !== episode.version) errors.push(label + ": reviewed_versionが現行versionと一致しません（旧版への承認は無効）。");
    const expectedDecision = review.status === "peer_approved" ? "approve" : "request_changes";
    if (review.decision !== expectedDecision) errors.push(label + ": " + review.status + " にはreview.decision=" + expectedDecision + " が必須です。");
    if (review.reviewed_episode_hash !== episode.content_hash) errors.push(label + ": reviewed_episode_hashが現行content_hashと一致しません（レビュー後の本文変更により旧レビューは無効）。");
    if (!/^[0-9a-f]{64}$/.test(review.reviewed_ledger_hash || "")) errors.push(label + ": peerレビューにはreviewed_ledger_hash（レビュー時点の台帳hash）が必要です。");
    if (!review.evidence || !isTimestamp(review.evidence.recorded_at)) {
      errors.push(label + ": peerレビューには外部証跡 review.evidence {source, reference, recorded_at} が必須です（reviewer_ai文字列は自己申告であり実AI認証ではないため）。");
    } else {
      errors.push(...validateEvidence(review.evidence, label + " review.evidence", "peer"));
    }
  }
  if (review.status === "self_reviewed" && derivedKind !== "self") errors.push(label + ": self_reviewedなのにreviewer_aiがauthorと異なります。");
  if (episode.status === "approved" && review.status !== "peer_approved") errors.push(label + ": episode承認にはpeer_approvedレビューが必要です。");
  if (!isTimestamp(episode.created_at) || !isTimestamp(episode.updated_at)) {
    errors.push(label + ": created_at/updated_atはタイムゾーン付きISO8601である必要があります。");
  } else if (timeBefore(episode.updated_at, episode.created_at)) {
    errors.push(label + ": updated_atがcreated_atより前です（時刻の前後関係が不正）。");
  }
  if (review.reviewed_at && timeBefore(review.reviewed_at, episode.created_at)) {
    errors.push(label + ": review.reviewed_atがepisode created_atより前です（作成前のレビューは不可）。");
  }
  if (review.evidence && review.evidence.recorded_at && timeBefore(review.evidence.recorded_at, episode.created_at)) {
    errors.push(label + ": review.evidence.recorded_atがepisode created_atより前です。");
  }
  // Canonical status is bound to the lifecycle: candidate/approved/rejected
  // are only reachable through peer approval (+ human decision for the
  // latter two, enforced against the ledger). A draft episode claiming
  // canonical approval would bypass every gate for downstream readers
  // that look at the episode side only.
  if (episode.canonical_status !== "experimental_noncanonical"
      && !(episode.status === "approved" && review.status === "peer_approved" && review.decision === "approve")) {
    errors.push(label + ": canonical_status=" + episode.canonical_status + " にはEpisodeのapproved + peer_approved（decision=approve）が必要です。");
  }
  if (episode.status === "peer_review" && review.status === "peer_approved") warnings.push(label + ": peer承認済みですがstatusがpeer_reviewのままです。");
  return { errors, warnings };
}

function validateLedger(ledger, episode, ctx = {}) {
  const errors = [], warnings = [];
  const label = "ledger " + ((ledger && ledger.ledger_id) || "(unknown)");
  if (!checkCommon(errors, label, ledger, REQUIRED_FIELDS.ledger)) return { errors, warnings };
  applySchema(errors, label, "ledger", ledger, ctx);
  if (!CANON_STATUSES.includes(ledger.canonical_status)) errors.push(label + ": canonical_statusが不正です: " + ledger.canonical_status);
  if (!episode) { errors.push(label + ": 対応するepisodeが見つかりません: " + ledger.episode_id); return { errors, warnings }; }
  if (ledger.episode_id !== episode.episode_id) errors.push(label + ": episode_idが対応episodeと一致しません。");
  // Lifecycle gates (fail-closed): candidate requires an approved,
  // peer-approved episode; approved additionally requires human approval.
  const peerApproved = episode.status === "approved" && episode.review && episode.review.status === "peer_approved" && episode.review.decision === "approve";
  if (ledger.canonical_status === "candidate" && !peerApproved) {
    errors.push(label + ": candidateは対応Episodeがapprovedかつpeer_approved（decision=approve）の場合のみ許可されます。");
  }
  if (episode.review && (episode.review.status === "peer_approved" || episode.review.status === "peer_changes_requested")) {
    if (episode.review.reviewed_ledger_hash !== computeLedgerHash(ledger)) {
      errors.push(label + ": reviewed_ledger_hashが現行台帳hashと一致しません（レビュー後の台帳変更により旧レビューは無効）。");
    }
  }
  // Episode and ledger canonical_status must agree exactly; otherwise a
  // reader of either side alone sees a different canon state (gate bypass).
  if (episode.canonical_status !== ledger.canonical_status) {
    errors.push(label + ": Episodeと台帳のcanonical_statusが一致しません（episode=" + episode.canonical_status + ", ledger=" + ledger.canonical_status + "）。");
  }
  // Canon decision: human approver record is mandatory for both approved
  // and rejected; no auto-approval, no unrecorded rejection.
  if (ledger.canonical_status === "approved" || ledger.canonical_status === "rejected") {
    const a = ledger.approval || {};
    if (a.approver_type !== "human" || !isText(a.approver) || !isAllowedHumanApprover(a.approver) || !isTimestamp(a.approved_at) || a.decision !== ledger.canonical_status) {
      errors.push(label + ": 正史" + (ledger.canonical_status === "approved" ? "承認" : "却下") + "にはallowlist内（" + HUMAN_APPROVER_ALLOWLIST.join("/") + "）の人間の判断記録（approver_type=human, approver, approved_at, decision=" + ledger.canonical_status + "）が必須です。自動承認は禁止です。");
    }
    // Approval is bound to the exact content it decided on: swapping the
    // body/facts after approval (even with hashes recomputed), flipping
    // the decision, or reusing a dormant approval for different content
    // invalidates it.
    if (a.episode_hash !== episode.content_hash || a.ledger_hash !== computeLedgerHash(ledger)) {
      errors.push(label + ": approvalが対象内容に束縛されていません（approval.episode_hash / approval.ledger_hash が現行hashと一致必須。承認後の差し替え・休眠承認の再利用は不可）。");
    }
    // Record != authentication: approval must cite external evidence
    // (e.g. an authenticated GitHub PR review) a third party can check.
    if (!a.evidence) errors.push(label + ": 正史判断には外部証跡 approval.evidence {source, reference} が必須です（承認者名の文字列だけでは本人認証になりません）。");
    else errors.push(...validateEvidence(a.evidence, label + " approval.evidence", "human"));
    if (!peerApproved) {
      errors.push(label + ": " + ledger.canonical_status + "には対応EpisodeのPeer承認（approved + peer_approved + decision=approve）が必須です。");
    }
    if (a.approved_at && episode.review && timeBefore(a.approved_at, episode.review.reviewed_at)) {
      errors.push(label + ": approval.approved_atがPeerレビュー時刻より前です（時刻の前後関係が不正）。");
    }
  }
  if ((ledger.canonical_status === "candidate" || ledger.canonical_status === "experimental_noncanonical")
      && ledger.approval && ["approved", "rejected"].includes(ledger.approval.decision)) {
    errors.push(label + ": canonical_status=" + ledger.canonical_status + " なのに判断記録 decision=" + ledger.approval.decision + " があります（不整合）。");
  }
  const facts = Array.isArray(ledger.facts) ? ledger.facts : [];
  if (facts.length < 1 || facts.length > 5) errors.push(label + ": factsは1〜5件である必要があります。");
  // fact_extraction must match ledger texts exactly (same order).
  const ledgerTexts = facts.map((f) => f.text);
  const extraction = episode.fact_extraction || [];
  if (JSON.stringify(ledgerTexts) !== JSON.stringify(extraction)) {
    errors.push(label + ": 台帳textとepisode fact_extractionが完全一致しません。");
  }
  const beats = episodeBeats(episode);
  const beatById = new Map(beats.map((b) => [b.beat_id, b]));
  const body = episodeBodyText(episode);
  const bodyNumbers = new Set(extractNumbers(body));
  const factIds = new Set();
  for (const fact of facts) {
    const fl = label + " " + (fact.fact_id || "(no id)");
    if (!isText(fact.fact_id) || factIds.has(fact.fact_id)) errors.push(fl + ": fact_idがないか重複しています。");
    factIds.add(fact.fact_id);
    const epNum = /^SS-EP-(\d+)$/.exec(episode.episode_id || "");
    if (epNum && isText(fact.fact_id) && !new RegExp("^SS-FACT-" + epNum[1] + "-\\d{2}$").test(fact.fact_id)) {
      errors.push(fl + ": fact_idのEpisode番号が対応Episodeと一致しません: " + fact.fact_id + " (episode " + episode.episode_id + ")");
    }
    if (!FACT_TYPES.includes(fact.type)) errors.push(fl + ": typeが不正です: " + fact.type);
    if (!isText(fact.text)) errors.push(fl + ": textが空です。");
    if (detectMojibake(fact.text)) errors.push(fl + ": 文字化けが疑われます: " + fact.text);
    const sourceIds = Array.isArray(fact.source_beat_ids) ? fact.source_beat_ids : [];
    if (sourceIds.length === 0) errors.push(fl + ": source_beat_idsが空です（出典beat必須）。");
    if (new Set(sourceIds).size !== sourceIds.length) errors.push(fl + ": source_beat_idsに重複があります。");
    const sourceBeats = [];
    for (const id of sourceIds) {
      const beat = beatById.get(id);
      if (!beat) errors.push(fl + ": source_beat_idsが実在しないbeatを指しています: " + id);
      else sourceBeats.push(beat);
    }
    const sourceTypes = new Set(sourceBeats.map((b) => b.type));
    if (fact.type === "dialogue_fact" && !sourceTypes.has("dialogue")) errors.push(fl + ": dialogue_factにはdialogue beatの出典が必要です。");
    if (fact.type === "observed_event" && sourceBeats.length > 0 && [...sourceTypes].every((t) => t === "inner_monologue")) errors.push(fl + ": observed_eventの出典がinner_monologueのみです（観察可能な出来事ではありません）。");
    if (fact.type === "knowledge_fact") {
      const m = /^(episode|fact|interaction_event|character):(.+)$/.exec(fact.source_ref || "");
      if (!m) errors.push(fl + ": knowledge_factには解決可能なsource_ref（episode:/fact:/interaction_event:/character: の接頭辞付きID）が必須です。台詞だけから知識状態を確定しないでください。");
      else if (m[1] === "character") {
        if (ctx.characterIds && !ctx.characterIds.has(m[2])) errors.push(fl + ": knowledge_fact source_refが実在しないcharacterを指しています: " + fact.source_ref);
        else if (!(episode.participants || []).includes(m[2])) errors.push(fl + ": knowledge_fact source_refが非参加者を指しています: " + fact.source_ref);
      } else if (m[1] === "episode" && m[2] === episode.episode_id) {
        errors.push(fl + ": knowledge_fact source_refが自Episodeを参照しています（自己引用）: " + fact.source_ref);
      } else if (m[1] === "fact" && m[2] === fact.fact_id) {
        errors.push(fl + ": knowledge_fact source_refが自分自身を参照しています（自己引用）: " + fact.source_ref);
      } else if (m[1] === "fact" && ctx.factInfoById && ctx.factInfoById.has(m[2])) {
        const info = ctx.factInfoById.get(m[2]);
        if (info.episodeId === episode.episode_id) errors.push(fl + ": knowledge_fact source_refが自Episodeのfactを参照しています（循環）: " + fact.source_ref);
        else if (info.ledgerCanonical !== "approved") errors.push(fl + ": knowledge_fact source_refのfactはapproved台帳のもののみ参照できます（実際: " + info.ledgerCanonical + "）: " + fact.source_ref);
      } else if (m[1] === "episode" && ctx.episodeCanonicalById && ctx.episodeCanonicalById.has(m[2])) {
        if (ctx.episodeCanonicalById.get(m[2]) !== "approved") errors.push(fl + ": knowledge_fact source_refのEpisodeはcanonical approvedのもののみ参照できます（実際: " + ctx.episodeCanonicalById.get(m[2]) + "）: " + fact.source_ref);
      } else if (ctx.knownRefs && ctx.knownRefs[m[1]] && !ctx.knownRefs[m[1]].has(m[2])) {
        errors.push(fl + ": knowledge_fact source_refが解決できません: " + fact.source_ref);
      }
    }
    if (fact.type === "relationship_event") {
      const actors = new Set(sourceBeats.map((b) => b.type === "dialogue" ? b.speaker_id : (b.type === "action" || b.type === "inner_monologue") ? b.character_id : null).filter(Boolean));
      if (actors.size < 2) errors.push(fl + ": relationship_eventには2人以上が関与する出典beatが必要です。");
    }
    if (fact.type === "commitment_candidate") {
      const agreementIds = Array.isArray(fact.agreement_beat_ids) ? fact.agreement_beat_ids : [];
      if (new Set(agreementIds).size !== agreementIds.length) errors.push(fl + ": agreement_beat_idsに重複があります。");
      const agreementBeats = agreementIds.map((id) => beatById.get(id)).filter(Boolean);
      if (agreementIds.length !== agreementBeats.length) errors.push(fl + ": agreement_beat_idsが実在しないbeatを指しています。");
      for (const id of agreementIds) if (!sourceIds.includes(id)) errors.push(fl + ": agreement_beat_idsはsource_beat_idsに含まれている必要があります: " + id);
      const speakers = new Set(agreementBeats.filter((b) => b.type === "dialogue").map((b) => b.speaker_id));
      if (speakers.size < 2) errors.push(fl + ": commitment_candidateには異なる2人の合意beat（agreement_beat_ids）が必要です。単独発言・提案を約束として分類しないでください。");
      const agreementText = agreementBeats.map((b) => b.text || "").join("\n");
      if (speakers.size >= 2 && !hasAgreementMarker(agreementText)) errors.push(fl + ": agreement_beat_idsに合意を示す表現が見つかりません。");
      // Both sides: a proposal by one speaker and an agreement marker from
      // a different speaker are required (one-sided assent is not mutual).
      const beatOrder = new Map(beats.map((b, i) => [b.beat_id, i]));
      const dialogueAgreement = agreementBeats.filter((b) => b.type === "dialogue")
        .sort((x, y) => beatOrder.get(x.beat_id) - beatOrder.get(y.beat_id));
      if (dialogueAgreement.length >= 2) {
        const firstSpeaker = dialogueAgreement[0].speaker_id;
        const otherAgrees = dialogueAgreement.slice(1).some((b) => b.speaker_id !== firstSpeaker && hasAgreementMarker(b.text));
        if (!otherAgrees) errors.push(fl + ": commitment_candidateには提案者とは別の参加者の合意表現が必要です（双方の明確な合意）。");
      }
      if (PROPOSAL_MARKERS.some((m) => (fact.text || "").includes(m)) && !/(合意|約束|決めた|決まった)/.test(fact.text || "")) {
        errors.push(fl + ": 提案・発言を約束（commitment_candidate）と誤分類しています: " + fact.text);
      }
    }
    // Numbers in the fact must exist in the body.
    for (const n of extractNumbers(fact.text || "")) {
      if (!bodyNumbers.has(n)) errors.push(fl + ": 本文にない数値が台帳に混入しています: " + n);
    }
    // Names of non-participant characters must not appear from nowhere.
    if (ctx.characterNames) {
      const participants = new Set(episode.participants || []);
      for (const [id, names] of Object.entries(ctx.characterNames)) {
        if (participants.has(id)) continue;
        for (const name of names) {
          if (name && (fact.text || "").includes(name) && !body.includes(name)) {
            errors.push(fl + ": 本文にない人物名が台帳に混入しています: " + name);
          }
        }
      }
    }
  }
  return { errors, warnings };
}

function auditHash(entry) {
  const { hash, ...rest } = entry;
  return crypto.createHash("sha256").update(JSON.stringify(rest)).digest("hex");
}
function verifyAuditLog(auditLog) {
  const errors = [];
  const entries = auditLog && Array.isArray(auditLog.entries) ? auditLog.entries : null;
  if (!entries) return { errors: ["audit_log: entries配列がありません。"] };
  let prevHash = null;
  entries.forEach((entry, i) => {
    const label = "audit_log entry " + (entry.seq !== undefined ? entry.seq : i);
    if (entry.seq !== i + 1) errors.push(label + ": seqが連番ではありません（追記専用違反の疑い）。");
    if ((entry.prev_hash || null) !== prevHash) errors.push(label + ": prev_hashが前entryと一致しません（過去entry改変の疑い）。");
    if (entry.hash !== auditHash(entry)) errors.push(label + ": hashが一致しません（entry改変の疑い）。");
    if (!isTimestamp(entry.recorded_at)) errors.push(label + ": recorded_atが不正です。");
    // Note: recorded_at monotonicity is NOT enforced. Operator clocks
    // and explicit --at timestamps can legitimately go backwards;
    // seq + hash chain, not wall time, order the log.
    if (!isText(entry.action)) errors.push(label + ": actionがありません。");
    if (!isKnownActor(entry.actor)) errors.push(label + ": actorが必須であり、既知のactor（ChatGPT / Muse / NarrativeGM / human:<allowlist内承認者>）である必要があります: " + entry.actor);
    prevHash = entry.hash;
  });
  return { errors };
}
const KNOWN_ACTORS = ["ChatGPT", "Muse", "NarrativeGM"];
function isKnownActor(actor) {
  return KNOWN_ACTORS.includes(actor)
    || (typeof actor === "string" && actor.startsWith("human:") && isAllowedHumanApprover(actor.slice(6)));
}
function appendAuditEntry(auditLog, fields) {
  if (!isKnownActor(fields.actor)) throw new Error("audit actorが不正です: " + fields.actor);
  const entries = auditLog.entries || [];
  const entry = {
    seq: entries.length + 1,
    recorded_at: fields.recorded_at,
    actor: fields.actor,
    action: fields.action,
    target_id: fields.target_id || null,
    detail: fields.detail || "",
    prev_hash: entries.length ? entries[entries.length - 1].hash : null
  };
  entry.hash = auditHash(entry);
  return { ...auditLog, entries: [...entries, entry] };
}

function validateState(state, ctx = {}) {
  const errors = [], warnings = [];
  if (!state || typeof state !== "object" || Array.isArray(state)) return { errors: ["ss-first/state.json: objectではありません（欠落はfail-closedでエラー）。"], warnings };
  // Schema first (fail-closed): unknown fields, wrong types (e.g.
  // canon_writes_enabled:"true"), and enum violations are errors, not
  // silently ignored. Semantic gate checks below run on top.
  applySchema(errors, "state", "state", state, ctx);
  if (typeof state.canon_writes_enabled !== "boolean") errors.push("state: canon_writes_enabledは真偽値である必要があります: " + JSON.stringify(state.canon_writes_enabled));
  if (!["design_implementation_not_cutover", "pilot", "production"].includes(state.mode)) errors.push("state: modeが不正です: " + state.mode);
  const approval = state.cutover_approval || null;
  let approvalScopes = [];
  if (approval) {
    if (approval.approver_type !== "human" || !isText(approval.approver) || !isAllowedHumanApprover(approval.approver) || !isTimestamp(approval.approved_at)) {
      errors.push("state: cutover_approvalは {approver_type:human, approver(allowlist内: " + HUMAN_APPROVER_ALLOWLIST.join("/") + "), approved_at, scopes, bound_scopes, target, evidence} 形式である必要があります。");
    }
    // Bound to the exact scopes and target state it approved: expanding
    // scopes or flipping mode/canon/legacy later under the same record
    // (dormant-approval reuse) is refused. The approval must also be
    // applied in the same state it describes; a dormant approval sitting
    // in a pre-cutover state is not a reusable blank cheque.
    const boundScopes = Array.isArray(approval.bound_scopes) ? [...approval.bound_scopes].sort() : null;
    const scopesSorted = Array.isArray(approval.scopes) ? [...approval.scopes].sort() : null;
    if (!boundScopes || JSON.stringify(boundScopes) !== JSON.stringify(scopesSorted)) {
      errors.push("state: cutover_approval.bound_scopesがscopesと一致しません（承認後のscope拡張は不可）。");
    }
    const target = approval.target || {};
    if (target.mode !== state.mode || target.canon_writes_enabled !== state.canon_writes_enabled
        || target.legacy_slot_status !== state.legacy_slot_status) {
      errors.push("state: cutover_approval.targetが現在のstate（mode/canon_writes_enabled/legacy_slot_status）と一致しません（休眠承認の再利用・承認後の状態変更は不可）。");
    }
    if (!Array.isArray(approval.scopes) || approval.scopes.length === 0 || approval.scopes.some((x) => !CUTOVER_SCOPES.includes(x))) {
      errors.push("state: cutover_approval.scopesは権限配列（" + CUTOVER_SCOPES.join("/") + " の部分集合）である必要があります。自由記述scopeは不可です: " + JSON.stringify(approval.scopes || approval.scope));
    } else approvalScopes = approval.scopes;
    // No dormant approvals: every scope in the record must already be
    // active in this exact state. An approval whose target merely
    // describes the current pre-cutover state (so target binding passes)
    // must not sit in state.json waiting to be reused by a later direct
    // edit that flips mode/canon/legacy. The legitimate procedure is to
    // land the approval record and the state change it authorizes in the
    // same commit; a scope may only exist once its state is in effect.
    const scopeActive = {
      production: state.mode === "production",
      canon_writes: state.canon_writes_enabled === true,
      legacy_slot: state.legacy_slot_status !== "paused_do_not_resume_without_user_approval"
    };
    for (const scope of approvalScopes) {
      if (!scopeActive[scope]) {
        errors.push("state: cutover_approvalに休眠scope " + scope + " が含まれています（scopeに対応する状態が有効でないstateに承認記録を置くことは不可。承認と状態変更は同一コミットで反映してください）。");
      }
    }
    if (!approval.evidence) errors.push("state: cutover_approvalには外部証跡 evidence {source, reference} が必須です（承認記録は認証ではありません）。");
    else errors.push(...validateEvidence(approval.evidence, "state cutover_approval.evidence", "human"));
  }
  const hasScope = (scope) => approvalScopes.includes(scope);
  if (state.mode === "production" && !hasScope("production")) {
    errors.push("state: mode=productionにはscopesにproductionを含む人間の切替承認記録 cutover_approval が必須です（fail-closed）。");
  }
  if (state.canon_writes_enabled === true && !(state.mode === "production" && hasScope("production") && hasScope("canon_writes"))) {
    errors.push("state: canon_writes_enabled=trueはscopesにproductionとcanon_writesを含む切替承認のあるproductionでのみ許可されます。");
  }
  if (state.mode !== "production" && state.canon_writes_enabled !== false) errors.push("state: 切替前はcanon_writes_enabled=falseが必須です。");
  const legacy = state.legacy_slot_status;
  if (!LEGACY_SLOT_STATUSES.includes(legacy)) {
    errors.push("state: legacy_slot_statusはenum（" + LEGACY_SLOT_STATUSES.join("/") + "）の完全一致である必要があります: " + legacy);
  } else if (legacy !== "paused_do_not_resume_without_user_approval" && !hasScope("legacy_slot")) {
    errors.push("state: legacy_slot_status=" + legacy + "（再開）にはscopesにlegacy_slotを含む切替承認が必要です。");
  }
  // author_rotation is mandatory (fail-closed): without it the alternation
  // constraint silently disappears.
  const rotation = state.author_rotation;
  if (!rotation || typeof rotation !== "object" || Array.isArray(rotation)) {
    errors.push("state: author_rotationは必須オブジェクトです（欠落時は作者交代制約が無効化されるためfail-closed）。");
  } else {
    if (!Array.isArray(rotation.authors) || !AUTHOR_AIS.every((a) => rotation.authors.includes(a)) || rotation.authors.some((a) => !AUTHOR_AIS.includes(a)) || new Set(rotation.authors).size !== rotation.authors.length) {
      errors.push("state: author_rotation.authorsはChatGPTとMuseの両方を含む必要があります: " + JSON.stringify(rotation.authors));
    }
    if (!AUTHOR_AIS.includes(rotation.next_author_ai) || (Array.isArray(rotation.authors) && !rotation.authors.includes(rotation.next_author_ai))) {
      errors.push("state: author_rotation.next_author_aiはauthors内の作者である必要があります: " + rotation.next_author_ai);
    }
  }
  if (!state.canon_approval_policy || state.canon_approval_policy.requires_human_approver !== true || state.canon_approval_policy.auto_approval !== false) {
    errors.push("state: canon_approval_policyはrequires_human_approver=true / auto_approval=falseが必須です。");
  }
  if (state.updated_at !== undefined && state.updated_at !== null && !isTimestamp(state.updated_at)) {
    errors.push("state: updated_atはタイムゾーン付きISO8601である必要があります: " + state.updated_at);
  }
  if (state.idempotency_reservations !== undefined) {
    if (!Array.isArray(state.idempotency_reservations)) errors.push("state: idempotency_reservationsは配列である必要があります。");
    else {
      const keys = new Set();
      for (const r of state.idempotency_reservations) {
        if (!r || !isText(r.key) || !isText(r.action) || !isText(r.target_id) || !isTimestamp(r.reserved_at) || !isKnownActor(r.actor) || !["reserved", "consumed"].includes(r.status || "reserved")) errors.push("state: idempotency_reservationの形式が不正です: " + JSON.stringify(r));
        else if (r.consumed_at !== undefined && r.consumed_at !== null
            && (!isTimestamp(r.consumed_at) || timeBefore(r.consumed_at, r.reserved_at))) {
          errors.push("state: idempotency_reservation consumed_atがreserved_atより前/不正です: " + r.key);
        }
        else if (keys.has(r.key)) errors.push("state: idempotency_reservation keyが重複しています: " + r.key);
        else keys.add(r.key);
      }
    }
  }
  return { errors, warnings };
}

function validateWorkspace({ cards = [], episodes = [], ledgers = [], state = null, auditLog = null, characterIds = null, characterNames = null, knownRefs = null, loadErrors = [] } = {}) {
  const errors = [...loadErrors], warnings = [];
  const ctx = { characterIds, characterNames, knownRefs };
  // Known refs include workspace-internal ids when not supplied.
  const refs = {
    episode: new Set([...((knownRefs && knownRefs.episode) || []), ...episodes.map((e) => e.episode_id)]),
    fact: new Set([...((knownRefs && knownRefs.fact) || []), ...ledgers.flatMap((l) => (l.facts || []).map((f) => f.fact_id))]),
    interaction_event: new Set([...((knownRefs && knownRefs.interaction_event) || [])])
  };
  ctx.knownRefs = refs;
  ctx.episodeStatusById = new Map(episodes.map((e) => [e.episode_id, e.status]));
  ctx.episodeCanonicalById = new Map(episodes.map((e) => [e.episode_id, e.canonical_status]));
  ctx.factInfoById = new Map();
  for (const l of ledgers) for (const f of l.facts || []) {
    if (!ctx.factInfoById.has(f.fact_id)) ctx.factInfoById.set(f.fact_id, { ledgerCanonical: l.canonical_status, episodeId: l.episode_id });
  }
  for (const card of cards) { const r = validateCard(card, ctx); errors.push(...r.errors); warnings.push(...r.warnings); }
  for (const ep of episodes) { const r = validateEpisode(ep, ctx); errors.push(...r.errors); warnings.push(...r.warnings); }
  const episodeById = new Map(episodes.map((e) => [e.episode_id, e]));
  for (const ledger of ledgers) { const r = validateLedger(ledger, episodeById.get(ledger.episode_id), ctx); errors.push(...r.errors); warnings.push(...r.warnings); }
  // Uniqueness / idempotency across the whole workspace.
  const seen = new Map();
  const register = (kind, id) => {
    if (!id) return;
    if (seen.has(id)) errors.push("重複ID: " + id + "（" + seen.get(id) + " と " + kind + "）");
    else seen.set(id, kind);
  };
  for (const c of cards) { register("card", c.card_id); register("card idempotency_key", c.idempotency_key); }
  for (const e of episodes) { register("episode", e.episode_id); register("episode idempotency_key", e.idempotency_key); }
  for (const l of ledgers) register("ledger", l.ledger_id);
  // Card <-> episode <-> ledger lifecycle linkage (all mandatory).
  const cardById = new Map(cards.map((c) => [c.card_id, c]));
  const ledgerByEpisode = new Map();
  for (const l of ledgers) {
    if (ledgerByEpisode.has(l.episode_id)) errors.push("episode " + l.episode_id + ": 台帳が複数存在します。");
    ledgerByEpisode.set(l.episode_id, l);
  }
  const factIdOwners = new Map();
  for (const l of ledgers) for (const f of l.facts || []) {
    if (factIdOwners.has(f.fact_id)) errors.push("fact_idが複数台帳をまたいで重複しています: " + f.fact_id + "（" + factIdOwners.get(f.fact_id) + " / " + l.ledger_id + "）");
    else factIdOwners.set(f.fact_id, l.ledger_id);
  }
  const CARD_STATUS_FOR_EPISODE = {
    draft: ["assigned", "draft", "revision_requested"],
    peer_review: ["peer_review"],
    approved: ["approved"],
    revision_requested: ["revision_requested"],
    rejected: ["rejected", "peer_review"]
  };
  for (const ep of episodes) {
    const card = cardById.get(ep.story_card_id);
    if (!card) errors.push("episode " + ep.episode_id + ": story_card_idに対応するカードがありません: " + ep.story_card_id);
    if (!ledgerByEpisode.has(ep.episode_id)) errors.push("episode " + ep.episode_id + ": 対応するFact Ledgerがありません（台帳なしEpisodeは不可）。");
    if (card) {
      if (card.assigned_author_ai && card.assigned_author_ai !== ep.author_ai) errors.push("episode " + ep.episode_id + ": author_aiがカードのassigned_author_aiと一致しません。");
      if (JSON.stringify([...(card.participants || [])].sort()) !== JSON.stringify([...(ep.participants || [])].sort())) errors.push("episode " + ep.episode_id + ": participantsがカードと一致しません。");
      const allowed = CARD_STATUS_FOR_EPISODE[ep.status] || [];
      if (!allowed.includes(card.status)) errors.push("episode " + ep.episode_id + ": status=" + ep.status + " に対してカードstatus=" + card.status + " が不整合です。");
      if (ep.game_date !== card.game_date) errors.push("episode " + ep.episode_id + ": game_dateがカードと一致しません。");
    }
  }
  // One card -> at most one episode; an approved card without its episode
  // is a lifecycle break (direct-edit bypass of the ops transitions).
  const episodesByCard = new Map();
  for (const ep of episodes) {
    if (episodesByCard.has(ep.story_card_id)) errors.push("card " + ep.story_card_id + ": 対応Episodeが複数存在します（1カード1Episode）。");
    episodesByCard.set(ep.story_card_id, ep);
  }
  for (const card of cards) {
    if (card.status === "approved" && !episodesByCard.has(card.card_id)) {
      errors.push("card " + card.card_id + ": approvedですが対応Episodeがありません。");
    }
  }
  // Reference cycles of any length: continuity_refs / knowledge_fact
  // source_ref must form a DAG over card/episode/fact nodes (fact ->
  // owner episode and episode -> its card are implicit dependencies).
  // Self-reference checks alone miss A -> B -> A loops assembled by
  // direct edits, which would make "established continuity" circular.
  {
    const graph = new Map();
    const addEdge = (from, to) => {
      if (!from || !to) return;
      if (!graph.has(from)) graph.set(from, []);
      graph.get(from).push(to);
      if (!graph.has(to)) graph.set(to, []);
    };
    const refNode = (ref) => ref && ["episode", "fact"].includes(ref.type) && ref.id
      ? ref.type + ":" + ref.id : null;
    for (const card of cards) {
      for (const ref of card.continuity_refs || []) addEdge("card:" + card.card_id, refNode(ref));
    }
    for (const ep of episodes) {
      addEdge("episode:" + ep.episode_id, ep.story_card_id ? "card:" + ep.story_card_id : null);
      for (const ref of ep.continuity_refs || []) addEdge("episode:" + ep.episode_id, refNode(ref));
    }
    for (const l of ledgers) for (const f of l.facts || []) {
      addEdge("fact:" + f.fact_id, l.episode_id ? "episode:" + l.episode_id : null);
      const m = /^(episode|fact):(.+)$/.exec(f.source_ref || "");
      if (m) addEdge("fact:" + f.fact_id, m[1] + ":" + m[2]);
    }
    const color = new Map(); // 1 = on stack, 2 = done
    const stack = [];
    const reported = new Set();
    const visit = (node) => {
      color.set(node, 1);
      stack.push(node);
      for (const next of graph.get(node) || []) {
        if (color.get(next) === 1) {
          const cycle = stack.slice(stack.indexOf(next)).concat(next);
          const key = [...new Set(cycle)].sort().join(">");
          if (!reported.has(key)) {
            reported.add(key);
            errors.push("参照循環が検出されました（continuity_refs/source_refはDAGである必要があります）: " + cycle.join(" -> "));
          }
        } else if (!color.has(next)) visit(next);
      }
      stack.pop();
      color.set(node, 2);
    };
    for (const node of graph.keys()) if (!color.has(node)) visit(node);
  }
  // Author alternation, verified at workspace level so direct JSON edits
  // cannot bypass the ops assignment constraint: consecutive approved
  // episodes (episode_id order) must alternate authors, unless the later
  // card's assignment exception is recorded in the audit log. After an
  // approved episode, next_author_ai must point at the other author.
  // Rotation exceptions must be structured audit tokens binding the
  // card, the assigned author, the skipped next author, and a reason.
  // A bare "rotation_exception" mention in free text does not count.
  const exceptionByCard = new Map();
  for (const e of (auditLog && auditLog.entries) || []) {
    if (e.action !== "card_assigned" || typeof e.detail !== "string") continue;
    const tokens = new Map();
    for (const tok of e.detail.split(/\s+/).filter(Boolean)) {
      const i = tok.indexOf("=");
      if (i > 0 && !tokens.has(tok.slice(0, i))) tokens.set(tok.slice(0, i), tok.slice(i + 1));
    }
    const reasonMatch = /(?:^|\s)reason=(\S.*)$/.exec(e.detail);
    if (tokens.get("rotation_exception") === "yes"
        && AUTHOR_AIS.includes(tokens.get("assigned_author_ai"))
        && AUTHOR_AIS.includes(tokens.get("next_author_ai"))
        && tokens.get("assigned_author_ai") !== tokens.get("next_author_ai")
        && reasonMatch && reasonMatch[1].trim()) {
      exceptionByCard.set(e.target_id, {
        assigned: tokens.get("assigned_author_ai"), next: tokens.get("next_author_ai")
      });
    }
  }
  const approvedEpisodes = episodes.filter((e) => e.status === "approved")
    .sort((a, b) => String(a.episode_id).localeCompare(String(b.episode_id)));
  for (let i = 1; i < approvedEpisodes.length; i++) {
    const prev = approvedEpisodes[i - 1], cur = approvedEpisodes[i];
    const exception = exceptionByCard.get(cur.story_card_id);
    if (prev.author_ai === cur.author_ai
        && !(exception && exception.assigned === cur.author_ai && exception.next !== cur.author_ai)) {
      errors.push("episode " + cur.episode_id + ": 作者交代違反です（承認済みEpisodeが連続して " + cur.author_ai + " 作。例外は監査ログのrotation_exception記録が必要です）。");
    }
  }
  if (approvedEpisodes.length > 0 && state && state.author_rotation) {
    const last = approvedEpisodes[approvedEpisodes.length - 1];
    if (state.author_rotation.next_author_ai === last.author_ai) {
      errors.push("state: author_rotation.next_author_aiが直近承認Episode（" + last.episode_id + "）の作者 " + last.author_ai + " のままです（交代が記録されていません）。");
    }
  }
  // One evidence reference must not serve multiple gates: the same PR
  // review cannot simultaneously be the peer review, the human canon
  // approval, and the cutover approval.
  const evidenceUse = new Map();
  const registerEvidence = (gate, evidence) => {
    if (!evidence || !evidence.reference) return;
    const key = normalizeEvidenceReference(evidence.reference);
    if (evidenceUse.has(key)) {
      errors.push("evidence使い回し: " + evidence.reference + " が複数ゲートで使用されています（" + evidenceUse.get(key) + " / " + gate + "）。ゲートごとに別の外部証跡が必要です。");
    } else evidenceUse.set(key, gate);
  };
  for (const ep of episodes) if (ep.review) registerEvidence("peer review " + ep.episode_id, ep.review.evidence);
  for (const l of ledgers) if (l.approval) registerEvidence("canon decision " + l.ledger_id, l.approval.evidence);
  if (state && state.cutover_approval) registerEvidence("cutover approval", state.cutover_approval.evidence);
  // Audit correspondence: a canonical transition that exists only as
  // edited JSON, without the ops audit entries that produced it, is not
  // accepted. candidate/approved/rejected require review_recorded +
  // ledger_candidate (+ ledger_<decision> with approver/evidence binding).
  // Definition: canonical approved = human-approved canon candidate; it
  // does NOT itself write canon. Applying it to canonical records is
  // gated separately by canon_writes_enabled + cutover approval, so
  // approved may exist while canon_writes_enabled=false (pre-cutover),
  // but only with this audit trail. See design doc section 22.
  const auditEntries = (auditLog && auditLog.entries) || [];
  // Detail matching is token-exact, not substring: detail is a
  // space-separated list of key=value tokens (or a bare id), so
  // "approver=garena" must not match an entry recording
  // "approver=garena123-git".
  const hasAudit = (action, targetId, detailParts) => auditEntries.some((e) => {
    if (e.action !== action || e.target_id !== targetId) return false;
    const tokens = new Set(String(e.detail || "").split(/\s+/).filter(Boolean));
    return detailParts.every((part) => tokens.has(part));
  });
  for (const l of ledgers) {
    if (!["candidate", "approved", "rejected"].includes(l.canonical_status)) continue;
    const ep = episodeById.get(l.episode_id);
    if (!ep) continue;
    if (!hasAudit("review_recorded", ep.episode_id, ["reviewer=" + (ep.review && ep.review.reviewer_ai), "decision=approve"])) {
      errors.push("ledger " + l.ledger_id + ": canonical_status=" + l.canonical_status + " に対応する監査記録 review_recorded（" + ep.episode_id + "）がありません。");
    }
    if (!hasAudit("ledger_candidate", l.ledger_id, [ep.episode_id])) {
      errors.push("ledger " + l.ledger_id + ": canonical_status=" + l.canonical_status + " に対応する監査記録 ledger_candidate がありません。");
    }
    if (l.canonical_status === "approved" || l.canonical_status === "rejected") {
      const a = l.approval || {};
      const evidenceKey = a.evidence ? normalizeEvidenceReference(a.evidence.reference) : "";
      if (!hasAudit("ledger_" + l.canonical_status, l.ledger_id,
        ["approver=" + a.approver, "episode_hash=" + ep.content_hash, "evidence=" + evidenceKey])) {
        errors.push("ledger " + l.ledger_id + ": canonical_status=" + l.canonical_status + " に対応する監査記録 ledger_" + l.canonical_status + "（approver/episode_hash/evidence束縛）がありません。");
      }
    }
  }
  // Fail-closed: state.json / audit_log.json are mandatory.
  if (!state) errors.push("ss-first/state.jsonが欠落しています（fail-closed）。");
  else { const r = validateState(state); errors.push(...r.errors); warnings.push(...r.warnings); }
  if (!auditLog) errors.push("ss-first/audit_log.jsonが欠落しています（fail-closed）。");
  else errors.push(...verifyAuditLog(auditLog).errors);
  return { errors, warnings, counts: { cards: cards.length, episodes: episodes.length, ledgers: ledgers.length } };
}

function loadWorkspace(root) {
  // Fail-closed loading: a missing directory or a renamed/unknown file
  // (e.g. EP-0001.JSON) must surface as a validation error, never be
  // silently skipped — otherwise deleting/renaming records would make
  // validation pass over a smaller workspace. This mirrors the ops
  // loader (loadAll/listJson in ss-first-ops.js): same allowed names,
  // same regular-file requirements, so validate and ops never see
  // different workspaces. Symlinks/FIFOs/hardlinks are load errors,
  // never followed or read (a FIFO read would hang validation).
  const base = path.join(root, "ss-first");
  const loadErrors = [];
  const lstatOrNull = (f) => {
    try { return fs.lstatSync(f); } catch (e) { if (e.code === "ENOENT") return null; throw e; }
  };
  const regularError = (full, label) => {
    const st = lstatOrNull(full);
    if (!st) return label + ": 欠落しています（fail-closed）。";
    if (st.isSymbolicLink()) return label + ": symlinkは拒否されます（ツリー外参照防止）。";
    if (!st.isFile()) return label + ": 通常ファイルではありません（FIFO等特殊ファイル拒否）。";
    if (st.nlink > 1) return label + ": hardlinkされたファイルは拒否されます（ツリー外参照防止）。";
    return null;
  };
  const readJsonDir = (dir) => {
    const full = path.join(base, dir);
    const dirStat = lstatOrNull(full);
    if (!dirStat) { loadErrors.push("ss-first/" + dir + "/ディレクトリが欠落しています（fail-closed）。"); return []; }
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
      loadErrors.push("ss-first/" + dir + ": 通常ディレクトリではありません（fail-closed）。");
      return [];
    }
    const out = [];
    for (const f of fs.readdirSync(full).sort()) {
      if (f === "README.md") continue;
      if (!f.endsWith(".json")) { loadErrors.push("ss-first/" + dir + "/" + f + ": 未知のファイルです（.json以外は読み飛ばさずエラー）。"); continue; }
      const err = regularError(path.join(full, f), "ss-first/" + dir + "/" + f);
      if (err) { loadErrors.push(err); continue; }
      try { out.push(JSON.parse(fs.readFileSync(path.join(full, f), "utf8"))); }
      catch (e) { loadErrors.push("ss-first/" + dir + "/" + f + ": JSONとして読めません: " + e.message); }
    }
    return out;
  };
  const readJson = (name) => {
    const full = path.join(base, name);
    if (!lstatOrNull(full)) return null;
    const err = regularError(full, "ss-first/" + name);
    if (err) { loadErrors.push(err); return null; }
    try { return JSON.parse(fs.readFileSync(full, "utf8")); }
    catch (e) { loadErrors.push("ss-first/" + name + ": JSONとして読めません: " + e.message); return null; }
  };
  const baseStat = lstatOrNull(base);
  if (baseStat && (baseStat.isSymbolicLink() || !baseStat.isDirectory())) {
    loadErrors.push("ss-first: 通常ディレクトリではありません（fail-closed）。");
  } else if (baseStat) {
    const allowed = new Set(["README.md", "state.json", "audit_log.json", "cards", "episodes", "ledger", "evaluations"]);
    for (const f of fs.readdirSync(base).sort()) {
      if (allowed.has(f) || f.startsWith(".ops")) continue;
      loadErrors.push("ss-first/" + f + ": 未知のファイル/ディレクトリです（読み飛ばさずエラー）。");
    }
    // evaluations/ holds manually placed records ops never writes;
    // validate does not interpret them, but unknown/non-regular
    // entries there are still surfaced instead of silently ignored.
    const evalDir = path.join(base, "evaluations");
    const evalStat = lstatOrNull(evalDir);
    if (evalStat && (evalStat.isSymbolicLink() || !evalStat.isDirectory())) {
      loadErrors.push("ss-first/evaluations: 通常ディレクトリではありません（fail-closed）。");
    } else if (evalStat) {
      for (const f of fs.readdirSync(evalDir).sort()) {
        if (f === "README.md") continue;
        if (!f.endsWith(".json")) { loadErrors.push("ss-first/evaluations/" + f + ": 未知のファイルです（.json以外は読み飛ばさずエラー）。"); continue; }
        const err = regularError(path.join(evalDir, f), "ss-first/evaluations/" + f);
        if (err) loadErrors.push(err);
      }
    }
  }
  return {
    cards: readJsonDir("cards"),
    episodes: readJsonDir("episodes"),
    ledgers: readJsonDir("ledger"),
    state: readJson("state.json"),
    auditLog: readJson("audit_log.json"),
    loadErrors
  };
}

if (require.main === module) {
  const [command, rootArg] = process.argv.slice(2);
  const root = path.resolve(rootArg || path.join(__dirname, ".."));
  if (command === "validate") {
    const ws = loadWorkspace(root);
    // Character ids/names from canonical profiles (read-only).
    const characterIds = new Set(), characterNames = {};
    const profileFiles = [];
    const studentsDir = path.join(root, "characters", "students");
    if (fs.existsSync(studentsDir)) for (const f of fs.readdirSync(studentsDir)) if (f.endsWith(".json")) profileFiles.push(path.join(studentsDir, f));
    const teacher = path.join(root, "characters", "teacher.json");
    if (fs.existsSync(teacher)) profileFiles.push(teacher);
    for (const file of profileFiles) {
      const p = JSON.parse(fs.readFileSync(file, "utf8"));
      characterIds.add(p.character_id);
      const parts = String(p.name_ja || "").split(/\s+/).filter(Boolean);
      characterNames[p.character_id] = [parts.join(""), ...parts].filter(Boolean);
    }
    const interactionIds = new Set();
    const ilPath = path.join(root, "records", "interaction_log.json");
    if (fs.existsSync(ilPath)) {
      const il = JSON.parse(fs.readFileSync(ilPath, "utf8"));
      for (const e of [...(il.entries || []), ...(il.events || [])]) if (e.event_id) interactionIds.add(e.event_id);
    }
    const result = validateWorkspace({ ...ws, characterIds, characterNames, knownRefs: { interaction_event: interactionIds } });
    for (const w of result.warnings) process.stdout.write("警告: " + w + "\n");
    if (result.errors.length) {
      process.stderr.write("SS-first検証失敗 (" + result.errors.length + "件)\n- " + result.errors.join("\n- ") + "\n");
      process.exitCode = 1;
    } else {
      process.stdout.write("SS-first検証成功: カード" + result.counts.cards + "件 / エピソード" + result.counts.episodes + "件 / 台帳" + result.counts.ledgers + "件\n");
    }
  } else {
    process.stderr.write("使い方: node scripts/ss-first.js validate [repoRoot]\n");
    process.exitCode = 2;
  }
}

module.exports = {
  AUTHOR_AIS, BEAT_TYPES, FACT_TYPES, CARD_STATUSES, EPISODE_STATUSES, CANON_STATUSES,
  CARD_TRANSITIONS, EPISODE_TRANSITIONS,
  detectMojibake, extractNumbers, canTransition,
  validateCard, validateEpisode, validateLedger, validateState, validateWorkspace,
  episodeBeats, episodeBodyText, auditHash, verifyAuditLog, appendAuditEntry, loadWorkspace,
  computeEpisodeHash, computeLedgerHash, canonicalJson, REQUIRED_FIELDS, isKnownActor, KNOWN_ACTORS, parseKanjiNumber,
  CUTOVER_SCOPES, EVIDENCE_SOURCES, EVIDENCE_KINDS, EVIDENCE_REPO, validateEvidence, EPISODE_HASH_FIELDS,
  normalizeApproverName, isAiApproverName, LEGACY_SLOT_STATUSES,
  normalizeEvidenceReference, HUMAN_APPROVER_ALLOWLIST, isAllowedHumanApprover
};
