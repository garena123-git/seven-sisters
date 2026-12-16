#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const { classifySlotWindow, getSlotWindow } = require("./rotation");

const TIME_ZONE = "Asia/Tokyo";
const SLOT_SUFFIX = ":slot-04";

function getJstDateTime(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return {
    date: values.year + "-" + values.month + "-" + values.day,
    time: values.hour + ":" + values.minute
  };
}

function inspectSlot(schedule, now = new Date()) {
  const policy = schedule.slot_execution_window;
  if (!policy ||
      policy.timezone !== TIME_ZONE ||
      policy.minutes_before !== 60 ||
      policy.minutes_after !== 60 ||
      policy.start_inclusive !== true ||
      policy.end_exclusive !== true) {
    throw new Error("Shared slot_execution_window policy is missing or invalid.");
  }

  const { date, time } = getJstDateTime(now);
  const day = schedule.schedule_by_real_date && schedule.schedule_by_real_date[date];
  if (!day) return { result: "no_schedule", date, time };

  const slot = (day.slots || []).find(item =>
    typeof item.turn_id === "string" && item.turn_id.endsWith(SLOT_SUFFIX)
  );
  if (!slot) return { result: "no_slot", date, time };

  if (slot.owner_ai !== "Grok" || slot.character_id !== "student_G") {
    throw new Error("Slot-04 owner or character does not match the fixed rotation.");
  }
  if (slot.time_jst !== "12:00") {
    throw new Error("Slot-04 scheduled time must remain 12:00 JST.");
  }

  const window = getSlotWindow(slot.time_jst);
  const classification = classifySlotWindow(slot.time_jst, time);
  const result = slot.status !== "pending"
    ? "already_resolved"
    : classification === "not_open"
      ? "not_open"
      : classification === "expired"
        ? "expired"
        : "action_required";

  return {
    result,
    date,
    time,
    turn_id: slot.turn_id,
    game_date: slot.game_date,
    character_id: slot.character_id,
    owner_ai: slot.owner_ai,
    status: slot.status,
    window
  };
}

function main() {
  const schedule = JSON.parse(
    fs.readFileSync("system/rotation_schedule.json", "utf8")
  );
  const state = inspectSlot(schedule);
  console.log("Today (JST):", state.date);
  console.log("Current time (JST):", state.time);

  if (state.result === "no_schedule") {
    console.log("No schedule entry for today. Nothing to do.");
    return;
  }
  if (state.result === "no_slot") {
    console.log("Slot-04 not found in today's schedule. Nothing to do.");
    return;
  }

  console.log("Turn ID:", state.turn_id);
  console.log("Game date:", state.game_date);
  console.log("Character:", state.character_id, "(水瀬透子)");
  console.log("Owner AI:", state.owner_ai);
  console.log("Status:", state.status);
  console.log("Execution window:", state.window.start + "–" + state.window.end,
    "JST (start inclusive, end exclusive)");

  switch (state.result) {
    case "already_resolved":
      console.log("Slot-04 is already " + state.status + ". No further action needed.");
      break;
    case "not_open":
      console.log("Execution window has not opened. Do not execute early.");
      break;
    case "expired":
      console.log("Execution window has closed. Do not backfill this slot.");
      console.log("The next eligible AI must finalize it as skipped under specs/SKIP_RULES.md.");
      break;
    case "action_required":
      console.log("ACTION REQUIRED: Slot-04 is pending and inside its execution window.");
      console.log("Invoke the Grok agent with the Slot 04 prompt, resolving earlier expired slots first.");
      console.log("Do not modify deploy_request.json. Commit data only.");
      break;
  }
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { getJstDateTime, inspectSlot };
