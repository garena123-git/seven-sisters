"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { CHARACTERS, addDays, generateSchedule, validateSchedule } = require("../scripts/rotation");
test("same real date and prior owner always produce the same schedule", () => {
  assert.deepEqual(generateSchedule("2026-12-14", "Grok", "2026-04-01"), generateSchedule("2026-12-14", "Grok", "2026-04-01"));
});
test("a schedule includes all eight characters exactly once", () => {
  const schedule = generateSchedule("2026-12-14", null, "2026-04-01");
  assert.equal(schedule.slots.length, 8);
  assert.equal(new Set(schedule.slots.map(slot => slot.character_id)).size, 8);
  assert.equal(validateSchedule(schedule, "2026-12-14").length, 0);
  assert.deepEqual(schedule.slots.map(slot => slot.character_id).sort(), CHARACTERS.map(character => character.id).sort());
});
test("each slot is a separate consecutive game date", () => {
  const schedule = generateSchedule("2026-12-14", null, "2026-04-01");
  assert.deepEqual(schedule.slots.map(slot => slot.game_date), Array.from({length:8}, (_,i)=>addDays("2026-04-01",i)));
  assert.ok(schedule.slots.every(slot => slot.real_date === "2026-12-14"));
  assert.equal(schedule.slots[7].game_date, "2026-04-08");
});
test("owner allocation is 4 ChatGPT, 3 Muse, 1 Grok", () => {
  const schedule = generateSchedule("2026-12-15", "Muse", "2026-04-09");
  const counts = schedule.slots.reduce((result,slot)=>{result[slot.owner_ai]=(result[slot.owner_ai]||0)+1;return result;},{});
  assert.deepEqual(counts,{ChatGPT:4,Muse:3,Grok:1});
});
test("no owner has more than two consecutive turns", () => {
  for(let day=1;day<=90;day+=1){
    const realDate=new Date(Date.UTC(2027,0,day)).toISOString().slice(0,10);
    const schedule=generateSchedule(realDate,"ChatGPT","2026-04-01");
    assert.equal(validateSchedule(schedule,realDate).length,0,realDate);
  }
});
test("the first owner differs from the previous real day's last owner",()=>{
  for(const owner of ["ChatGPT","Muse","Grok"]){
    const schedule=generateSchedule("2026-12-16",owner,"2026-04-17");
    assert.notEqual(schedule.slots[0].owner_ai,owner);
  }
});
test("invalid dates and invalid previous owners are rejected",()=>{
  assert.throws(()=>generateSchedule("2026-02-30"));
  assert.throws(()=>generateSchedule("2026-12-14","OtherAI"));
  assert.throws(()=>generateSchedule("2026-12-14",null,"2026-02-30"));
});
