"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateOperationsState, getExpiredPendingSlots, checkpointId,
  hasCompletedCheckpoint, appendCompletedCheckpoint, validateRuntimeState, inspectGMOperations
} = require("../scripts/gm-operations");

function state(overrides = {}) {
  return {
    schema_version: "1.0", mode: "shadow", timezone: "Asia/Tokyo",
    schedule_jst: { preflight: "04:00", review: "22:00" },
    guardrails: {
      may_commit: false, may_write_world_state: false,
      may_finalize_slots: false, may_advance_game_date: false,
      may_write_character_records: false
    },
    completed_checkpoints: [],
    cutover_criteria: {
      minimum_complete_game_days: 1, require_phase1_preflight: true,
      require_phase2_preflight: true, require_midpoint_review: true,
      require_game_day_close: true, zero_unexplained_cursor_mismatches: true,
      existing_chatgpt_slots_remain_authoritative_during_shadow: true
    },
    shadow_started_real_date: "2026-12-19", note: "shadow only", ...overrides
  };
}
function schedule(date, gameDate, phase, status = "pending") {
  const times = ["06:00","08:00","10:00","12:00","14:00","16:00","18:00","20:00"];
  const owners = ["ChatGPT","Muse","ChatGPT","Muse","Muse","ChatGPT","Muse","ChatGPT"];
  const chars = ["student_A","student_D","student_B","student_G","student_E","student_C","student_F","teacher_T1"];
  const first = phase === "morning_to_school_end" ? 1 : 9;
  return {
    real_date: date, game_date: gameDate, phase, algorithm_version: "3.0-half-day",
    slots: times.map((time, i) => ({
      slot_index: i, game_day_slot_index: first + i,
      turn_id: date + ":slot-" + String(i + 1).padStart(2,"0"),
      time_jst: time, owner_ai: owners[i], character_id: chars[i], game_date: gameDate,
      status: typeof status === "function" ? status(i) : status
    }))
  };
}
function rotation(entries) { return { schedule_by_real_date: Object.fromEntries(entries.map(e => [e.real_date,e])) }; }
function world(date, phase, index = 0) { return { current_real_date:date, current_game_date:"2026-05-03", current_phase:phase, next_slot_index:index }; }


test("phase-2 slot-01 accepts the explicit handoff marker after all phase-1 slots are terminal", () => {
  const first = schedule("2026-12-18","2026-05-03","morning_to_school_end","committed");
  const second = schedule("2026-12-19","2026-05-03","after_school_to_sleep","pending");
  const ws = {...world("2026-12-19","after_school_to_sleep"),current_real_date:"2026-12-19",current_turn_id:"2026-12-19:slot-01"};
  const gm = {...ws,gm_phase:"awaiting_phase_2_slot_01",status:"ready"};
  const rotationSchedule = rotation([first,second]);
  rotationSchedule.migration = {status:"active",pending_legacy_turn_id:null,legacy_closed_turn_id:"2026-12-17:slot-08"};
  rotationSchedule.time_system_version = "2.0-half-day";
  const timeProgression = {time_system_version:"2.0-half-day",migration:{status:"active",pending_legacy_turn_id:null,legacy_closed_turn_id:"2026-12-17:slot-08"}};
  const args = {now:{real_date:"2026-12-19",time_jst:"04:00"},worldState:ws,gmCurrentState:gm,rotationSchedule,timeProgression,dayPlan:{status:"planned",game_date:"2026-05-03"},operationsState:state()};
  const result = inspectGMOperations(args);
  assert.equal(result.status,"ready");
  assert.equal(result.recommended_action,"phase2_preflight");
  assert.equal(result.checkpoint.phase,"after_school_to_sleep");
  assert.equal(result.mutations_permitted,false);
  assert.deepEqual(validateRuntimeState({worldState:ws,gmCurrentState:gm,rotationSchedule,timeProgression}),[]);
});

