"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateCard, validateEpisode, validateLedger, validateWorkspace,
  detectMojibake, appendAuditEntry, verifyAuditLog, canTransition, CARD_TRANSITIONS,
  computeEpisodeHash, computeLedgerHash
} = require("../scripts/ss-first");
const { suggestCards } = require("../scripts/ss-first-card");

const CHARACTER_IDS = new Set(["student_A", "student_B", "student_C", "student_D", "student_E", "student_F", "student_G", "teacher_T1"]);
const CHARACTER_NAMES = {
  student_A: ["桜庭乃々花", "桜庭", "乃々花"], student_B: ["白瀬澪", "白瀬", "澪"],
  student_C: ["天音ひより", "天音", "ひより"], student_D: ["久遠すみれ", "久遠", "すみれ"],
  student_E: ["小鳥遊ましろ", "小鳥遊", "ましろ"], student_F: ["神谷莉子", "神谷", "莉子"],
  student_G: ["水瀬透子", "水瀬", "透子"], teacher_T1: ["篠宮千紗", "篠宮", "千紗"]
};
const CTX = { characterIds: CHARACTER_IDS, characterNames: CHARACTER_NAMES, knownRefs: { interaction_event: new Set(["INT-2026-05-05-A-G-03"]) } };

// Build a body of ~900 chars from dialogue beats (pilot-sized fixture).
function makeBeats() {
  const lines = [
    ["student_D", "では、確認しますね。フィナンシェが三つ、クッキーが四枚。私たちは四人です。"],
    ["student_F", "はい、解決。あたしクッキー派。"],
    ["student_D", "莉子さん、それは解決ではなく先取りです。"],
    ["student_F", "先取りも立派な決断だって。ね、ましろ？"],
    ["student_E", "うん。莉子ちゃん、もう食べてるし。"],
    ["student_B", "すみれさん、フィナンシェが好きでしたよね。じゃあ、半分こしませんか。私と。"],
    ["student_D", "……はい。ありがたく。半分の大きさが同じになるように切りますね。"],
    ["student_F", "そこはきっちりなんだ。"],
    ["student_D", "公平さは大切です。次は、私が焼いてきます。今度は数を間違えないように。"],
    ["student_F", "じゃあ、あたしは味見係。ちゃんと残すって。たぶん。"],
    ["student_E", "味見で半分なくなりそう。"],
    ["student_B", "紅茶も、もう少しあります。急いで食べなくても大丈夫ですよ。"]
  ];
  const beats = [{ beat_id: "B01", type: "narration", text: "テーブルの中央には、焼き菓子の皿がひとつ。フィナンシェが三つ、クッキーが四枚。四人分としては、少しだけ計算が合わない。夕食後の寮ラウンジは、湯気と甘い香りで少しだけ緩んでいた。" }];
  lines.forEach(([speaker, text], i) => beats.push({ beat_id: "B" + String(i + 2).padStart(2, "0"), type: "dialogue", speaker_id: speaker, text }));
  // Pad narration to reach the 800-1500 band deterministically.
  let total = beats.reduce((a, b) => a + [...b.text].length, 0);
  const filler = "ましろの鉛筆がスケッチブックの端を走り、皿の上の菓子よりも四人の手元が多く描き込まれていく。誰も急いでいない時間が、テーブルの上に静かに積もっていた。";
  while (total < 850) {
    beats.push({ beat_id: "B" + String(beats.length + 1).padStart(2, "0"), type: "narration", text: filler });
    total += [...filler].length;
  }
  beats.push({ beat_id: "B" + String(beats.length + 1).padStart(2, "0"), type: "dialogue", speaker_id: "student_F", text: "じゃあ最後のクッキーは、明日の朝、早起きした人のものね。" });
  return beats;
}
function makeCard(overrides = {}) {
  return {
    schema_version: "1.0", card_id: "SS-CARD-0001", idempotency_key: "card-0001",
    game_date: "2026-05-06", time_window: "evening",
    participants: ["student_D", "student_B", "student_F", "student_E"],
    location: "寮ラウンジ", activity: "夕食後に残った焼き菓子を分ける",
    opening_state: "4人はすでにラウンジの同じテーブルを囲んでいる。",
    tone: ["軽い日常"], constraints: ["段取り描写から始めない"], avoid: ["待ち合わせの段取り"],
    continuity_refs: [{ type: "interaction_event", id: "INT-2026-05-05-A-G-03" }],
    variety_tags: ["dorm_lounge", "snack_sharing"], status: "peer_review",
    assigned_author_ai: "Muse", created_by: "NarrativeGM", created_at: "2026-12-23T21:00:00+09:00",
    ...overrides
  };
}
function makeEpisode(overrides = {}) {
  const ep = {
    schema_version: "1.0", episode_id: "SS-EP-0001", idempotency_key: "ep-0001",
    story_card_id: "SS-CARD-0001", title: "最後のひとつは、半分こ", game_date: "2026-05-06",
    author_ai: "Muse", participants: ["student_D", "student_B", "student_F", "student_E"],
    scenes: [{ scene_id: "S01", location: "寮ラウンジ", time_window: "evening", beats: makeBeats() }],
    continuity_refs: [],
    fact_extraction: [
      "夕食後、寮ラウンジで4人が焼き菓子を分けた。",
      "澪とすみれはフィナンシェを半分こした。",
      "すみれは次回、自分が焼き菓子を用意すると発言した。",
      "莉子が最後のクッキーを翌朝早起きした人のものにすると提案した。"
    ],
    canonical_status: "experimental_noncanonical", status: "peer_review", version: 1,
    review: { status: "not_reviewed", declared_review_kind: null, reviewer_ai: null, decision: null, notes: "", reviewed_at: null, reviewed_version: null, reviewed_episode_hash: null, reviewed_ledger_hash: null, evidence: null },
    created_at: "2026-12-23T21:05:00+09:00", updated_at: "2026-12-23T21:05:00+09:00",
    ...overrides
  };
  ep.content_hash = computeEpisodeHash(ep);
  return ep;
}
function makeLedger(overrides = {}) {
  return {
    schema_version: "1.0", ledger_id: "SS-LEDGER-0001", episode_id: "SS-EP-0001",
    canonical_status: "experimental_noncanonical", approval: null,
    facts: [
      { fact_id: "SS-FACT-0001-01", type: "observed_event", text: "夕食後、寮ラウンジで4人が焼き菓子を分けた。", source_beat_ids: ["B01"] },
      { fact_id: "SS-FACT-0001-02", type: "observed_event", text: "澪とすみれはフィナンシェを半分こした。", source_beat_ids: ["B07", "B08"] },
      { fact_id: "SS-FACT-0001-03", type: "dialogue_fact", text: "すみれは次回、自分が焼き菓子を用意すると発言した。", source_beat_ids: ["B10"] },
      { fact_id: "SS-FACT-0001-04", type: "dialogue_fact", text: "莉子が最後のクッキーを翌朝早起きした人のものにすると提案した。", source_beat_ids: ["B" + String(makeBeats().length).padStart(2, "0")] }
    ],
    ...overrides
  };
}

