#!/usr/bin/env node
"use strict";
/*
 * Narrative GM card suggestion helper.
 * This tool only PROPOSES candidates that avoid recent repetition;
 * the Narrative GM makes the final decision and records the card.
 * Deterministic for a given seed + history.
 */
const fs = require("node:fs");
const path = require("node:path");
const { loadWorkspace } = require("./ss-first");

const LOCATIONS = ["寮ラウンジ", "中庭", "図書室の窓際", "食堂", "教室（放課後）", "音楽室の前", "美術室", "体育館の脇", "寮の洗濯場", "校舎の階段踊り場", "温室の前", "購買の前"];
const ACTIVITIES = [
  "焼き菓子や飲み物を分ける", "写真やスケッチを見比べる", "共同作業の手伝い（掃除・片付け）",
  "小さな競争や勝負ごと", "忘れ物・落とし物の持ち主探し", "部活や練習の見学と茶々入れ",
  "手作りの小物を試作する", "雨宿りしながら他愛ない話", "本や音楽のおすすめ交換",
  "行事の準備作業", "誰かの小さな失敗のリカバリー", "季節のものを観察する"
];
const TONES = [
  ["軽い日常", "からかい合い"], ["穏やか", "観察的"], ["少し意地の張り合い", "最後は笑い"],
  ["共同作業", "小さな失敗"], ["静かな親密さ"], ["競争心", "負けず嫌い"],
  ["世話焼き", "照れ隠し"], ["小さな秘密の共有"]
];
const CONSTRAINTS = [
  "小道具を1つ以上使う", "会話を中心にする", "最後に小さな未解決事項を残す",
  "段取り描写から始めない", "誰かが一度だけ言い淀むか話をそらす", "全員が的確に返さない場面を1つ入れる",
  "共同作業を一度だけ失敗させる", "誰かが少し意地を張る", "沈黙の間を1つ置く",
  "繰り返しの小ネタを1つ作るか拾う", "結末で選択をひとつだけ保留にする"
];
const AVOID = ["待ち合わせの段取り", "重大な恋愛関係の確定", "教師と生徒の恋愛対象化", "既存の確定記録と矛盾する予定・所在"];

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashSeed(str) {
  let h = 2166136261;
  for (const ch of String(str)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function pick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }
function sample(rng, arr, n) {
  const copy = [...arr];
  const out = [];
  while (out.length < n && copy.length) out.push(copy.splice(Math.floor(rng() * copy.length), 1)[0]);
  return out;
}

function historyStats(history) {
  const locationCount = new Map(), activityCount = new Map(), tagCount = new Map(), pairCount = new Map(), castCount = new Map();
  for (const item of history) {
    if (item.location) locationCount.set(item.location, (locationCount.get(item.location) || 0) + 1);
    if (item.activity) activityCount.set(item.activity, (activityCount.get(item.activity) || 0) + 1);
    for (const tag of item.variety_tags || []) tagCount.set(tag, (tagCount.get(tag) || 0) + 1);
    const ps = [...(item.participants || [])].sort();
    for (const p of ps) castCount.set(p, (castCount.get(p) || 0) + 1);
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const key = ps[i] + "+" + ps[j];
      pairCount.set(key, (pairCount.get(key) || 0) + 1);
    }
  }
  return { locationCount, activityCount, tagCount, pairCount, castCount };
}

function suggestCards({ history = [], characterIds = [], seed = "ss-first", count = 3, gameDate = null, timeWindow = "放課後" } = {}) {
  const rng = mulberry32(hashSeed(seed));
  const stats = historyStats(history);
  const candidates = [];
  const seenKeys = new Set();
  let guard = 0;
  while (candidates.length < count && guard++ < 500) {
    const size = 2 + Math.floor(rng() * 3); // 2-4
    // Weight cast selection toward less-used characters.
    // Deterministic ordering: usage count, then id (no rng inside sort).
    const weighted = [...characterIds].sort((a, b) => (stats.castCount.get(a) || 0) - (stats.castCount.get(b) || 0) || a.localeCompare(b));
    const participants = sample(rng, weighted.slice(0, Math.min(characterIds.length, size + 3)), size).sort();
    const location = pick(rng, LOCATIONS);
    const activity = pick(rng, ACTIVITIES);
    const key = participants.join(",") + "|" + location + "|" + activity;
    if (seenKeys.has(key)) continue;
    // Hard avoidance: no repeat of location, activity, or exact cast
    // from any of the most recent 3 history items.
    const recent = history.slice(-3);
    const recentCast = new Set(recent.map((h) => [...(h.participants || [])].sort().join(",")));
    if (recent.some((h) => h.location === location)) continue;
    if (recent.some((h) => h.activity === activity)) continue;
    if (recentCast.has(participants.join(","))) continue;
    seenKeys.add(key);
    // Novelty score: penalize repeated location/activity/pairs.
    let score = 100;
    score -= (stats.locationCount.get(location) || 0) * 15;
    score -= (stats.activityCount.get(activity) || 0) * 15;
    for (let i = 0; i < participants.length; i++) for (let j = i + 1; j < participants.length; j++) {
      score -= (stats.pairCount.get(participants[i] + "+" + participants[j]) || 0) * 10;
    }
    for (const p of participants) score -= (stats.castCount.get(p) || 0) * 3;
    const tone = pick(rng, TONES);
    const constraints = sample(rng, CONSTRAINTS, 3);
    if (!constraints.includes("段取り描写から始めない")) constraints[0] = "段取り描写から始めない";
    candidates.push({
      suggestion_only: true,
      game_date: gameDate,
      time_window: timeWindow,
      participants,
      location,
      activity,
      opening_state: participants.length + "人はすでに" + location + "に集まっている。（GMが具体化すること）",
      tone,
      constraints,
      avoid: [...AVOID],
      continuity_refs: [],
      variety_tags: [location, activity.split("（")[0]],
      novelty_score: score,
      rationale: "直近履歴との重複（場所・活動・ペア・出演回数）で減点した候補。最終決定はNarrative GMが行う。"
    });
  }
  return candidates.sort((a, b) => b.novelty_score - a.novelty_score);
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const opt = {};
  for (let i = 0; i < args.length; i++) if (args[i].startsWith("--")) opt[args[i].slice(2)] = args[++i];
  const root = path.resolve(opt.root || path.join(__dirname, ".."));
  const ws = loadWorkspace(root);
  const history = [...ws.cards, ...ws.episodes.map((e) => ({ participants: e.participants, location: e.scenes && e.scenes[0] && e.scenes[0].location, variety_tags: [] }))];
  const characterIds = [];
  const studentsDir = path.join(root, "characters", "students");
  if (fs.existsSync(studentsDir)) for (const f of fs.readdirSync(studentsDir).sort()) if (f.endsWith(".json")) characterIds.push(JSON.parse(fs.readFileSync(path.join(studentsDir, f), "utf8")).character_id);
  const teacher = path.join(root, "characters", "teacher.json");
  if (fs.existsSync(teacher)) characterIds.push(JSON.parse(fs.readFileSync(teacher, "utf8")).character_id);
  const suggestions = suggestCards({
    history, characterIds,
    seed: opt.seed || "ss-first",
    count: Number(opt.count || 3),
    gameDate: opt.date || null,
    timeWindow: opt.window || "放課後"
  });
  process.stdout.write(JSON.stringify(suggestions, null, 2) + "\n");
}

module.exports = { suggestCards, historyStats, LOCATIONS, ACTIVITIES, TONES, CONSTRAINTS };