test("phase-2 slot-01 blocks a missing handoff marker or incomplete phase-1 predecessor", () => {
  const first = schedule("2026-12-18","2026-05-03","morning_to_school_end",i=>i===7?"pending":"committed");
  const second = schedule("2026-12-19","2026-05-03","after_school_to_sleep","pending");
  const ws = {...world("2026-12-19","after_school_to_sleep"),current_real_date:"2026-12-19",current_turn_id:"2026-12-19:slot-01"};
  const rotationSchedule = rotation([first,second]);
  rotationSchedule.migration = {status:"active",pending_legacy_turn_id:null,legacy_closed_turn_id:"2026-12-17:slot-08"};
  rotationSchedule.time_system_version = "2.0-half-day";
  const timeProgression = {time_system_version:"2.0-half-day",migration:{status:"active",pending_legacy_turn_id:null,legacy_closed_turn_id:"2026-12-17:slot-08"}};
  const missingMarker = validateRuntimeState({worldState:ws,gmCurrentState:{...ws,gm_phase:"slot_sequence_in_progress",status:"ready"},rotationSchedule,timeProgression});
  assert.ok(missingMarker.some(x=>x.includes("awaiting_phase_2_slot_01")));
  const completePrevious = {...first,slots:first.slots.map((x,i)=>({...x,status:i===7?"committed":x.status}))};
  const completeRotation = rotation([completePrevious,second]);
  completeRotation.migration = {status:"active",pending_legacy_turn_id:null,legacy_closed_turn_id:"2026-12-17:slot-08"};
  completeRotation.time_system_version = "2.0-half-day";
  const validMarker = validateRuntimeState({worldState:ws,gmCurrentState:{...ws,gm_phase:"awaiting_phase_2_slot_01",status:"ready"},rotationSchedule:completeRotation,timeProgression});
  assert.deepEqual(validMarker,[]);
});

test("shadow and active state guardrails are mode-specific", () => {
  assert.deepEqual(validateOperationsState(state()), []);
  assert.ok(validateOperationsState(state({guardrails:{may_commit:true}})).some(x=>x.includes("may_commit")));
  const active = state({mode:"active",guardrails:{
    may_commit:true,may_write_world_state:true,may_finalize_slots:true,
    may_advance_game_date:true,may_write_character_records:false
  }});
  assert.deepEqual(validateOperationsState(active), []);
  assert.ok(validateOperationsState({...active,guardrails:{...active.guardrails,may_write_character_records:true}}).some(x=>x.includes("may_write_character_records")));
});

test("expired pending slots are listed chronologically, without skipping open windows", () => {
  const prior = schedule("2026-12-18","2026-05-03","morning_to_school_end",i=>i===7?"pending":"committed");
  const today = schedule("2026-12-19","2026-05-03","after_school_to_sleep","pending");
  const expired = getExpiredPendingSlots(rotation([prior,today]),{real_date:"2026-12-19",time_jst:"04:00"});
  assert.deepEqual(expired.map(x=>x.turn_id),["2026-12-18:slot-08"]);
});

test("preflight checkpoint is ready only when cursor and day plan match", () => {
  const s = schedule("2026-12-18","2026-05-03","morning_to_school_end");
  const args = {now:{real_date:"2026-12-18",time_jst:"04:00"},worldState:world("2026-12-18","morning_to_school_end"),rotationSchedule:rotation([s]),dayPlan:{status:"planned",game_date:"2026-05-03"},operationsState:state()};
  const result = inspectGMOperations(args);
  assert.equal(result.status,"ready");
  assert.equal(result.recommended_action,"phase1_preflight");
  assert.equal(result.mutations_permitted,false);
  assert.equal(inspectGMOperations({...args,worldState:world("2026-12-18","after_school_to_sleep")}).recommended_action,"cursor_reconciliation_required");
});

test("midpoint review requires all eight phase-1 slots terminal and never advances the date", () => {
  const s = schedule("2026-12-18","2026-05-03","morning_to_school_end","committed");
  const result = inspectGMOperations({now:{real_date:"2026-12-18",time_jst:"22:00"},worldState:world("2026-12-19","after_school_to_sleep"),rotationSchedule:rotation([s]),dayPlan:{status:"planned",game_date:"2026-05-03"},operationsState:state()});
  assert.equal(result.recommended_action,"midpoint_review");
  const incomplete = schedule("2026-12-18","2026-05-03","morning_to_school_end",i=>i===7?"pending":"committed");
  const blocked = inspectGMOperations({now:{real_date:"2026-12-18",time_jst:"22:00"},worldState:world("2026-12-19","after_school_to_sleep"),rotationSchedule:rotation([incomplete]),dayPlan:{status:"planned",game_date:"2026-05-03"},operationsState:state()});
  assert.equal(blocked.recommended_action,"skip_sweep_required");
});

