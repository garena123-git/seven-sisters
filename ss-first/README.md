# SS-first Workspace（本実装・切替前）

SS-first narrative modelの本実装ワークスペース。設計正本は `docs/SS_FIRST_NARRATIVE_MODEL.md`。

- `state.json` — 運用状態。現在 `mode: design_implementation_not_cutover`。正史書き込み無効。
- `cards/` — Narrative GMのStory Card（`SS-CARD-NNNN.json`）
- `episodes/` — 作者AIの短編SS（`SS-EP-NNNN.json`）
- `ledger/` — Fact Ledger（`SS-LEDGER-NNNN.json`）。正史候補の管理単位。
- `evaluations/` — 品質・運用負荷の評価記録
- `audit_log.json` — 追記専用監査ログ（hash chainで改変検出）

注意:
- 非正史パイロット（PR #7、`pilot/ss-first/`）とは分離する。パイロット成果物をここへコピーしない。
- 旧slot運用は停止中。再開・正史切替・既存記録移行は別途ユーザーの承認が必要。
- 検証: `node scripts/ss-first.js validate`（`scripts/validate.js` にも組み込み済み）
