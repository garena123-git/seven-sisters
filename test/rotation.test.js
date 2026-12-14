"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { CHARACTERS, generateSchedule, validateSchedule } = require("../scripts/rotation");

test("same date and prior owner always produce the same schedule", () => {
  assert.deepEqual(generateSchedule("2026-12-14", "Grok"), generateSchedule("2026-12-14", "Grok"));
});

test("a schedule includes all eight characters exactly once", () => {
  const schedule = generateSchedule("2026-12-14", "Grok");
  assert.equal(schedule.slots.length, 8);
  assert.deepEqual(new Set(schedule.slots.map(slot => slot.character_id)).size, 8);
  assert.equal(validateSchedule(schedule).length, 0);
  assert.deepEqual(
    schedule.slots.map(slot => slot.character_id).sort(),
    CHARACTERS.map(character => character.id).sort()
  );
});

test("owner allocation is 4 ChatGPT, 3 Muse, 1 Grok", () => {
  const schedule = generateSchedule("2026-12-15", "Muse");
  const counts = schedule.slots.reduce((result, slot) => {
    result[slot.owner_ai] = (result[slot.owner_ai] || 0) + 1;
    return result;
  }, {});
  assert.deepEqual(counts, { ChatGPT: 4, Muse: 3, Grok: 1 });
});

test("no owner has more than two consecutive turns", () => {
  for (let day = 1; day <= 90; day += 1) {
    const date = new Date(Date.UTC(2027, 0, day)).toISOString().slice(0, 10);
    const schedule = generateSchedule(date, "ChatGPT");
    assert.equal(validateSchedule(schedule).length, 0, date);
    for (let i = 2; i < schedule.slots.length; i += 1) {
      assert.notEqual(
        schedule.slots[i].owner_ai === schedule.slots[i - 1].owner_ai &&
        schedule.slots[i].owner_ai === schedule.slots[i - 2].owner_ai,
        true
      );
    }
  }
});

test("the first owner differs from the previous day's last owner", () => {
  for (const owner of ["ChatGPT", "Muse", "Grok"]) {
    const schedule = generateSchedule("2026-12-16", owner);
    assert.notEqual(schedule.slots[0].owner_ai, owner);
  }
});

test("invalid dates and invalid previous owners are rejected", () => {
  assert.throws(() => generateSchedule("2026-02-30"));
  assert.throws(() => generateSchedule("2026-12-14", "OtherAI"));
});