test("game-day close requires both phases and all sixteen slots terminal", () => {
  const first = schedule("2026-12-18","2026-05-03","morning_to_school_end","committed");
  const second = schedule("2026-12-19","2026-05-03","after_school_to_sleep","committed");
  const result = inspectGMOperations({now:{real_date:"2026-12-19",time_jst:"22:00"},worldState:world("2026-12-20","morning_to_school_end"),rotationSchedule:rotation([first,second]),dayPlan:{status:"planned",game_date:"2026-05-03"},operationsState:state()});
  assert.equal(result.recommended_action,"game_day_close");
  const incomplete = schedule("2026-12-18","2026-05-03","morning_to_school_end",i=>i===0?"pending":"committed");
  const blocked = inspectGMOperations({now:{real_date:"2026-12-19",time_jst:"22:00"},worldState:world("2026-12-20","morning_to_school_end"),rotationSchedule:rotation([incomplete,second]),dayPlan:{status:"planned",game_date:"2026-05-03"},operationsState:state()});
  assert.equal(blocked.recommended_action,"skip_sweep_required");
});

test("checkpoint ledger prevents duplicate completion", () => {
  const s=state(), cp={type:"midpoint_review",game_date:"2026-05-03",real_date:"2026-12-18"};
  assert.equal(checkpointId(cp.type,cp.game_date),"midpoint_review:2026-05-03");
  const updated=appendCompletedCheckpoint(s,cp,"2026-12-18T22:00:00+09:00");
  assert.equal(hasCompletedCheckpoint(updated,cp.type,cp.game_date),true);
  assert.throws(()=>appendCompletedCheckpoint(updated,cp,"2026-12-18T22:01:00+09:00"),/既に記録/);
});


test("runtime audit blocks migration and cursor mismatches before suggesting work", () => {
  const first = schedule("2026-12-18","2026-05-03","morning_to_school_end");
  const rotationSchedule = rotation([first]);
  rotationSchedule.migration = {status:"active",pending_legacy_turn_id:null,legacy_closed_turn_id:"2026-12-17:slot-08"};
  rotationSchedule.time_system_version = "2.0-half-day";
  const timeProgression = {time_system_version:"2.0-half-day",migration:{status:"active",pending_legacy_turn_id:null,legacy_closed_turn_id:"2026-12-17:slot-08"}};
  const ws = {...world("2026-12-18","morning_to_school_end"),current_real_date:"2026-12-18",current_turn_id:"2026-12-18:slot-01"};
  const gm = {...ws};
  const valid = inspectGMOperations({
    now:{real_date:"2026-12-18",time_jst:"04:00"},worldState:ws,gmCurrentState:gm,
    rotationSchedule,timeProgression,dayPlan:{status:"planned",game_date:"2026-05-03"},operationsState:state()
  });
  assert.equal(valid.recommended_action,"phase1_preflight");
  const mismatch = inspectGMOperations({
    now:{real_date:"2026-12-18",time_jst:"04:00"},worldState:ws,
    gmCurrentState:{...gm,current_turn_id:"wrong"},rotationSchedule,timeProgression,
    dayPlan:{status:"planned",game_date:"2026-05-03"},operationsState:state()
  });
  assert.equal(mismatch.recommended_action,"state_reconciliation_required");
});

test("shadow detects day close already applied by the legacy ChatGPT slot without repeating it", () => {
  const first = schedule("2026-12-18","2026-05-03","morning_to_school_end","committed");
  const second = schedule("2026-12-19","2026-05-03","after_school_to_sleep","committed");
  const finalTurn = second.slots[7].turn_id;
  const close = {
    event:"game_day_closed", real_date:"2026-12-19", game_date:"2026-05-03",
    turn_id:finalTurn, status:"completed", next_game_date:"2026-05-04",
    days_until_next_played_day:1, skipped_game_dates:[], reason:"翌日をプレイ",
    protected_dates:["2026-05-04"], recorded_at:"2026-12-19T20:59:00+09:00"
  };
  const result = inspectGMOperations({
    now:{real_date:"2026-12-19",time_jst:"22:00"},
    worldState:{...world("2026-12-20","morning_to_school_end"),current_real_date:"2026-12-20",current_game_date:"2026-05-04",current_turn_id:"2026-12-20:slot-01",last_committed_turn_id:finalTurn,next_slot_index:0},
    rotationSchedule:rotation([first,second]),
    timeProgression:{progression_history:[close]},
    dayPlan:{status:"planned",game_date:"2026-05-04"},
    operationsState:state()
  });
  assert.equal(result.status,"already_applied");
  assert.equal(result.recommended_action,"game_day_close_observed");
  assert.equal(result.mutations_permitted,false);
});

test("shadow does not accept a next-day day plan without a matching close record", () => {
  const first = schedule("2026-12-18","2026-05-03","morning_to_school_end","committed");
  const second = schedule("2026-12-19","2026-05-03","after_school_to_sleep","committed");
  const result = inspectGMOperations({
    now:{real_date:"2026-12-19",time_jst:"22:00"},
    worldState:{...world("2026-12-20","morning_to_school_end"),current_real_date:"2026-12-20",current_game_date:"2026-05-04",current_turn_id:"2026-12-20:slot-01",last_committed_turn_id:second.slots[7].turn_id,next_slot_index:0},
    rotationSchedule:rotation([first,second]),
    timeProgression:{progression_history:[]},
    dayPlan:{status:"planned",game_date:"2026-05-04"},
    operationsState:state()
  });
  assert.equal(result.recommended_action,"day_plan_reconciliation_required");
});


