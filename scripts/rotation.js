#!/usr/bin/env node
"use strict";
const CHARACTERS = [
  { id: "student_A", owner: "ChatGPT" }, { id: "student_B", owner: "ChatGPT" },
  { id: "student_C", owner: "ChatGPT" }, { id: "teacher_T1", owner: "ChatGPT" },
  { id: "student_D", owner: "Muse" }, { id: "student_E", owner: "Muse" },
  { id: "student_F", owner: "Muse" }, { id: "student_G", owner: "Grok" }
];
const ALGORITHM_VERSION = "1.0";
function assertDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("日付はYYYY-MM-DDで指定してください。");
  const parsed = new Date(value + "T00:00:00.000Z");
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw new Error("存在する日付を指定してください: " + value);
}
function addDays(value, amount) {
  assertDate(value);
  const date = new Date(value + "T00:00:00.000Z");
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}
function hashSeed(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  return hash >>> 0;
}
function mulberry32(seed) {
  let state = seed >>> 0;
  return function random() {
    state += 0x6D2B79F5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
function seededOrder(date) {
  const values = CHARACTERS.slice();
  const random = mulberry32(hashSeed(date + "|rotation|" + ALGORITHM_VERSION));
  for (let i = values.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}
function generateSchedule(realDate, previousLastOwner = null, firstGameDate = realDate) {
  assertDate(realDate); assertDate(firstGameDate);
  const owners = ["ChatGPT", "Muse", "Grok"];
  if (previousLastOwner !== null && !owners.includes(previousLastOwner)) throw new Error("前日最終担当AIが不正です: " + previousLastOwner);
  const order = seededOrder(realDate), chosen = [], used = new Set();
  function search(lastOwner, runLength) {
    if (chosen.length === CHARACTERS.length) return true;
    for (const character of order) {
      if (used.has(character.id)) continue;
      if (chosen.length === 0 && previousLastOwner && character.owner === previousLastOwner) continue;
      const nextRun = character.owner === lastOwner ? runLength + 1 : 1;
      if (nextRun > 2) continue;
      used.add(character.id); chosen.push(character);
      if (search(character.owner, nextRun)) return true;
      chosen.pop(); used.delete(character.id);
    }
    return false;
  }
  if (!search(null, 0)) throw new Error("制約を満たす順列を生成できません。");
  const slots = chosen.map((character, index) => ({
    slot_index: index,
    turn_id: realDate + ":slot-" + String(index + 1).padStart(2, "0"),
    real_date: realDate,
    game_date: addDays(firstGameDate, index),
    character_id: character.id,
    owner_ai: character.owner,
    status: "pending"
  }));
  return {
    real_date: realDate, first_game_date: firstGameDate, last_game_date: slots[7].game_date,
    algorithm_version: ALGORITHM_VERSION, seed: hashSeed(realDate + "|rotation|" + ALGORITHM_VERSION),
    previous_day_last_owner: previousLastOwner, slots
  };
}
function validateSchedule(schedule, expectedRealDate = null) {
  const errors = [];
  if (!schedule || typeof schedule !== "object") return ["scheduleがオブジェクトではありません。"];
  if (expectedRealDate && schedule.real_date !== expectedRealDate) errors.push("real_dateがキーと一致しません。");
  try { assertDate(schedule.real_date); assertDate(schedule.first_game_date); } catch (error) { errors.push(error.message); }
  if (!Array.isArray(schedule.slots) || schedule.slots.length !== 8) return errors.concat(["slotsは8件必要です。"]);
  const expected = new Map(CHARACTERS.map(item => [item.id, item.owner]));
  const seen = new Set(), ownerCounts = { ChatGPT: 0, Muse: 0, Grok: 0 };
  let lastOwner = null, runLength = 0;
  schedule.slots.forEach((slot, index) => {
    if (slot.slot_index !== index) errors.push("slot_indexが連番ではありません: " + index);
    if (slot.real_date !== schedule.real_date) errors.push("slot.real_dateが不一致: " + index);
    if (slot.game_date !== addDays(schedule.first_game_date, index)) errors.push("game_dateが連続していません: slot " + index);
    if (slot.turn_id !== schedule.real_date + ":slot-" + String(index + 1).padStart(2, "0")) errors.push("turn_idが不正です: slot " + index);
    if (seen.has(slot.character_id)) errors.push("キャラクター重複: " + slot.character_id);
    seen.add(slot.character_id);
    const expectedOwner = expected.get(slot.character_id);
    if (!expectedOwner) errors.push("未知のキャラクター: " + slot.character_id);
    if (expectedOwner && slot.owner_ai !== expectedOwner) errors.push("担当AI不一致: " + slot.character_id);
    if (ownerCounts[slot.owner_ai] === undefined) errors.push("未知の担当AI: " + slot.owner_ai);
    else ownerCounts[slot.owner_ai] += 1;
    runLength = slot.owner_ai === lastOwner ? runLength + 1 : 1;
    if (runLength > 2) errors.push("同一AIが3枠以上連続しています。");
    lastOwner = slot.owner_ai;
  });
  if (schedule.slots[0].game_date !== schedule.first_game_date) errors.push("first_game_dateが先頭slotと不一致です。");
  if (schedule.slots[7].game_date !== schedule.last_game_date) errors.push("last_game_dateが末尾slotと不一致です。");
  if (seen.size !== 8) errors.push("8人全員が一度ずつ含まれていません。");
  if (ownerCounts.ChatGPT !== 4 || ownerCounts.Muse !== 3 || ownerCounts.Grok !== 1) errors.push("担当AIの枠数が4/3/1ではありません。");
  if (schedule.previous_day_last_owner && schedule.slots[0].owner_ai === schedule.previous_day_last_owner) errors.push("前日最終枠と当日最初枠が同じ担当AIです。");
  return errors;
}
if (require.main === module) {
  try {
    const realDate = process.argv[2], previous = process.argv[3] || null, firstGameDate = process.argv[4] || realDate;
    if (!realDate) throw new Error("使用法: node scripts/rotation.js REAL_DATE [前日最終AI] [FIRST_GAME_DATE]");
    const schedule = generateSchedule(realDate, previous, firstGameDate), errors = validateSchedule(schedule, realDate);
    if (errors.length) throw new Error(errors.join("\n"));
    process.stdout.write(JSON.stringify(schedule, null, 2) + "\n");
  } catch (error) { process.stderr.write(error.message + "\n"); process.exitCode = 1; }
}
module.exports = { ALGORITHM_VERSION, CHARACTERS, addDays, generateSchedule, validateSchedule };
