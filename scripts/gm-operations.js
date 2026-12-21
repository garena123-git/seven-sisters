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
  if (!["shadow", "active"].includes(state.mode)) errors.push("modeはshadowまたはactiveである必要があります。");
  if (state.timezone !== "Asia/Tokyo") errors.push("GM Operations timezoneはAsia/Tokyoである必要があります。");
  if (!state.schedule_jst || state.schedule_jst.preflight !== "04:00" || state.schedule_jst.review !== "22:00") errors.push("GM Operations scheduleは04:00/22:00 JSTである必要があります。");
  const guardrails = state.guardrails || {};
  const expected = state.mode === "active"
    ? { may_commit: true, may_write_world_state: true, may_finalize_slots: true, may_advance_game_date: true, may_write_character_records: false }
    : { may_commit: false, may_write_world_state: false, may_finalize_slots: false, may_advance_game_date: false, may_write_character_records: false };
  for (const [key, value] of Object.entries(expected)) if (guardrails[key] !== value) errors.push(state.mode + " modeではguardrails." + key + "を" + value + "にしてください。");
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

function validateRuntimeState({ worldState, gmCurrentState, rotationSchedule, timeProgression }) {
  const errors = [];
  const required = [
    ["world_state", worldState],
    ["gm/current_state", gmCurrentState],
    ["rotation_schedule", rotationSchedule],
    ["time_progression", timeProgression]
  ];
  for (const [label, value] of required) {
    if (!value || typeof value !== "object" || Array.isArray(value)) errors.push(label + "が欠落または不正です。");
  }
  if (errors.length) return errors;
  if (!Array.isArray(timeProgression.progression_history)) errors.push("time_progression.progression_historyは配列である必要があります。");
  for (const key of ["current_real_date", "current_game_date", "current_phase", "next_slot_index", "current_turn_id"]) {
    if (worldState[key] !== gmCurrentState[key]) errors.push("world_stateとgm/current_stateの" + key + "が不一致です。");
  }
  const rm = rotationSchedule.migration || {};
  const tm = timeProgression.migration || {};
  if (rm.status !== "active" || tm.status !== "active") errors.push("rotation/time_progression migrationはactiveである必要があります。");
  if (rm.pending_legacy_turn_id !== null || tm.pending_legacy_turn_id !== null) errors.push("pending_legacy_turn_idはnullである必要があります。");
  if (rm.legacy_closed_turn_id !== "2026-12-17:slot-08" || tm.legacy_closed_turn_id !== "2026-12-17:slot-08") errors.push("legacy_closed_turn_idが不一致または想定値と異なります。");
  if (rm.status !== tm.status || rm.pending_legacy_turn_id !== tm.pending_legacy_turn_id || rm.legacy_closed_turn_id !== tm.legacy_closed_turn_id) errors.push("rotation_scheduleとtime_progressionのmigration情報が不一致です。");
  if (rotationSchedule.time_system_version !== timeProgression.time_system_version) errors.push("rotation_scheduleとtime_progressionのtime_system_versionが不一致です。");
  const schedules = rotationSchedule.schedule_by_real_date || {};
  const currentSchedule = schedules[worldState.current_real_date];
  if (!currentSchedule) errors.push("world_state.current_real_dateに対応するscheduleがありません。");
  else {
    if (currentSchedule.real_date !== worldState.current_real_date) errors.push("current scheduleのreal_dateがキーと不一致です。");
    if (currentSchedule.game_date !== worldState.current_game_date) errors.push("current scheduleとworld_stateのgame_dateが不一致です。");
    if (currentSchedule.phase !== worldState.current_phase) errors.push("current scheduleとworld_stateのphaseが不一致です。");
    const index = worldState.next_slot_index;
    if (!Number.isInteger(index) || index < 0 || index > 8) {
      errors.push("world_state.next_slot_indexが0〜8の範囲外です。");
    } else if (index === 8) {
      const finalSlot = currentSchedule.slots && currentSchedule.slots[7];
      if (currentSchedule.phase !== "after_school_to_sleep" || !isTerminalPhase(currentSchedule.slots || []) || !finalSlot || finalSlot.turn_id !== worldState.current_turn_id) {
        errors.push("phase 2終端のGM close待ちcursorが不正です。");
      }
      if (gmCurrentState.gm_phase !== "awaiting_game_day_close" || gmCurrentState.status !== "awaiting_gm_close") {
        errors.push("phase 2 close-wait sentinelにはgm_phase=awaiting_game_day_close/status=awaiting_gm_closeが必要です。");
      }
    } else {
      const slot = currentSchedule.slots && currentSchedule.slots[index];
      if (!slot) errors.push("current cursorに対応するslotがありません。");
      else {
        if (slot.turn_id !== worldState.current_turn_id) errors.push("current slotとworld_state.current_turn_idが不一致です。");
        if (slot.game_date !== worldState.current_game_date) errors.push("current slotとworld_state.current_game_dateが不一致です。");
        if (slot.status !== "pending") errors.push("current cursorのslotはpendingである必要があります。");
      }
      for (let i = 0; i < index; i++) {
        if (!currentSchedule.slots || !currentSchedule.slots[i] || !["committed", "skipped"].includes(currentSchedule.slots[i].status)) {
          errors.push("current cursorより前のslotはすべてterminalである必要があります。");
          break;
        }
      }
      for (let i = index + 1; i < 8; i++) {
        if (!currentSchedule.slots || !currentSchedule.slots[i] || currentSchedule.slots[i].status !== "pending") {
          errors.push("current cursorより後のslotはpendingである必要があります。");
          break;
        }
      }
    }
    if (currentSchedule.phase === "after_school_to_sleep") {
      const previousDate = new Date(worldState.current_real_date + "T00:00:00Z");
      previousDate.setUTCDate(previousDate.getUTCDate() - 1);
      const previousKey = previousDate.toISOString().slice(0, 10);
      const previousSchedule = schedules[previousKey];
      if (!previousSchedule || previousSchedule.real_date !== previousKey || previousSchedule.phase !== "morning_to_school_end" ||
          previousSchedule.game_date !== worldState.current_game_date || !isTerminalPhase(previousSchedule.slots || [])) {
        errors.push("phase 2 slot-01/closeへの前半phase引き継ぎが未完了または不一致です。");
      }
      if (index === 0 && (gmCurrentState.gm_phase !== "awaiting_phase_2_slot_01" || gmCurrentState.status !== "ready")) {
        errors.push("phase 2 slot-01にはgm_phase=awaiting_phase_2_slot_01/status=readyが必要です。");
      }
    }
  }
  return errors;
}