test("shadow runtime audit blocks a cursor pointing at a terminal slot",()=>{
  const s=schedule("2026-12-20","2026-05-04","morning_to_school_end",i=>i===0?"committed":"pending");
  const ws={...world(s.real_date,s.phase,0),current_game_date:s.game_date,current_turn_id:s.slots[0].turn_id};
  const gm={...ws};
  const rotationSchedule=rotation([s]);
  rotationSchedule.migration={status:"active",pending_legacy_turn_id:null,legacy_closed_turn_id:"2026-12-17:slot-08"};
  rotationSchedule.time_system_version="2.0-half-day";
  const timeProgression={time_system_version:"2.0-half-day",migration:{...rotationSchedule.migration}};
  const errors=validateRuntimeState({worldState:ws,gmCurrentState:gm,rotationSchedule,timeProgression});
  assert.ok(errors.some(x=>x.includes("current cursorのslotはpending")));
});
test("shadow runtime audit blocks an unfinished slot before the cursor or a finalized future slot",()=>{
  const gap=schedule("2026-12-20","2026-05-04","morning_to_school_end",i=>i===0?"committed":i===1?"pending":"pending");
  const ws={...world(gap.real_date,gap.phase,2),current_game_date:gap.game_date,current_turn_id:gap.slots[2].turn_id};
  const gm={...ws};
  const rotationSchedule=rotation([gap]);
  rotationSchedule.migration={status:"active",pending_legacy_turn_id:null,legacy_closed_turn_id:"2026-12-17:slot-08"};
  rotationSchedule.time_system_version="2.0-half-day";
  const timeProgression={time_system_version:"2.0-half-day",migration:{...rotationSchedule.migration}};
  const errors=validateRuntimeState({worldState:ws,gmCurrentState:gm,rotationSchedule,timeProgression});
  assert.ok(errors.some(x=>x.includes("current cursorより前のslot")));
});


test("shadow treats a next-real-date cursor as future after same-night close", () => {
  const first = schedule("2026-12-20","2026-05-04","morning_to_school_end","committed");
  const second = schedule("2026-12-21","2026-05-04","after_school_to_sleep","committed");
  const next = schedule("2026-12-22","2026-05-05","morning_to_school_end","pending");
  const finalTurn = second.slots[7].turn_id;
  const close = {
    event:"game_day_closed", real_date:"2026-12-21", game_date:"2026-05-04",
    turn_id:finalTurn, status:"completed", next_game_date:"2026-05-05",
    days_until_next_played_day:1, skipped_game_dates:[], reason:"翌日をプレイ",
    protected_dates:["2026-05-05"], recorded_at:"2026-12-21T20:00:00+09:00"
  };
  const migration = {
    status:"active", pending_legacy_turn_id:null,
    legacy_closed_turn_id:"2026-12-17:slot-08"
  };
  const rotationSchedule = rotation([first,second,next]);
  rotationSchedule.migration = migration;
  rotationSchedule.time_system_version = "2.0-half-day";
  const timeProgression = {
    time_system_version:"2.0-half-day", migration,
    progression_history:[close]
  };
  const cursor = {
    current_real_date:"2026-12-22", current_game_date:"2026-05-05",
    current_phase:"morning_to_school_end", next_slot_index:0,
    current_turn_id:next.slots[0].turn_id,
    last_committed_turn_id:finalTurn
  };
  const gmCurrentState = {
    ...cursor, gm_phase:"awaiting_phase_1_preflight", status:"ready"
  };
  const now = "2026-12-21T12:57:00Z"; // 2026-12-21 21:57 JST
  assert.deepEqual(getExpiredPendingSlots(rotationSchedule,now),[]);
  const result = inspectGMOperations({
    now, worldState:cursor, gmCurrentState, rotationSchedule, timeProgression,
    dayPlan:{status:"planned",game_date:"2026-05-05"},
    operationsState:state()
  });
  assert.equal(result.status,"already_applied");
  assert.equal(result.recommended_action,"game_day_close_observed");
  assert.equal(result.checkpoint.real_date,"2026-12-21");
  assert.equal(result.checkpoint.game_date,"2026-05-04");
  assert.equal(result.mutations_permitted,false);
});
