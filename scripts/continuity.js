"use strict";

const COMMITMENT_STATUSES = new Set(["accepted", "completed", "cancelled"]);
const TIME_WINDOWS = new Set(["morning", "lunch", "afternoon", "after_school", "evening", "unspecified"]);
const CONFIRMATION_STATES = new Set(["pending", "confirmed", "not_required"]);
const EVENT_STATUSES = new Set(["initiated", "ongoing", "accepted", "completed", "declined", "unanswered"]);
const EVENT_TYPES = new Set(["greeting", "conversation", "invitation", "shared_activity", "consultation", "message", "follow_up", "invitation_response", "in_person_meeting", "other"]);

function isDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validateInteractionLog(log, options = {}) {
  const errors = [];
  const allowedCharacters = options.characterIds ? new Set(options.characterIds) : null;
  if (!log || typeof log !== "object" || Array.isArray(log)) return ["records/interaction_log.json must be an object."];
  if (!Array.isArray(log.entries)) return ["interaction_log.entries must be an array."];
  const ids = new Set();
  const commitments = new Map();

  for (let index = 0; index < log.entries.length; index += 1) {
    const entry = log.entries[index];
    const label = `interaction_log.entries[${index}]`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      errors.push(label + " must be an object.");
      continue;
    }
    if (typeof entry.event_id !== "string" || !entry.event_id.trim()) errors.push(label + ".event_id is required.");
    else if (ids.has(entry.event_id)) errors.push("Duplicate interaction event_id: " + entry.event_id);
    else ids.add(entry.event_id);

    if (!isDate(entry.game_date)) errors.push(label + ".game_date must be a real YYYY-MM-DD date.");
    if (typeof entry.recorded_at !== "string" || !entry.recorded_at.trim()) errors.push(label + ".recorded_at is required.");
    if (!["ChatGPT", "Muse", "Grok"].includes(entry.recorded_by_ai)) errors.push(label + ".recorded_by_ai is invalid.");
    if (typeof entry.initiator_character_id !== "string" || !entry.initiator_character_id.trim()) errors.push(label + ".initiator_character_id is required.");
    if (!Array.isArray(entry.participant_character_ids) || entry.participant_character_ids.length < 1) errors.push(label + ".participant_character_ids must be a non-empty array.");
    else {
      if (new Set(entry.participant_character_ids).size !== entry.participant_character_ids.length) errors.push(label + ".participant_character_ids must be unique.");
      if (allowedCharacters) for (const id of entry.participant_character_ids) if (!allowedCharacters.has(id)) errors.push(label + " has unknown participant: " + id);
      if (!entry.participant_character_ids.includes(entry.initiator_character_id)) errors.push(label + ".initiator_character_id must be a participant.");
    }
    if (!EVENT_TYPES.has(entry.interaction_type)) errors.push(label + ".interaction_type is invalid.");
    if (!TIME_WINDOWS.has(entry.time_window)) errors.push(label + ".time_window is invalid.");
    if (!EVENT_STATUSES.has(entry.status)) errors.push(label + ".status is invalid.");
    if (typeof entry.location !== "string" || !entry.location.trim()) errors.push(label + ".location is required.");
    if (entry.pending_response !== undefined && typeof entry.pending_response !== "boolean") errors.push(label + ".pending_response must be boolean when supplied.");
    if (!Array.isArray(entry.confirmed_facts) || entry.confirmed_facts.some(x => typeof x !== "string" || !x.trim())) errors.push(label + ".confirmed_facts must be an array of non-empty strings.");
    if (!Array.isArray(entry.related_event_ids)) errors.push(label + ".related_event_ids must be an array.");
    else if (new Set(entry.related_event_ids).size !== entry.related_event_ids.length) errors.push(label + ".related_event_ids must be unique.");
    if (entry.related_message_ids !== undefined && !Array.isArray(entry.related_message_ids)) errors.push(label + ".related_message_ids must be an array when supplied.");
    else if (Array.isArray(entry.related_message_ids) && new Set(entry.related_message_ids).size !== entry.related_message_ids.length) errors.push(label + ".related_message_ids must be unique.");
    if (!Array.isArray(entry.character_knowledge)) errors.push(label + ".character_knowledge must be an array.");
    else for (const knowledge of entry.character_knowledge) {
      if (!knowledge || typeof knowledge !== "object" || typeof knowledge.character_id !== "string" || !["experienced", "witnessed", "heard", "public", "unknown"].includes(knowledge.basis)) errors.push(label + ".character_knowledge contains an invalid record.");
      else if (allowedCharacters && !allowedCharacters.has(knowledge.character_id)) errors.push(label + ".character_knowledge contains an unknown character: " + knowledge.character_id);
    }

    if (entry.status === "accepted" && !entry.commitment) errors.push(label + " has status=accepted but no structured commitment. Record the accepted date/time/location separately from the invitation.");
    if (entry.commitment !== undefined) {
      const c = entry.commitment;
      if (entry.status !== "accepted") errors.push(label + ".commitment is only allowed on the acceptance event (status=accepted).");
      if (!c || typeof c !== "object" || Array.isArray(c)) errors.push(label + ".commitment must be an object.");
      else {
        if (c.commitment_id !== entry.event_id) errors.push(label + ".commitment.commitment_id must equal its acceptance event_id.");
        if (!COMMITMENT_STATUSES.has(c.status) || c.status !== "accepted") errors.push(label + ".commitment.status must begin as accepted.");
        if (!isDate(c.scheduled_game_date)) errors.push(label + ".commitment.scheduled_game_date must be a real YYYY-MM-DD date.");
        if (!TIME_WINDOWS.has(c.time_window)) errors.push(label + ".commitment.time_window is invalid.");
        if (!CONFIRMATION_STATES.has(c.time_confirmation)) errors.push(label + ".commitment.time_confirmation is invalid.");
        if (c.time_confirmation === "confirmed" && (typeof c.time_detail !== "string" || !c.time_detail.trim())) errors.push(label + ".commitment.time_detail is required when time_confirmation=confirmed.");
        if (c.time_detail !== undefined && typeof c.time_detail !== "string") errors.push(label + ".commitment.time_detail must be a string.");
        if (c.location !== null && (typeof c.location !== "string" || !c.location.trim())) errors.push(label + ".commitment.location must be a non-empty string or null.");
        if (!CONFIRMATION_STATES.has(c.location_confirmation)) errors.push(label + ".commitment.location_confirmation is invalid.");
        if (c.location_confirmation === "confirmed" && (typeof c.location !== "string" || !c.location.trim())) errors.push(label + ".commitment.location is required when location_confirmation=confirmed.");
        if (!Array.isArray(c.participant_character_ids) || c.participant_character_ids.length < 2) errors.push(label + ".commitment.participant_character_ids must contain at least two participants.");
        else {
          if (new Set(c.participant_character_ids).size !== c.participant_character_ids.length) errors.push(label + ".commitment.participant_character_ids must be unique.");
          if (allowedCharacters) for (const id of c.participant_character_ids) if (!allowedCharacters.has(id)) errors.push(label + ".commitment has unknown participant: " + id);
          const outer = [...(entry.participant_character_ids || [])].sort();
          const inner = [...c.participant_character_ids].sort();
          if (JSON.stringify(outer) !== JSON.stringify(inner)) errors.push(label + ".commitment participants must match the event participants.");
        }
        if (commitments.has(c.commitment_id)) errors.push("Duplicate commitment_id: " + c.commitment_id);
        else commitments.set(c.commitment_id, { ...c, source_event_id: entry.event_id });
      }
    }

    if (entry.commitment_update !== undefined) {
      const update = entry.commitment_update;
      if (!update || typeof update !== "object" || Array.isArray(update)) errors.push(label + ".commitment_update must be an object.");
      else {
        const current = commitments.get(update.commitment_id);
        if (!current) errors.push(label + ".commitment_update refers to an unknown or not-yet-created commitment: " + update.commitment_id);
        if (current) {
          if (!(entry.participant_character_ids || []).some(id => current.participant_character_ids.includes(id))) errors.push(label + ".commitment_update must be recorded by an event involving one of the commitment participants.");
          if (["completed", "cancelled"].includes(current.status)) errors.push(label + ".commitment_update cannot modify a terminal commitment.");
          if (update.scheduled_game_date !== undefined && update.scheduled_game_date !== current.scheduled_game_date && (typeof update.reason !== "string" || !update.reason.trim())) errors.push(label + ".commitment_update requires a reason when rescheduling.");
          if (update.status !== undefined && update.status !== current.status && (typeof update.reason !== "string" || !update.reason.trim())) errors.push(label + ".commitment_update requires a reason when changing status.");
        }
        if (update.status !== undefined && !COMMITMENT_STATUSES.has(update.status)) errors.push(label + ".commitment_update.status is invalid.");
        if (update.scheduled_game_date !== undefined && !isDate(update.scheduled_game_date)) errors.push(label + ".commitment_update.scheduled_game_date is invalid.");
        if (update.time_window !== undefined && !TIME_WINDOWS.has(update.time_window)) errors.push(label + ".commitment_update.time_window is invalid.");
        if (update.time_confirmation !== undefined && !CONFIRMATION_STATES.has(update.time_confirmation)) errors.push(label + ".commitment_update.time_confirmation is invalid.");
        if (update.time_confirmation === "confirmed" && (typeof update.time_detail !== "string" || !update.time_detail.trim())) errors.push(label + ".commitment_update.time_detail is required when time_confirmation=confirmed.");
        if (update.location_confirmation !== undefined && !CONFIRMATION_STATES.has(update.location_confirmation)) errors.push(label + ".commitment_update.location_confirmation is invalid.");
        if (update.location_confirmation === "confirmed" && (typeof update.location !== "string" || !update.location.trim())) errors.push(label + ".commitment_update.location is required when location_confirmation=confirmed.");
        if (update.reason !== undefined && (typeof update.reason !== "string" || !update.reason.trim())) errors.push(label + ".commitment_update.reason must be non-empty when supplied.");
        if (current) commitments.set(update.commitment_id, { ...current, ...update, source_event_id: current.source_event_id });
      }
    }
  }
  return { errors, commitments: [...commitments.values()] };
}

