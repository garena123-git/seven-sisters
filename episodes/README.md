# Episode Theater data

- `drafts/<episode_id>.json`: review/revision in progress.
- `published/<episode_id>.json`: GM-validated official episode.
- `index.json`: append-only listing of published episodes for the Observer Console.
- `records/` is reserved for future derived indexes; episode source-of-truth remains the JSON record in drafts or published.

The repository is Public. A draft stored in a public Git branch is not confidential even when it is excluded from the Pages site. Never store secrets or real personal information here.
- Publication is atomic: move the approved record from `drafts/` to `published/` and append its entry to `index.json` in the same commit. The Observer Console reads only the published index and records.
