# GM Maintenance Records

This directory is reserved for future maintenance metadata and reports. It is not part of game state and must never be used to store character or narrative records.

Current rollout: **Phase 1 — audit-only**.

Until a later phase is explicitly enabled:
- Do not create or update persistent audit history here.
- Do not write maintenance state, repair queues, or checkpoint records.
- Keep each audit report in the corresponding automation run output.
- Do not infer that the existence of this directory grants write permission.

The governing policy is [specs/SELF_MAINTENANCE.md](../../specs/SELF_MAINTENANCE.md).
