"use strict";

const { getSlotWindow, timeToMinutes } = require("./rotation");
const { isTerminalPhase, canCloseGameDay } = require("./time-progression");

const MODE = "shadow";
const CHECKPOINT_TYPES = new Set(["phase1_preflight", "phase2_preflight", "midpoint_review", "game_day_close"]);
const JST_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23"
});

function parseJstNow(value) {
  if (value && typeof value === "object" && typeof value.real_date === "string" && typeof value.time_jst === "string") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value.real_date)) throw new Error("real_dateはYYYY-MM-DD形式で指定してください。");
    timeToMinutes(value.time_jst);
    return { real_date: value.real_date, time_jst: value.time_jst };
  }
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) throw new Error("nowはJST日時オブジェクト、または日時文字列で指定してください。");
  const parts = Object.fromEntries(JST_FORMATTER.formatToParts(new Date(value)).map(p => [p.type, p.value]));
  return { real_date: parts.year + "-" + parts.month + "-" + parts.day, time_jst: parts.hour + ":" + parts.minute };
}

function validateOperationsState(state) {
  const errors = [];
  if (!state || typeof state !== "object" || Array.isArray(state)) return ["gm/operations_stateがオブジェクトではありません。"];
  if (state.schema_version !== "1.0") errors.push("gm/operations_state.schema_versionは1.0である必要があります。");
  if (state.mode !== MODE) errors.push("初期運用modeはshadowに固定してください。");
  if (state.timezone !== "Asia/Tokyo") errors.push("GM Operations timezoneはAsia/Tokyoである必要があります。");
  if (!state.schedule_jst || state.schedule_jst.preflight !== "04:00" || state.schedule_jst.review !== "22:00") errors.push("GM Operations scheduleは04:00/22:00 JSTである必要があります。");
  const guardrails = state.guardrails || {};
  for (const key of ["may_commit", "may_write_world_state", "may_finalize_slots", "may_advance_game_date", "may_write_character_records"]) {
    if (guardrails[key] !== false) errors.push("shadow modeではguardrails." + key + "をfalseにしてください。");
  }
  const criteria = state.cutover_criteria || {};
  if (!Number.isInteger(criteria.minimum_complete_game_days) || criteria.minimum_complete_game_days < 1) errors.push("cutover_criteria.minimum_complete_game_daysは1以上の整数が必要です。");
  for (const key of ["require_phase1_preflight", "require_phase2_preflight", "require_midpoint_review", "require_game_day_close", "zero_unexplained_cursor_mismatches", "existing_chatgpt_slots_remain_authoritative_during_shadow"]) {
    if (criteria[key] !== true) errors.push("cutover_criteria." + key + "をtrueにしてください。");
  }
  if (typeof state.shadow_started_real_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(state.shadow_started_real_date)) errors.push("shadow_started_real_dateが不正です。");
  if (typeof state.note !== "string" || !state.note.trim()) errors.push("GM Operationsのnoteが必要です。");
  if (!Array.isArray(state.completed_checkpoints)) errors.push("completed_checkpointsは配列である必要があります。");
  else {
    const ids = new Set();
    for (const item of state.completed_checkpoints) {
      if (!item || typeof item !== "object") { errors.push("完了checkpointがオブジェクトではありません。"); continue; }
      if (typeof item.id !== "string" || !item.id.trim()) errors.push("完了checkpointにidがありません。");
      else if (ids.has(item.id)) errors.push("checkpoint idが重複しています: " + item.id);
      else ids.add(item.id);
      if (!CHECKPOINT_TYPES.has(item.type)) errors.push("checkpoint typeが不正です: " + item.type);
      if (typeof item.game_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(item.game_date)) errors.push("checkpoint game_dateが不正です。");
      else if (CHECKPOINT_TYPES.has(item.type) && item.id !== item.type + ":" + item.game_date) errors.push("checkpoint idとtype/game_dateが一致しません。");
      if (typeof item.real_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(item.real_date)) errors.push("checkpoint real_dateが不正です。");
      if (typeof item.recorded_at !== "string" || !item.recorded_at.trim()) errors.push("checkpoint recorded_atがありません。");
    }
  }
  return errors;
}

