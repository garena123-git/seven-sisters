"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { validateInteractionLog, validateDayPlanCommitments } = require("../scripts/continuity");

const participants = ["student_C", "student_E"];
function acceptedEntry(overrides = {}) {
  return {
    event_id: "INT-2026-05-04-C-E-01",
    game_date: "2026-05-04",
    recorded_at: "2026-12-20T16:04:01+09:00",
    recorded_by_ai: "ChatGPT",
    initiator_character_id: "student_C",
    participant_character_ids: [...participants],
    interaction_type: "invitation_response",
    location: "channel: private_message",
    time_window: "afternoon",
    confirmed_facts: ["ひよりは午後の活動への参加意思を返信した。"],
    related_message_ids: ["msg-2026-05-04-student_E-01", "msg-2026-05-04-student_C-01"],
    pending_response: false,
    status: "accepted",
    related_event_ids: ["INT-2026-05-04-E-C-01"],
    character_knowledge: [
      { character_id: "student_C", basis: "experienced" },
      { character_id: "student_E", basis: "experienced" }
    ],
    notes: "午後の活動への参加意思を確認。具体的な時刻は未確定。",
    commitment: {
      commitment_id: "INT-2026-05-04-C-E-01",
      status: "accepted",
      scheduled_game_date: "2026-05-05",
      time_window: "afternoon",
      time_confirmation: "pending",
      location: "中庭の花壇そば",
      location_confirmation: "confirmed",
      participant_character_ids: [...participants]
    },
    ...overrides
  };
}
function planned(date = "2026-05-05", next = "2026-05-06", ids = ["INT-2026-05-04-C-E-01"], skipped = [], protectedDates = ["2026-05-06"]) {
  return {
    schema_version: "1.0",
    status: "planned",
    game_date: date,
    days_until_next_played_day: 1,
    next_played_date: next,
    skipped_game_dates: skipped,
    protected_dates: protectedDates,
    reason: "通常の時間進行",
    open_commitment_ids: ids,
    created_at: "2026-12-21T19:59:00+09:00",
    plan_revisions: []
  };
}
function log(entries) {
  return { schema_version: "1.0", purpose: "test", entry_schema: {}, rules: [], entries };
}

test("accepted appointment is structured separately from the invitation event", () => {
  const result = validateInteractionLog(log([acceptedEntry()]));
  assert.deepEqual(result.errors, []);
  assert.equal(result.commitments.length, 1);
  assert.equal(result.commitments[0].scheduled_game_date, "2026-05-05");
  assert.equal(result.commitments[0].time_confirmation, "pending");
});

test("an invitation or a pending exact-time proposal is not an accepted commitment", () => {
  const invitation = acceptedEntry({
    event_id: "INT-2026-05-04-E-C-01",
    initiator_character_id: "student_E",
    interaction_type: "invitation",
    status: "ongoing",
    pending_response: true,
    commitment: undefined
  });
  const timeProposal = {
    ...invitation,
    event_id: "INT-2026-05-04-E-C-02",
    interaction_type: "follow_up",
    confirmed_facts: ["15時ごろを提案した。"],
    related_event_ids: ["INT-2026-05-04-C-E-01"]
  };
  const data = log([acceptedEntry(), invitation, timeProposal]);
  const result = validateInteractionLog(data);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(validateDayPlanCommitments(planned(), data), []);
});

test("an accepted commitment on a skipped date blocks the day plan", () => {
  const p = planned("2026-05-04", "2026-05-06", ["INT-2026-05-04-C-E-01"], ["2026-05-05"], ["2026-05-06"]);
  const errors = validateDayPlanCommitments(p, log([acceptedEntry()]));
  assert.ok(errors.some(x => x.includes("skips an accepted commitment date")));
});

test("a commitment on the next played date must be protected and listed", () => {
  const entry = acceptedEntry({
    commitment: {
      ...acceptedEntry().commitment,
      scheduled_game_date: "2026-05-06"
    }
  });
  const p = planned("2026-05-05", "2026-05-06", ["INT-2026-05-04-C-E-01"], [], []);
  const errors = validateDayPlanCommitments(p, log([entry]));
  assert.ok(errors.some(x => x.includes("must protect accepted commitment date")));
});

test("a later append-only update can confirm the exact time", () => {
  const update = {
    ...acceptedEntry(),
    event_id: "INT-2026-05-05-E-C-03",
    game_date: "2026-05-05",
    interaction_type: "follow_up",
    status: "ongoing",
    pending_response: false,
    confirmed_facts: ["15時ごろに合流することを確認した。"],
    commitment: undefined,
    commitment_update: {
      commitment_id: "INT-2026-05-04-C-E-01",
      time_detail: "15:00頃",
      time_confirmation: "confirmed",
      reason: "双方が具体的な時刻を確認した。"
    }
  };
  const result = validateInteractionLog(log([acceptedEntry(), update]));
  assert.deepEqual(result.errors, []);
  assert.equal(result.commitments[0].time_detail, "15:00頃");
  assert.equal(result.commitments[0].time_confirmation, "confirmed");
});

test("a completed commitment is removed from the open commitment set", () => {
  const completion = {
    ...acceptedEntry(),
    event_id: "INT-2026-05-05-C-E-03",
    game_date: "2026-05-05",
    interaction_type: "shared_activity",
    status: "completed",
    pending_response: false,
    confirmed_facts: ["約束した活動を実施した。"],
    commitment: undefined,
    commitment_update: {
      commitment_id: "INT-2026-05-04-C-E-01",
      status: "completed",
      reason: "活動を実施した。"
    }
  };
  const data = log([acceptedEntry(), completion]);
  assert.deepEqual(validateInteractionLog(data).errors, []);
  assert.deepEqual(validateDayPlanCommitments(planned("2026-05-06", "2026-05-07", [], [], ["2026-05-07"]), data), []);
});

test("accepted legacy records without a structured commitment fail closed", () => {
  const entry = acceptedEntry({ commitment: undefined });
  assert.ok(validateInteractionLog(log([entry])).errors.some(x => x.includes("no structured commitment")));
});

test("duplicate commitment IDs and malformed dates are rejected", () => {
  const first = acceptedEntry();
  const second = acceptedEntry({ event_id: "INT-2026-05-04-C-E-02" });
  second.commitment.commitment_id = first.event_id;
  second.commitment.scheduled_game_date = "2026-02-30";
  const errors = validateInteractionLog(log([first, second])).errors;
  assert.ok(errors.some(x => x.includes("Duplicate commitment_id")));
  assert.ok(errors.some(x => x.includes("must be a real YYYY-MM-DD date")));
});

test("legacy interaction event without pending_response remains readable", () => {
  const legacy = acceptedEntry({ pending_response: undefined });
  assert.deepEqual(validateInteractionLog(log([legacy])).errors, []);
});

test("pending_response is boolean whenever supplied", () => {
  const entry = acceptedEntry({ pending_response: "false" });
  assert.ok(validateInteractionLog(log([entry])).errors.some(x => x.includes("pending_response must be boolean")));
});