function makeState(overrides = {}) {
  return {
    schema_version: "1.0", mode: "design_implementation_not_cutover", canon_writes_enabled: false,
    legacy_slot_status: "paused_do_not_resume_without_user_approval", cutover_approval: null,
    author_rotation: { authors: ["ChatGPT", "Muse"], next_author_ai: "Muse" },
    canon_approval_policy: { requires_human_approver: true, auto_approval: false },
    idempotency_reservations: [], updated_at: "2026-12-23T21:30:00+09:00", ...overrides
  };
}
function makeAudit() {
  return appendAuditEntry({ schema_version: "1.0", entries: [] },
    { recorded_at: "2026-12-23T21:30:00+09:00", actor: "Muse", action: "started" });
}
function peerReview(ep, ledger) {
  return {
    status: "peer_approved", declared_review_kind: "peer", reviewer_ai: "ChatGPT", decision: "approve",
    notes: "ok", reviewed_at: "2026-12-23T22:00:00+09:00", reviewed_version: ep.version,
    reviewed_episode_hash: ep.content_hash, reviewed_ledger_hash: computeLedgerHash(ledger),
    evidence: { source: "github-pr-review", reference: "https://github.com/garena123-git/seven-sisters/pull/8#pullrequestreview-111111111", recorded_at: "2026-12-23T22:00:00+09:00" }
  };
}
function approvedEpisodeAndLedger() {
  const ledger = makeLedger({ canonical_status: "candidate" });
  const ep = makeEpisode({ status: "approved", canonical_status: "candidate" });
  ep.review = peerReview(ep, ledger);
  return { ep, ledger };
}