function getExpiredPendingSlots(rotationSchedule, now) {
  const current = parseJstNow(now);
  const nowMinutes = timeToMinutes(current.time_jst);
  const expired = [];
  for (const [realDate, schedule] of Object.entries((rotationSchedule && rotationSchedule.schedule_by_real_date) || {})) {
    for (const slot of schedule.slots || []) {
      if (slot.status !== "pending") continue;
      let overdue = realDate < current.real_date;
      if (realDate === current.real_date) overdue = nowMinutes >= getSlotWindow(slot.time_jst).end_minute;
      if (overdue) expired.push({
        real_date: realDate, game_date: slot.game_date, turn_id: slot.turn_id,
        slot_index: slot.slot_index, time_jst: slot.time_jst,
        owner_ai: slot.owner_ai, character_id: slot.character_id
      });
    }
  }
  return expired.sort((a, b) => a.real_date.localeCompare(b.real_date) || a.slot_index - b.slot_index);
}

function checkpointId(type, gameDate) {
  if (!CHECKPOINT_TYPES.has(type)) throw new Error("checkpoint typeが不正です: " + type);
  if (typeof gameDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(gameDate)) throw new Error("game_dateが不正です。");
  return type + ":" + gameDate;
}

function hasCompletedCheckpoint(state, type, gameDate) {
  const id = checkpointId(type, gameDate);
  return (state.completed_checkpoints || []).some(item => item.id === id);
}

function appendCompletedCheckpoint(state, checkpoint, recordedAt) {
  const errors = validateOperationsState(state);
  if (errors.length) throw new Error(errors.join("\n"));
  if (!checkpoint || typeof checkpoint !== "object") throw new Error("checkpointが必要です。");
  const id = checkpointId(checkpoint.type, checkpoint.game_date);
  if (typeof checkpoint.real_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(checkpoint.real_date)) throw new Error("checkpoint real_dateが不正です。");
  if (hasCompletedCheckpoint(state, checkpoint.type, checkpoint.game_date)) throw new Error("checkpointは既に記録されています: " + id);
  if (typeof recordedAt !== "string" || !recordedAt.trim()) throw new Error("recorded_atが必要です。");
  return {
    ...state,
    completed_checkpoints: [...state.completed_checkpoints, {
      id, type: checkpoint.type, game_date: checkpoint.game_date,
      real_date: checkpoint.real_date, recorded_at: recordedAt
    }]
  };
}