function findGameDayCloseRecord(timeProgression, gameDate, finalTurnId) {
  const history = timeProgression && Array.isArray(timeProgression.progression_history) ? timeProgression.progression_history : [];
  return history.find(item =>
    item && item.event === "game_day_closed" &&
    item.game_date === gameDate &&
    item.turn_id === finalTurnId &&
    item.status === "completed" &&
    typeof item.next_game_date === "string"
  ) || null;
}

function inspectGMOperations(args) {
  if (args && args.operationsState && args.operationsState.mode === "active") return require("./gm-operations-active").planActiveGMOperations(args);
  const { now, worldState, gmCurrentState, rotationSchedule, timeProgression, dayPlan, operationsState } = args;
  const stateErrors = validateOperationsState(operationsState);
  if (stateErrors.length) return { status: "invalid", mode: operationsState && operationsState.mode || null, errors: stateErrors, mutations_permitted: false };
  const jst = parseJstNow(now);
  const runtimeErrors = validateRuntimeState({ worldState, gmCurrentState, rotationSchedule, timeProgression });
  if (runtimeErrors.length) return { status: "blocked", mode: MODE, now_jst: jst, recommended_action: "state_reconciliation_required", errors: runtimeErrors, mutations_permitted: false };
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

  if (minute >= 1260 && minute < 1380) {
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

    if (type === "game_day_close" && dayPlan && dayPlan.game_date !== schedule.game_date) {
      const finalSlot = schedule.slots[7];
      const closeRecord = findGameDayCloseRecord(timeProgression, schedule.game_date, finalSlot && finalSlot.turn_id);
      const alreadyApplied = closeRecord &&
        dayPlan.status === "planned" &&
        dayPlan.game_date === closeRecord.next_game_date &&
        worldState && worldState.current_game_date === closeRecord.next_game_date &&
        worldState.last_committed_turn_id === closeRecord.turn_id &&
        closeRecord.real_date === schedule.real_date;
      if (alreadyApplied) return {
        status: "already_applied", mode: MODE, now_jst: jst,
        checkpoint: { id: checkpointId(type, schedule.game_date), type, game_date: schedule.game_date, real_date: schedule.real_date, phase: schedule.phase },
        observed_close: closeRecord, recommended_action: "game_day_close_observed",
        mutations_permitted: false,
        reason: "既存ChatGPT Slotsがgame-day closeと次game_dateへの進行を完了しています。shadowでは二重実行せず、日付進行記録・cursor・day planの一致を観測結果として報告します。"
      };
      return {
        status: "blocked", mode: MODE, now_jst: jst, recommended_action: "day_plan_reconciliation_required", mutations_permitted: false,
        reason: "day_planは別game_dateを指しますが、対象game_dateの正規game_day_closed記録とcursor遷移を確認できません。"
      };
    }

    if (type === "game_day_close" &&
        (worldState.current_real_date !== jst.real_date ||
         worldState.current_game_date !== schedule.game_date ||
         worldState.current_phase !== "after_school_to_sleep" ||
         worldState.next_slot_index !== 8 ||
         worldState.current_turn_id !== schedule.slots[7].turn_id ||
         gmCurrentState.gm_phase !== "awaiting_game_day_close" ||
         gmCurrentState.status !== "awaiting_gm_close")) {
      return {
        status: "blocked", mode: MODE, now_jst: jst,
        recommended_action: "close_cursor_reconciliation_required",
        mutations_permitted: false,
        reason: "未closeのphase 2は同日slot-08終端のclose-wait sentinelに留まる必要があります。"
      };
    }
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
  checkpointId, hasCompletedCheckpoint, appendCompletedCheckpoint, validateRuntimeState, findGameDayCloseRecord, inspectGMOperations
};
