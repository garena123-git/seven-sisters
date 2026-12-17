"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {gameDaySlotIndex,createDayPlan,reviseDayPlan,validateDayPlan,canCloseGameDay}=require("../scripts/time-progression");
test("phase slot index maps 1-8 and 9-16",()=>{assert.deepEqual(Array.from({length:8},(_,i)=>gameDaySlotIndex("morning_to_school_end",i+1)),[1,2,3,4,5,6,7,8]);assert.deepEqual(Array.from({length:8},(_,i)=>gameDaySlotIndex("after_school_to_sleep",i+1)),[9,10,11,12,13,14,15,16]);});
test("N days until next play means N-1 skipped dates",()=>{const p=createDayPlan("2026-05-03",3,"通常の学園生活");assert.equal(p.next_played_date,"2026-05-06");assert.deepEqual(p.skipped_game_dates,["2026-05-04","2026-05-05"]);assert.deepEqual(validateDayPlan(p),[]);});
test("protected dates cannot be skipped",()=>assert.throws(()=>createDayPlan("2026-05-03",3,"test",["2026-05-04"])));
test("plan can shorten but not extend",()=>{const p=createDayPlan("2026-05-03",5,"initial"),q=reviseDayPlan(p,2,"約束成立","thread-1","2026-12-18");assert.equal(q.next_played_date,"2026-05-05");assert.equal(q.plan_revisions.length,1);assert.throws(()=>reviseDayPlan(q,3,"extension"));assert.deepEqual(validateDayPlan(q),[]);});
test("only phase 2 closes after eight terminal slots",()=>{const slots=Array.from({length:8},()=>({status:"committed"}));assert.equal(canCloseGameDay("morning_to_school_end",slots),false);assert.equal(canCloseGameDay("after_school_to_sleep",slots),true);slots[0].status="pending";assert.equal(canCloseGameDay("after_school_to_sleep",slots),false);});
