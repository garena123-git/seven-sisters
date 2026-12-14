#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { CHARACTERS, validateSchedule } = require("./rotation");

const ROOT = path.resolve(__dirname, "..");
const errors = [];
const jsonFiles = [];

function walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.isFile() && entry.name.endsWith(".json")) jsonFiles.push(full);
  }
}

function readJson(relativePath) {
  const full = path.join(ROOT, relativePath);
  try {
    return JSON.parse(fs.readFileSync(full, "utf8"));
  } catch (error) {
    errors.push(relativePath + ": JSON読み込み失敗: " + error.message);
    return null;
  }
}

function check(condition, message) {
  if (!condition) errors.push(message);
}

walk(ROOT);
const documents = new Map();
for (const full of jsonFiles) {
  const relative = path.relative(ROOT, full).split(path.sep).join("/");
  try {
    documents.set(relative, JSON.parse(fs.readFileSync(full, "utf8")));
  } catch (error) {
    errors.push(relative + ": JSON構文エラー: " + error.message);
  }
}

const profiles = CHARACTERS.map(character => {
  const relative = character.id === "teacher_T1"
    ? "characters/teacher.json"
    : "characters/students/" + character.id + ".json";
  const profile = documents.get(relative);
  check(Boolean(profile), relative + " がありません。");
  if (!profile) return null;
  check(profile.character_id === character.id, relative + ": character_id不一致。");
  check(profile.owner_ai === character.owner, relative + ": owner_ai不一致。");
  return profile;
}).filter(Boolean);

const studentProfiles = profiles.filter(profile => profile.role === "student");
const teacherProfiles = profiles.filter(profile => profile.role === "teacher");
check(studentProfiles.length === 7, "生徒プロフィールは7名必要です。");
check(teacherProfiles.length === 1, "教師プロフィールは1名必要です。");
check(studentProfiles.every(profile => profile.grade === 2 && profile.age >= 16 && profile.age <= 17),
  "生徒は高校2年生・16〜17歳で統一してください。");

const ownerCounts = studentProfiles.reduce((counts, profile) => {
  counts[profile.owner_ai] = (counts[profile.owner_ai] || 0) + 1;
  return counts;
}, {});
check(ownerCounts.ChatGPT === 3 && ownerCounts.Muse === 3 && ownerCounts.Grok === 1,
  "生徒の担当配分はChatGPT 3名、Muse 3名、Grok 1名が必要です。");
check(teacherProfiles[0] && teacherProfiles[0].owner_ai === "ChatGPT",
  "教師担当はChatGPTである必要があります。");

const roomConfig = documents.get("dormitory/room_assignments.json");
if (roomConfig) {
  const residents = roomConfig.rooms.flatMap(room => room.residents);
  check(residents.length === 7, "寮の居住生徒は合計7名必要です。");
  check(new Set(residents).size === residents.length, "寮の部屋割りに重複があります。");
  const expectedStudents = new Set(studentProfiles.map(profile => profile.character_id));
  check(residents.every(id => expectedStudents.has(id)), "寮に未知の人物が割り当てられています。");
  check([...expectedStudents].every(id => residents.includes(id)), "寮に未割当の生徒がいます。");
  for (const room of roomConfig.rooms) {
    check(room.residents.length <= room.capacity, room.id + " の定員を超えています。");
  }
}

const matrix = documents.get("relationships/relationship_matrix.json");
if (matrix) {
  check(Array.isArray(matrix.directional_relationships), "関係性はdirectional_relationships配列で管理してください。");
  check(Array.isArray(matrix.dimensions) && matrix.dimensions.length === 6, "関係性の6次元定義がありません。");
}

const state = documents.get("system/world_state.json");
const scheduleFile = documents.get("system/rotation_schedule.json");
if (state) {
  check(state.turns_per_real_day === 8 && state.game_days_per_real_day === 8,
    "1日8ターンの設定が一致しません。");
  check(state.date_advances_only_after_commit === true, "コミット後のみ日付を進める設定が必要です。");
}
if (scheduleFile) {
  check(scheduleFile.constraints.max_consecutive_same_ai === 2, "ローテーション連続上限が2ではありません。");
  const entries = Object.entries(scheduleFile.schedule_by_real_date || {}).sort(([a], [b]) => a.localeCompare(b));
  let priorLastOwner = null;
  let priorDate = null;
  for (const [date, schedule] of entries) {
    for (const message of validateSchedule(schedule, date)) errors.push(date + ": " + message);
    if (priorDate && schedule.previous_day_last_owner !== priorLastOwner) {
      errors.push(date + ": previous_day_last_ownerが直前に保存された日程と一致しません。");
    }
    priorDate = date;
    priorLastOwner = schedule.slots && schedule.slots.length ? schedule.slots[schedule.slots.length - 1].owner_ai : null;
  }
}

const publication = documents.get("system/publication_state.json");
if (publication) {
  check(publication.schema_version === "1.0", "publication_state.schema_versionが不正です。");
  check(typeof publication.deployment_enabled === "boolean", "deployment_enabledはbooleanである必要があります。");
  check(publication.policy && publication.policy.grok_may_deploy === false,
    "Grokのデプロイは禁止する必要があります。");
  check(publication.policy && publication.policy.deploy_only_during_non_grok_turn === true,
    "デプロイはGrok以外のターンに限定する必要があります。");
  check(publication.policy && publication.policy.deploy_includes_all_validated_main_commits === true,
    "デプロイは前回公開以降の全検証済みmainコミットを対象にする必要があります。");
  check(publication.policy && publication.policy.repository_commits_are_public_immediately === true,
    "Publicリポジトリのコミット公開に関する注意フラグが必要です。");
  if (publication.deployment_enabled === false) {
    check(publication.deployment_target === null, "デプロイ無効時のdeployment_targetはnullにしてください。");
  }
  check(publication.last_deployed_commit === null || /^[0-9a-f]{40}$/.test(publication.last_deployed_commit),
    "last_deployed_commitはnullまたは40桁のcommit SHAである必要があります。");
}

const history = documents.get("system/update_history.json");
if (history) {
  check(Array.isArray(history.committed_turns), "committed_turnsは配列である必要があります。");
  if (Array.isArray(history.committed_turns)) {
    const ids = history.committed_turns.map(turn => turn.turn_id);
    check(new Set(ids).size === ids.length, "確定済みturn_idが重複しています。");
  }
}

if (errors.length) {
  process.stderr.write("検証失敗 (" + errors.length + "件)\n- " + errors.join("\n- ") + "\n");
  process.exitCode = 1;
} else {
  process.stdout.write("検証成功: JSON " + jsonFiles.length + "件 / キャラクター8名 / 寮割り当て / 関係性 / 状態 / ローテーション\n");
}