function validateDayPlanCommitments(plan, interactionLog) {
  const errors = [];
  if (!plan || plan.status !== "planned") return errors;
  if (!isDate(plan.game_date) || !isDate(plan.next_played_date)) return ["day plan has invalid dates; commitment horizon cannot be checked."];
  if (!Array.isArray(plan.open_commitment_ids)) return ["gm/day_plan.open_commitment_ids must be an array."];
  if (new Set(plan.open_commitment_ids).size !== plan.open_commitment_ids.length) errors.push("gm/day_plan.open_commitment_ids contains duplicate IDs.");

  const validated = validateInteractionLog(interactionLog);
  errors.push(...validated.errors);
  if (validated.errors.length) return errors;

  if (!Array.isArray(plan.skipped_game_dates)) errors.push("gm/day_plan.skipped_game_dates must be an array.");
  if (!Array.isArray(plan.protected_dates)) errors.push("gm/day_plan.protected_dates must be an array.");
  const skipped = new Set(Array.isArray(plan.skipped_game_dates) ? plan.skipped_game_dates : []);
  const protectedDates = new Set(Array.isArray(plan.protected_dates) ? plan.protected_dates : []);
  const expectedOpen = [];
  for (const commitment of validated.commitments) {
    if (commitment.status !== "accepted") continue;
    const date = commitment.scheduled_game_date;
    if (date > plan.game_date && date <= plan.next_played_date) {
      if (skipped.has(date)) errors.push("day plan skips an accepted commitment date: " + date + " (" + commitment.commitment_id + ").");
      if (!protectedDates.has(date)) errors.push("day plan must protect accepted commitment date " + date + " (" + commitment.commitment_id + ").");
    }
    if (date >= plan.game_date && date <= plan.next_played_date) expectedOpen.push(commitment.commitment_id);
  }
  const actual = [...plan.open_commitment_ids].sort();
  const expected = expectedOpen.sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    errors.push("gm/day_plan.open_commitment_ids must list exactly the accepted commitments within the current-to-next-played-date horizon. Expected: [" + expected.join(", ") + "]; received: [" + actual.join(", ") + "].");
  }
  for (const id of plan.open_commitment_ids) {
    if (!validated.commitments.some(c => c.commitment_id === id && c.status === "accepted")) {
      errors.push("gm/day_plan references an unknown or non-open commitment: " + id);
    }
  }
  return errors;
}

module.exports = { validateInteractionLog, validateDayPlanCommitments, isDate };
