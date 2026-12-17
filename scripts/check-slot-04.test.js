"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { getJstDateTime, inspectSlot } = require("./check-slot-04");

function fixture(status = "pending") {
  return {
    slot_execution_window: {
      timezone: "Asia/Tokyo",
      minutes_before: 60,
      minutes_after: 60,
      start_inclusive: true,
      end_exclusive: true
    },
    schedule_by_real_date: {
      "2026-12-16": {
        slots: [{
          turn_id: "2026-12-16:slot-04",
          game_date: "2026-04-20",
          time_jst: "12:00",
          character_id: "student_G",
          owner_ai: "Muse",
          status
        }]
      }
    }
  };
}

test("JST date/time conversion uses the configured timezone", () => {
  assert.deepEqual(
    getJstDateTime(new Date("2026-12-16T03:00:00.000Z")),
    { date: "2026-12-16", time: "12:00" }
  );
});

test("slot-04 is eligible at the inclusive start boundary", () => {
  assert.equal(
    inspectSlot(fixture(), new Date("2026-12-16T02:00:00.000Z")).result,
    "action_required"
  );
});

test("slot-04 remains eligible before the exclusive end boundary", () => {
  assert.equal(
    inspectSlot(fixture(), new Date("2026-12-16T03:59:00.000Z")).result,
    "action_required"
  );
});

test("slot-04 expires at the exclusive end boundary", () => {
  assert.equal(
    inspectSlot(fixture(), new Date("2026-12-16T04:00:00.000Z")).result,
    "expired"
  );
});

test("resolved slots are never requested again", () => {
  assert.equal(
    inspectSlot(fixture("committed"), new Date("2026-12-16T03:00:00.000Z")).result,
    "already_resolved"
  );
});

test("the fixed Muse owner and character are enforced", () => {
  const schedule = fixture();
  schedule.schedule_by_real_date["2026-12-16"].slots[0].owner_ai = "ChatGPT";
  assert.throws(() => inspectSlot(schedule, new Date("2026-12-16T03:00:00.000Z")));
});
