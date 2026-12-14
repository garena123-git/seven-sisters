#!/usr/bin/env node
"use strict";

const CHARACTERS = [
  { id: "student_A", owner: "ChatGPT" },
  { id: "student_B", owner: "ChatGPT" },
  { id: "student_C", owner: "ChatGPT" },
  { id: "teacher_T1", owner: "ChatGPT" },
  { id: "student_D", owner: "Muse" },
  { id: "student_E", owner: "Muse" },
  { id: "student_F", owner: "Muse" },
  { id: "student_G", owner: "Grok" }
];
const ALGORITHM_VERSION = "1.0";

function assertDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("日付はYYYY-MM-DDで指定してください。");
  const parsed = new Date(value + "T00:00:00.000Z");
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new Error("存在する日付を指定してください: " + value);
  }
}

function hashSeed(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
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

function generateSchedule(date, previousLastOwner = null) {
  assertDate(date);
  const owners = ["ChatGPT", "Muse", "Grok"];
  if (previousLastOwner !== null && !owners.includes(previousLastOwner)) {
    throw new Error("前日最終担当AIが不正です: " + previousLastOwner);
  }

  const order = seededOrder(date);
  const chosen = [];
  const used = new Set();

  function search(lastOwner, runLength) {
    if (chosen.length === CHARACTERS.length) return true;
    for (const character of order) {
      if (used.has(character.id)) continue;
      if (chosen.length === 0 && previousLastOwner && character.owner === previousLastOwner) continue;
      const nextRun = character.owner === lastOwner ? runLength + 1 : 1;
      if (nextRun > 2) continue;

      used.add(character.id);
      chosen.push(character);
      if (search(character.owner, nextRun)) return true;
      chosen.pop();
      used.delete(character.id);
    }
    return false;
  }

  if (!search(null, 0)) throw new Error("制約を満たす順列を生成できません。既存予定は変更せず、仕様を確認してください。");

  return {
    game_date: date,
    algorithm_version: ALGORITHM_VERSION,
    seed: hashSeed(date + "|rotation|" + ALGORITHM_VERSION),
    previous_day_last_owner: previousLastOwner,
    slots: chosen.map((character, index) => ({
      slot_index: index,
      turn_id: date + ":slot-" + String(index + 1).padStart(2, "0"),
      character_id: character.id,
      owner_ai: character.owner,
      status: "pending"
    }))
  };
}

function validateSchedule(schedule, expectedDate = null) {
  const errors = [];
  if (!schedule || typeof schedule !== "object") return ["scheduleがオブジェクトではありません。"];
  if (expectedDate && schedule.game_date !== expectedDate) errors.push("game_dateがキーと一致しません。");
  if (!Array.isArray(schedule.slots) || schedule.slots.length !== 8) return errors.concat(["slotsは8件必要です。"]);

  const expected = new Map(CHARACTERS.map(item => [item.id, item.owner]));
  const seen = new Set();
  const ownerCounts = { ChatGPT: 0, Muse: 0, Grok: 0 };
  let lastOwner = null;
  let runLength = 0;

  schedule.slots.forEach((slot, index) => {
    if (slot.slot_index !== index) errors.push("slot_indexが連番ではありません: " + index);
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

  if (seen.size !== 8) errors.push("8人全員が一度ずつ含まれていません。");
  if (ownerCounts.ChatGPT !== 4 || ownerCounts.Muse !== 3 || ownerCounts.Grok !== 1) {
    errors.push("担当AIの枠数が4/3/1ではありません。");
  }
  if (schedule.previous_day_last_owner && schedule.slots[0].owner_ai === schedule.previous_day_last_owner) {
    errors.push("前日最終枠と当日最初枠が同じ担当AIです。");
  }
  return errors;
}

if (require.main === module) {
  try {
    const date = process.argv[2];
    const previous = process.argv[3] || null;
    if (!date) throw new Error("使用法: node scripts/rotation.js YYYY-MM-DD [前日最終AI]");
    const schedule = generateSchedule(date, previous);
    const errors = validateSchedule(schedule, date);
    if (errors.length) throw new Error(errors.join("\n"));
    process.stdout.write(JSON.stringify(schedule, null, 2) + "\n");
  } catch (error) {
    process.stderr.write(error.message + "\n");
    process.exitCode = 1;
  }
}

module.exports = { ALGORITHM_VERSION, CHARACTERS, generateSchedule, validateSchedule };