test("正常系: カード/エピソード/台帳が検証を通る", () => {
  assert.deepEqual(validateCard(makeCard(), CTX).errors, []);
  assert.deepEqual(validateEpisode(makeEpisode(), CTX).errors, []);
  assert.deepEqual(validateLedger(makeLedger(), makeEpisode(), CTX).errors, []);
  const ws = validateWorkspace({ cards: [makeCard()], episodes: [makeEpisode()], ledgers: [makeLedger()], state: makeState(), auditLog: makeAudit(), ...CTX });
  assert.deepEqual(ws.errors, []);
});

test("文字化け検出（パイロットLEDGER-002型）", () => {
  assert.equal(detectMojibake("透子は自���は写真を投稿しない"), true);
  const ep = makeEpisode();
  const ledger = makeLedger();
  ledger.facts[2].text = "すみれは自���は焼き菓子を用意すると発言した。";
  ep.fact_extraction[2] = ledger.facts[2].text;
  const r = validateLedger(ledger, ep, CTX);
  assert.ok(r.errors.some((e) => e.includes("文字化け")), r.errors.join("\n"));
});

test("自己レビューをpeerと申告したらerror（パイロット型）", () => {
  const ep = makeEpisode({
    status: "approved",
    review: { status: "peer_approved", declared_review_kind: "peer", reviewer_ai: "Muse", decision: "approve", notes: "", reviewed_at: "2026-12-23T22:00:00+09:00", reviewed_version: 1, reviewed_episode_hash: "0".repeat(64), reviewed_ledger_hash: "0".repeat(64), evidence: { source: "github-pr-review", reference: "https://github.com/garena123-git/seven-sisters/pull/8#pullrequestreview-111111111", recorded_at: "2026-12-23T22:00:00+09:00" } }
  });
  const r = validateEpisode(ep, CTX);
  assert.ok(r.errors.some((e) => e.includes("自己レビューをpeer")), r.errors.join("\n"));
  assert.ok(r.errors.some((e) => e.includes("自己承認は不可")), r.errors.join("\n"));
});

test("本物のpeer承認は通る", () => {
  const { ep, ledger } = approvedEpisodeAndLedger();
  assert.deepEqual(validateEpisode(ep, CTX).errors, []);
  assert.deepEqual(validateLedger(ledger, ep, CTX).errors, []);
});

test("台帳textとfact_extractionの不一致を検出", () => {
  const ledger = makeLedger();
  ledger.facts[0].text = "夕食後、寮ラウンジで4人がケーキを分けた。";
  const r = validateLedger(ledger, makeEpisode(), CTX);
  assert.ok(r.errors.some((e) => e.includes("完全一致しません")), r.errors.join("\n"));
});

test("提案をcommitment_candidateと誤分類したらerror", () => {
  const ep = makeEpisode();
  const ledger = makeLedger();
  ledger.facts[3] = { ...ledger.facts[3], type: "commitment_candidate" };
  const r = validateLedger(ledger, ep, CTX);
  assert.ok(r.errors.some((e) => e.includes("commitment_candidate")), r.errors.join("\n"));
});

test("相互合意のあるcommitment_candidateは通る", () => {
  const ep = makeEpisode();
  ep.scenes[0].beats.push(
    { beat_id: "BX1", type: "dialogue", speaker_id: "student_B", text: "明日もここで紅茶にしませんか。" },
    { beat_id: "BX2", type: "dialogue", speaker_id: "student_D", text: "いいですよ。約束しましょう。" }
  );
  ep.fact_extraction.push("澪とすみれは翌日の紅茶を約束した。");
  const ledger = makeLedger();
  ledger.facts.push({ fact_id: "SS-FACT-0001-05", type: "commitment_candidate", text: "澪とすみれは翌日の紅茶を約束した。", source_beat_ids: ["BX1", "BX2"], agreement_beat_ids: ["BX1", "BX2"] });
  assert.deepEqual(validateLedger(ledger, ep, CTX).errors, []);
});

test("knowledge_factは出典なしではerror", () => {
  const ep = makeEpisode();
  ep.fact_extraction[2] = "すみれは焼き菓子作りが得意だと知られている。";
  const ledger = makeLedger();
  ledger.facts[2] = { fact_id: "SS-FACT-0001-03", type: "knowledge_fact", text: ep.fact_extraction[2], source_beat_ids: ["B10"] };
  const r = validateLedger(ledger, ep, CTX);
  assert.ok(r.errors.some((e) => e.includes("knowledge_fact")), r.errors.join("\n"));
});

