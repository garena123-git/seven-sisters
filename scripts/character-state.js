"use strict";

const fs = require("node:fs");
const path = require("node:path");

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isValidDate(value) {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function addIds(target, items, key) {
  if (!Array.isArray(items)) return;
  for (const item of items) {
    if (item && typeof item[key] === "string" && item[key].trim()) {
      target.add(item[key]);
    }
  }
}

function validateCharacterStates(options) {
  const root = options.root;
  const profiles = options.profiles || [];
  const docs = options.docs || new Map();
  const errors = [];
  const warnings = [];
  const directory = path.join(root, "records", "character_states");

  // 初期状態の作成前はディレクトリ自体がなくても正常とする。
  if (!fs.existsSync(directory)) return { errors, warnings, filesChecked: 0 };
  if (!fs.statSync(directory).isDirectory()) {
    return { errors: ["records/character_states はディレクトリである必要があります。"], warnings, filesChecked: 0 };
  }

  const profileById = new Map(profiles.map(profile => [profile.character_id, profile]));
  const evidenceIds = new Set();
  const relatedIds = new Set();

  const diaryIndex = docs.get("records/diary_index.json") || {};
  addIds(evidenceIds, diaryIndex.character_diaries, "entry_id");
  addIds(evidenceIds, diaryIndex.school_diaries, "entry_id");
  addIds(evidenceIds, diaryIndex.ai_update_diaries, "entry_id");

  const interactionLog = docs.get("records/interaction_log.json") || {};
  addIds(evidenceIds, interactionLog.entries, "event_id");
  addIds(evidenceIds, interactionLog.events, "event_id");
  addIds(relatedIds, interactionLog.entries, "event_id");
  addIds(relatedIds, interactionLog.events, "event_id");

  const privateMessages = docs.get("records/private_messages.json") || {};
  addIds(evidenceIds, privateMessages.messages, "message_id");
  addIds(relatedIds, privateMessages.messages, "message_id");

  const storyThreads = docs.get("records/story_threads.json") || {};
  const threads = Array.isArray(storyThreads.threads) ? storyThreads.threads : [];
  addIds(relatedIds, threads, "thread_id");
  addIds(relatedIds, threads, "id");

  const files = fs.readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith(".json"))
    .map(entry => entry.name)
    .sort();

  let filesChecked = 0;

  function fail(file, message) {
    errors.push(file + ": " + message);
  }

  function validateStringArray(file, value, jsonPath, required, knownIds, warningLabel) {
    if (!Array.isArray(value)) {
      fail(file, jsonPath + " は文字列配列である必要があります。");
      return;
    }
    if (required && value.length === 0) {
      fail(file, jsonPath + " は1件以上必要です。");
    }
    const seen = new Set();
    value.forEach((id, index) => {
      if (typeof id !== "string" || !id.trim()) {
        fail(file, jsonPath + "[" + index + "] は空でない文字列である必要があります。");
        return;
      }
      if (seen.has(id)) {
        fail(file, jsonPath + " に重複IDがあります: " + id);
      }
      seen.add(id);
      if (knownIds && !knownIds.has(id)) {
        warnings.push(
          file + ": " + jsonPath + "[" + index + "] の" + warningLabel +
          "「" + id + "」が既知の記録IDに見つかりません（段階3・警告のみ）。"
        );
      }
    });
  }

  function validateDateField(file, value, jsonPath) {
    if (!isValidDate(value)) {
      fail(file, jsonPath + " は実在する YYYY-MM-DD 日付である必要があります。");
    }
  }

  function validateEntryArray(file, state, field, config, itemIds) {
    const entries = state[field];
    if (!Array.isArray(entries)) {
      fail(file, field + " は必須の配列です。");
      return;
    }
    if (typeof config.maxItems === "number" && entries.length > config.maxItems) {
      fail(file, field + " は最大" + config.maxItems + "件です（現在" + entries.length + "件）。");
    }

    entries.forEach((entry, index) => {
      const jsonPath = "$." + field + "[" + index + "]";
      if (!isObject(entry)) {
        fail(file, jsonPath + " はオブジェクトである必要があります。");
        return;
      }

      const allowed = new Set(config.allowed);
      for (const key of Object.keys(entry)) {
        if (!allowed.has(key)) fail(file, jsonPath + " に未定義フィールドがあります: " + key);
      }
      for (const key of config.required) {
        if (!Object.prototype.hasOwnProperty.call(entry, key)) {
          fail(file, jsonPath + "." + key + " がありません。");
        }
      }

      if (config.hasItemId) {
        if (typeof entry.id !== "string" || !entry.id.trim()) {
          fail(file, jsonPath + ".id は空でない文字列である必要があります。");
        } else {
          if (itemIds.has(entry.id)) fail(file, "項目IDが重複しています: " + entry.id);
          itemIds.add(entry.id);
        }
      }

      const textField = config.textField;
      if (typeof entry[textField] !== "string" || !entry[textField].trim()) {
        fail(file, jsonPath + "." + textField + " は空でない文字列である必要があります。");
      } else if (entry[textField].length > 120) {
        fail(file, jsonPath + "." + textField + " は120文字以内です。");
      }

      if (config.hasConfidence && !["provisional", "established"].includes(entry.confidence)) {
        fail(file, jsonPath + ".confidence は provisional または established である必要があります。");
      }
      if (config.hasTarget) {
        const target = entry.target_character_id;
        if (typeof target !== "string" || !profileById.has(target)) {
          fail(file, jsonPath + ".target_character_id が既存キャラクターIDではありません。");
        } else if (target === state.character_id) {
          fail(file, jsonPath + ".target_character_id に自分自身は指定できません。");
        }
      }
      if (config.hasSinceDate) validateDateField(file, entry.since_game_date, jsonPath + ".since_game_date");

      validateStringArray(
        file,
        entry.evidence_ids,
        jsonPath + ".evidence_ids",
        true,
        evidenceIds,
        "根拠ID"
      );

      if (Object.prototype.hasOwnProperty.call(entry, "related_ids")) {
        if (field !== "open_concerns") {
          fail(file, jsonPath + ".related_ids は open_concerns にのみ指定できます。");
        }
        validateStringArray(
          file,
          entry.related_ids,
          jsonPath + ".related_ids",
          true,
          relatedIds,
          "関連ID"
        );
      }
    });
  }

  for (const filename of files) {
    const relativePath = "records/character_states/" + filename;
    let state = docs.get(relativePath);
    // 共通ローダーに未登録でも、このディレクトリ内のJSONを直接読む。
    // 構文エラーは全体検証側でも報告されるため、ここでは二重報告しない。
    if (!docs.has(relativePath)) {
      try {
        state = JSON.parse(fs.readFileSync(path.join(directory, filename), "utf8"));
      } catch (error) {
        continue;
      }
    }
    if (state === undefined) continue;
    filesChecked += 1;
    const globalItemIds = new Set();

    if (!isObject(state)) {
      fail(relativePath, "トップレベルはJSONオブジェクトである必要があります。");
      continue;
    }

    const allowedTopLevel = new Set([
      "schema_version",
      "character_id",
      "owner_ai",
      "updated_at",
      "last_reviewed_game_date",
      "growth",
      "current_concerns",
      "relationship_views",
      "open_concerns"
    ]);
    for (const key of Object.keys(state)) {
      if (!allowedTopLevel.has(key)) fail(relativePath, "未定義のトップレベルフィールドがあります: " + key);
    }

    const requiredTopLevel = [
      "schema_version",
      "character_id",
      "owner_ai",
      "updated_at",
      "last_reviewed_game_date",
      "growth",
      "current_concerns",
      "relationship_views",
      "open_concerns"
    ];
    for (const key of requiredTopLevel) {
      if (!Object.prototype.hasOwnProperty.call(state, key)) {
        fail(relativePath, "必須トップレベルフィールドがありません: " + key);
      }
    }

    if (state.schema_version !== "1.0") fail(relativePath, 'schema_version は "1.0" である必要があります。');

    if (typeof state.character_id !== "string" || !profileById.has(state.character_id)) {
      fail(relativePath, "character_id が既存キャラクターIDではありません。");
    } else if (filename !== state.character_id + ".json") {
      fail(relativePath, "ファイル名は character_id と一致させてください（" + state.character_id + ".json）。");
    }

    const profile = profileById.get(state.character_id);
    if (typeof state.owner_ai !== "string" || !["ChatGPT", "Muse"].includes(state.owner_ai)) {
      fail(relativePath, "owner_ai は ChatGPT または Muse である必要があります。");
    }
    // 段階2：プロフィール上の現在の担当と一致すること。
    if (profile && state.owner_ai !== profile.owner_ai) {
      fail(relativePath, "owner_ai が現在の担当割り当てと一致しません（期待値: " + profile.owner_ai + "）。");
    }

    validateDateField(relativePath, state.updated_at, "$.updated_at");
    validateDateField(relativePath, state.last_reviewed_game_date, "$.last_reviewed_game_date");

    validateEntryArray(relativePath, state, "growth", {
      maxItems: 10,
      hasItemId: true,
      hasConfidence: true,
      hasTarget: false,
      hasSinceDate: true,
      textField: "statement",
      required: ["id", "statement", "confidence", "evidence_ids", "since_game_date"],
      allowed: ["id", "statement", "confidence", "evidence_ids", "since_game_date"]
    }, globalItemIds);
    validateEntryArray(relativePath, state, "current_concerns", {
      maxItems: 5,
      hasItemId: true,
      hasConfidence: false,
      hasTarget: false,
      hasSinceDate: true,
      textField: "statement",
      required: ["id", "statement", "evidence_ids", "since_game_date"],
      allowed: ["id", "statement", "evidence_ids", "since_game_date"]
    }, globalItemIds);
    validateEntryArray(relativePath, state, "relationship_views", {
      hasItemId: false,
      hasConfidence: true,
      hasTarget: true,
      hasSinceDate: false,
      textField: "view",
      required: ["target_character_id", "view", "confidence", "evidence_ids"],
      allowed: ["target_character_id", "view", "confidence", "evidence_ids"]
    }, globalItemIds);
    validateEntryArray(relativePath, state, "open_concerns", {
      maxItems: 5,
      hasItemId: true,
      hasConfidence: false,
      hasTarget: false,
      hasSinceDate: true,
      textField: "statement",
      required: ["id", "statement", "evidence_ids", "since_game_date"],
      allowed: ["id", "statement", "evidence_ids", "related_ids", "since_game_date"]
    }, globalItemIds);

    if (Array.isArray(state.relationship_views)) {
      const targets = new Set();
      for (const view of state.relationship_views) {
        if (!view || typeof view.target_character_id !== "string") continue;
        if (targets.has(view.target_character_id)) {
          fail(relativePath, "relationship_views の対象キャラクターが重複しています: " + view.target_character_id);
        }
        targets.add(view.target_character_id);
      }
    }
  }

  return { errors, warnings, filesChecked };
}

module.exports = { validateCharacterStates };
