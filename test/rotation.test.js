"use strict";
const test=require("node:test");const assert=require("node:assert/strict");
const {CHARACTERS,DAILY_SCHEDULE,addDays,generateSchedule,validateSchedule}=require("../scripts/rotation");
test("fixed daily owner/character/time order",()=>{const s=generateSchedule("2026-12-18",null,"2026-05-03");assert.deepEqual(s.slots.map(x=>[x.time_jst,x.owner_ai,x.character_id]),DAILY_SCHEDULE.map(x=>[x.time,x.owner,x.character_id]));assert.equal(validateSchedule(s).length,0);});
test("each character appears once and allocation is 4/4",()=>{const s=generateSchedule("2026-12-18",null,"2026-05-03");assert.equal(new Set(s.slots.map(x=>x.character_id)).size,8);const c=s.slots.reduce((a,x)=>(a[x.owner_ai]=(a[x.owner_ai]||0)+1,a),{});assert.deepEqual(c,{ChatGPT:4,Muse:4});});
test("game dates are consecutive and continue next real day",()=>{const a=generateSchedule("2026-12-18",null,"2026-05-03"),b=generateSchedule("2026-12-19",null,addDays(a.last_game_date,1));assert.equal(a.slots[7].game_date,"2026-05-10");assert.equal(b.slots[0].game_date,"2026-05-11");});
test("slot terminal states allow committed or skipped",()=>{const s=generateSchedule("2026-12-18",null,"2026-05-03");s.slots[0].status="skipped";assert.equal(validateSchedule(s).length,0);s.slots[1].status="committed";assert.equal(validateSchedule(s).length,0);});
test("invalid dates are rejected",()=>{assert.throws(()=>generateSchedule("2026-02-30"));});