test("本文にない数値・人物名の混入を検出", () => {
  const ep = makeEpisode();
  ep.fact_extraction[0] = "夕食後、寮ラウンジで7人が焼き菓子を分け、千紗も同席した。";
  const ledger = makeLedger();
  ledger.facts[0].text = ep.fact_extraction[0];
  const r = validateLedger(ledger, ep, CTX);
  assert.ok(r.errors.some((e) => e.includes("数値")), r.errors.join("\n"));
  assert.ok(r.errors.some((e) => e.includes("人物名")), r.errors.join("\n"));
});

test("speakerがparticipants外ならerror / continuity_refs未解決はerror", () => {
  const ep = makeEpisode();
  ep.scenes[0].beats[1].speaker_id = "student_A";
  assert.ok(validateEpisode(ep, CTX).errors.some((e) => e.includes("participants外")));
  const card = makeCard({ continuity_refs: [{ type: "interaction_event", id: "INT-9999-99-99-X-X-99" }] });
  assert.ok(validateCard(card, CTX).errors.some((e) => e.includes("解決できません")));
});

test("重複idempotency_keyはerror", () => {
  const ws = validateWorkspace({ cards: [makeCard(), makeCard({ card_id: "SS-CARD-0002" })], episodes: [], ledgers: [], state: makeState(), auditLog: makeAudit(), ...CTX });
  assert.ok(ws.errors.some((e) => e.includes("重複ID")), ws.errors.join("\n"));
});

test("正史承認は人間承認者なしではerror", () => {
  const { ep } = approvedEpisodeAndLedger();
  const ledger = makeLedger({ canonical_status: "approved", approval: null });
  ep.review = peerReview(ep, ledger);
  const r = validateLedger(ledger, ep, CTX);
  assert.ok(r.errors.some((e) => e.includes("自動承認は禁止")), r.errors.join("\n"));
  const ok = makeLedger({ canonical_status: "approved" });
  ok.approval = { approver_type: "human", approver: "garena", decision: "approved", approved_at: "2026-12-24T09:00:00+09:00", episode_hash: ep.content_hash, ledger_hash: computeLedgerHash(ok), evidence: { source: "github-pr-review", reference: "https://github.com/garena123-git/seven-sisters/pull/8#pullrequestreview-123456789" } };
  ep.review = peerReview(ep, ok);
  ep.canonical_status = "approved";
  assert.deepEqual(validateLedger(ok, ep, CTX).errors, []);
});

test("監査ログhash chain: 追記は通り、改変は検出される", () => {
  let log = { schema_version: "1.0", entries: [] };
  log = appendAuditEntry(log, { recorded_at: "2026-12-23T21:30:00+09:00", actor: "Muse", action: "started" });
  log = appendAuditEntry(log, { recorded_at: "2026-12-23T22:00:00+09:00", actor: "ChatGPT", action: "reviewed", target_id: "SS-EP-0001" });
  assert.deepEqual(verifyAuditLog(log).errors, []);
  const tampered = JSON.parse(JSON.stringify(log));
  tampered.entries[0].detail = "書き換えた";
  assert.ok(verifyAuditLog(tampered).errors.length > 0);
});

test("状態遷移表", () => {
  assert.equal(canTransition(CARD_TRANSITIONS, "ready", "assigned"), true);
  assert.equal(canTransition(CARD_TRANSITIONS, "ready", "approved"), false);
  assert.equal(canTransition(CARD_TRANSITIONS, "approved", "draft"), false);
});

test("カード生成補助: 決定的で、履歴の偏りを避ける", () => {
  const history = [{ participants: ["student_D", "student_B", "student_F", "student_E"], location: "寮ラウンジ", activity: "焼き菓子や飲み物を分ける", variety_tags: ["dorm_lounge"] }];
  const ids = [...CHARACTER_IDS];
  const a = suggestCards({ history, characterIds: ids, seed: "test-seed", count: 3, gameDate: "2026-05-06" });
  const b = suggestCards({ history, characterIds: ids, seed: "test-seed", count: 3, gameDate: "2026-05-06" });
  assert.deepEqual(a, b);
  assert.equal(a.length, 3);
  for (const c of a) {
    assert.ok(c.participants.length >= 2 && c.participants.length <= 4);
    assert.equal(c.suggestion_only, true);
  }
});