function inspectGMOperations({ now, worldState, rotationSchedule, dayPlan, operationsState }) {
  const stateErrors = validateOperationsState(operationsState);
  if (stateErrors.length) return { status: "invalid", mode: operationsState && operationsState.mode || null, errors: stateErrors, mutations_permitted: false };
  const jst = parseJstNow(now);
  const expiredPendingSlots = getExpiredPendingSlots(rotationSchedule, jst);
  if (expiredPendingSlots.length) return {
    status: "blocked", mode: MODE, now_jst: jst, recommended_action: "skip_sweep_required",
    expired_pending_slots: expiredPendingSlots, mutations_permitted: false,
    reason: "期限切れpending slotがあるため、GMレビューやpreflightより先に古い順のskip確定が必要です。shadow modeでは実行しません。"
  };

  const minute = timeToMinutes(jst.time_jst);
  if (minute >= 180 && minute < 300) {
    const schedule = rotationSchedule && rotationSchedule.schedule_by_real_date && rotationSchedule.schedule_by_real_date[jst.real_date];
    if (!schedule) return { status: "no_action", mode: MODE, now_jst: jst, recommended_action: "none", mutations_permitted: false, reason: "当日のphase scheduleがありません。" };
    if (!worldState || worldState.current_real_date !== jst.real_date || worldState.current_game_date !== schedule.game_date || worldState.current_phase !== schedule.phase || worldState.next_slot_index !== 0) {
      return { status: "blocked", mode: MODE, now_jst: jst, recommended_action: "cursor_reconciliation_required", mutations_permitted: false, reason: "朝のpreflight時点でworld_state cursorの日付・phase・slotが当日slot-01と一致しません。" };
    }
    const type = schedule.phase === "morning_to_school_end" ? "phase1_preflight" : schedule.phase === "after_school_to_sleep" ? "phase2_preflight" : null;
    if (!type) return { status: "invalid", mode: MODE, now_jst: jst, errors: ["schedule.phaseが不正です。"], mutations_permitted: false };
    if (!dayPlan || dayPlan.status !== "planned" || dayPlan.game_date !== schedule.game_date) return {
      status: "blocked", mode: MODE, now_jst: jst, recommended_action: "day_plan_reconciliation_required", mutations_permitted: false,
      reason: "day_planが当日のgame_dateと一致しないか、planned状態ではありません。"
    };
    const id = checkpointId(type, schedule.game_date);
    const done = hasCompletedCheckpoint(operationsState, type, schedule.game_date);
    return {
      status: done ? "already_completed" : "ready", mode: MODE, now_jst: jst,
      checkpoint: { id, type, game_date: schedule.game_date, real_date: jst.real_date, phase: schedule.phase },
      recommended_action: done ? "none" : type, mutations_permitted: false,
      reason: "キャラクターslot開始前のGM preflight候補です。shadow modeでは観測・報告のみ行います。"
    };
  }

  if (minute >= 1260) {
    const schedule = rotationSchedule && rotationSchedule.schedule_by_real_date && rotationSchedule.schedule_by_real_date[jst.real_date];
    if (!schedule) return { status: "no_action", mode: MODE, now_jst: jst, recommended_action: "none", mutations_permitted: false, reason: "当日のphase scheduleがありません。" };
    if (!isTerminalPhase(schedule.slots || [])) return { status: "blocked", mode: MODE, now_jst: jst, recommended_action: "await_terminal_slots", mutations_permitted: false, reason: "当日8枠がすべてcommitted/skippedではありません。" };
    let type;
    if (schedule.phase === "morning_to_school_end") type = "midpoint_review";
    else if (schedule.phase === "after_school_to_sleep") {
      const pair = Object.values(rotationSchedule.schedule_by_real_date || {}).filter(x => x.game_date === schedule.game_date && x.algorithm_version === "3.0-half-day");
      const first = pair.find(x => x.phase === "morning_to_school_end");
      if (!first || !canCloseGameDay("after_school_to_sleep", [...first.slots, ...schedule.slots])) return {
        status: "blocked", mode: MODE, now_jst: jst, recommended_action: "await_full_game_day", mutations_permitted: false,
        reason: "同じgame_dateの前半・後半16枠がすべてterminalではありません。"
      };
      type = "game_day_close";
    } else return { status: "invalid", mode: MODE, now_jst: jst, errors: ["schedule.phaseが不正です。"], mutations_permitted: false };

    if (!dayPlan || dayPlan.game_date !== schedule.game_date || dayPlan.status !== "planned") return {
      status: "blocked", mode: MODE, now_jst: jst, recommended_action: "day_plan_reconciliation_required", mutations_permitted: false,
      reason: "レビュー対象game_dateとday_planが一致しません。"
    };
    const id = checkpointId(type, schedule.game_date);
    const done = hasCompletedCheckpoint(operationsState, type, schedule.game_date);
    return {
      status: done ? "already_completed" : "ready", mode: MODE, now_jst: jst,
      checkpoint: { id, type, game_date: schedule.game_date, real_date: jst.real_date, phase: schedule.phase },
      recommended_action: done ? "none" : type, mutations_permitted: false,
      reason: type === "midpoint_review" ? "前半8枠の中間レビュー候補です。game_dateは進めません。" : "16枠の終日レビュー候補です。shadow modeでは日付進行を行いません。"
    };
  }
  return { status: "no_action", mode: MODE, now_jst: jst, recommended_action: "none", mutations_permitted: false, reason: "GM Operationsの定期実行時間外です。" };
}

module.exports = {
  MODE, CHECKPOINT_TYPES, parseJstNow, validateOperationsState, getExpiredPendingSlots,
  checkpointId, hasCompletedCheckpoint, appendCompletedCheckpoint, inspectGMOperations
};
