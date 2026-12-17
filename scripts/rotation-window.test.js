"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {DAILY_SCHEDULE,SLOT_WINDOW_MINUTES,getSlotWindow,classifySlotWindow,getExpiredPendingSlots,generateSchedule,validateSchedule}=require("./rotation");

test("共通許容幅は前後60分",()=>assert.equal(SLOT_WINDOW_MINUTES,60));
test("全8枠の窓は連続し重複しない",()=>{
 const windows=DAILY_SCHEDULE.map(slot=>getSlotWindow(slot.time));
 assert.deepEqual(windows.map(w=>[w.start,w.end]),[
  ["05:00","07:00"],["07:00","09:00"],["09:00","11:00"],["11:00","13:00"],
  ["13:00","15:00"],["15:00","17:00"],["17:00","19:00"],["19:00","21:00"]
 ]);
 for(let i=1;i<windows.length;i++)assert.equal(windows[i-1].end,windows[i].start);
});
test("開始時刻は含み、終了時刻は含まない",()=>{
 assert.equal(classifySlotWindow("08:00","07:00"),"open");
 assert.equal(classifySlotWindow("08:00","08:59"),"open");
 assert.equal(classifySlotWindow("08:00","09:00"),"expired");
 assert.equal(classifySlotWindow("08:00","06:59"),"not_open");
});
test("予定時刻を過ぎても許容範囲内ならopen",()=>assert.equal(classifySlotWindow("10:00","10:45"),"open"));
test("期限切れpendingのみをslot順に返す",()=>{
 const slots=DAILY_SCHEDULE.map((x,i)=>({slot_index:i,time_jst:x.time,status:i===0||i===1||i===2?"pending":"committed"}));
 assert.deepEqual(getExpiredPendingSlots(slots,"09:00").map(s=>s.slot_index),[0,1]);
});
test("生成scheduleは固定順と許容範囲検証を通る",()=>{
 const schedule=generateSchedule("2026-12-18","2026-05-03","morning");
 assert.deepEqual(validateSchedule(schedule,"2026-12-18"),[]);
});
test("日付境界を越える許容範囲は拒否",()=>assert.throws(()=>getSlotWindow("00:30")));
