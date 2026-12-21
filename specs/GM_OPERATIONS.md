# GM OPERATIONS

## 目的
GMの運営判断をキャラクター更新slotから分離し、GMを「共有世界・進行の管理者」、各担当AIを「自分のキャラクターの作者」として運用する。GMはキャラクターの内面や選択を代行しない。

## 固定スケジュール
タイムゾーンはAsia/Tokyo。
- 04:00 — preflight。現在のphase schedule、day plan、カレンダー、授業、施設、確定約束、継続イベントを確認する。phase 1では当日の共有環境とday plan、phase 2では同じgame_dateの後半引継ぎを確認する。
- 22:00 — review。対象real_dateの8 slotを確認し、phase 1なら中間レビュー、phase 2なら16 slot全体の終日レビューを行う。
この2回は独立したGM運営処理であり、8枠のキャラクターローテーション、turn_id、ゲーム内日付のslot数を消費しない。

## 移行状態
正本は `gm/operations_state.json`。
- `shadow`：独立GMタスクは読み取り専用。checkpoint候補、期限切れpending、cursor、day plan、phase、16 slot整合性を照合して報告する。既存ChatGPT Slotsが従来どおりGMのpreflight・レビュー・日付進行を行う。
- `active`：独立GMタスクがGM管理処理の実行主体。ChatGPT Slotsは担当キャラクター更新に専念する。
現状はshadow。activeへ変更するまで既存ChatGPT SlotsからGM処理を削除しない。

## checkpoint種別と条件
| type | 実行時刻 | 完了条件 |
|---|---|---|
| phase1_preflight | 04:00 | phase 1のslot-01開始前。world_state cursor、rotation schedule、day plan、migration状態が一致 |
| phase2_preflight | 04:00 | phase 2のslot-01開始前。同一game_dateのday planと前半レビュー引継ぎを確認 |
| midpoint_review | 22:00 | phase 1の8 slotすべてがcommitted/skipped |
| game_day_close | 22:00 | 同一game_dateの前半・後半16 slotすべてがcommitted/skipped。day planが対象game_dateと一致 |

checkpoint IDは `<type>:<game_date>`。成功した処理の記録は、処理内容と同じ原子的Gitコミットに含める。既存IDがあるcheckpointは再実行しない。レビュー中に不整合を検出した場合は日付進行せず停止する。

## 実行順序
1. 最新mainを取得し、migration status、world_state、rotation_schedule、time_progression、gm/current_state、day_plan、update_historyを照合する。
2. 期限切れpending slotがあれば、active modeでは古い順に各slotをskip確定する。実行窓内・未来・terminal済みslotには触れない。shadow modeでは候補を報告するだけ。
3. 実行時刻に対応するpreflightまたはreviewのcheckpointを判定する。
4. すべての条件を満たす場合だけGM管理データを更新する。複数ファイルの更新は単一の原子的コミットとする。
5. commit後にcheckpoint ledgerとCI結果を確認する。途中失敗時は完了扱いにせず、最新mainから再判定する。

## 権限境界
GMが管理できるもの：カレンダー、授業、時間割、行事、天候、施設、共有環境、共通イベントの条件・機会、時系列、所在の整合性、継続イベント、day plan、skip・レビュー・日付進行。
GMが更新してはならないもの：キャラクターの内面、恋愛感情、意思決定、告白・拒絶・和解、個人日記、人格状態スナップショット、本人側の主観的relationship_views、担当AIが所有する個人メッセージの送信・既読。
イベントの条件・場所・時間・参加可能性はGMが設定できるが、参加・反応・感情・結果は担当AIが決定する。教師と生徒の関係は教育者としての境界を守る。

## 情報境界
GMは運営上必要な全体記録を参照できる。ただし、他キャラクターの内面・人格状態・非公開内面返信を、そのキャラクターが知っている情報として扱わない。GMが把握した情報を作中の人物に自動共有しない。
- 共有イベントの正本は `records/interaction_log.json.entries`。同ファイルの `events` は簡略・旧形式の補助インデックスであり、網羅的な一覧として扱わない。preflight・reviewではentriesをevent_idと関連IDで検索し、completedイベント、当事者の日記、私信とGM確定環境の継続状態を照合する。
- 既存completedイベントと当事者記録で実施済みと確認できる活動を、古いGMメモだけを根拠に「継続中」「未確定」へ戻さない。shadow modeで既存ChatGPT SlotsがGM処理を担当する場合は、裏付けのあるGMメモのみ訂正し、gm_notesへ監査記録を追記する。active modeでは独立GM Operationsが同じ原則でGM管理データを訂正する。担当キャラクターのslot、日記、私信、既存イベントを遡及変更・重複作成しない。
- イベント記録の有無が判断できない場合は、entries全体を検索してから停止理由を確定する。events配列だけの検索結果を「共有イベント記録なし」の根拠にしない。
関係性の俯瞰は主観的な関係認識、実際の交流、メッセージ状態、未完了の約束を分けて集約する。単一の好感度数値へ安易に集約しない。

正式な移行作業のチェックリストは `specs/GM_CUTOVER_CHECKLIST.md` を参照する。

## shadowからactiveへの切替条件
最低1つのgame_date全体をshadowで観測する。次のすべてを満たすこと。
- phase1_preflight、phase2_preflight、midpoint_review、game_day_closeの候補をそれぞれ観測できた。
- 少なくとも1つのgame_dateで前半・後半16 slotとday planの整合性を確認できた。
- 説明できないcursor、日付、migration、day planの不一致が0件。
- 期限切れpendingの検出順と既存skip規則に矛盾がない。
- 既存ChatGPT SlotsによるGM判断とshadow結果の差異が解消されている。
切替時は `gm/operations_state.json`、GM Operationsタスク、ChatGPT Slotsタスク、Museへの指示を同じ移行計画に従って更新する。GM taskを先にactive化してからslot側のGM処理を停止し、二重権限・無担当期間を作らない。


## 正式なgame-day close監査レコード
既存ChatGPT Slotsがshadow期間中に終日closeを行った場合、またはactive移行後にGM Operationsがcloseを行う場合、`system/time_progression.json` の `progression_history` に次の形式で1件追記する。これによりshadow GMは、旧GMが既に日付進行を実行したケースと、未処理ケースを区別できる。

```json
{
  "event": "game_day_closed",
  "real_date": "2026-12-19",
  "game_date": "2026-05-03",
  "turn_id": "2026-12-19:slot-08",
  "status": "completed",
  "next_game_date": "2026-05-04",
  "days_until_next_played_day": 1,
  "skipped_game_dates": [],
  "reason": "翌日のプレイを継続する",
  "protected_dates": ["2026-05-04"],
  "recorded_at": "2026-12-19T20:59:00+09:00"
}
```

`turn_id` はphase 2 slot-08（game_day_slot_index 16）のterminal turn IDと一致させる。`next_game_date` は適用したday planの `next_played_date` と一致させる。`real_date` はphase 2のreal_date、`game_date` は閉じた旧game_dateを記録する。shadow監査はこのレコード、次game_dateのworld_state/current_state、次day_plan、slot-16のterminal状態を合わせて検証する。日付進行済みの場合は再度closeせず、`game_day_close_observed` として報告する。


## active運用でのslot skip fallback
GM Operationsは04:00/22:00に全体のskip sweepを行う。ただし、その実行時刻より前にキャラクターslotが起動した際、先行slotに期限切れpendingが残っている可能性がある。
active modeでは、各slot AIは `specs/SKIP_RULES.md` に従って先行する期限切れslotだけをfallbackとして処理してよい。これはGM全体レビューではなく、ローテーションを継続するためのslot単位の端末確定である。GM Operationsは次回起動時に最新mainから再確認し、既にterminalとなったslotを再処理しない。


## Active executor transaction protocol

Active modeの判定と純粋状態遷移は `scripts/gm-operations-active.js` を正とする。

runtime validationは当日schedule欠落を例外にせず、reconciliation errorとして返す。欠損状態ではfail-closedで停止する。既存の `scripts/gm-operations.js` はmodeを読み、shadowでは従来のread-only inspector、activeではActive plannerへ分岐する。

- **期限切れskip**：`planActiveGMOperations` が返す最古の1件だけを処理する。`buildSkipTransition` が返すrotation schedule、update history、world_state、gm/current_stateを単一Git commitに含める。成功後は最新mainを再取得して再判定する。個人日記、人格状態、subjective relationship、個人メッセージは変更しない。
- **preflight**：04:00の対象phase・cursor・day_plan一致を確認する。`buildPreflightTransition` に `confirmedEnvironment`、`gmNote`、`recordedAt` を渡し、返された `gmCurrentState` と `operationsState` をcommit対象にする。カレンダー、時間割、確定約束、確定イベント等のGM管理データを更新する場合も同じ原子的commitに含める。不確かな情報を確定扱いしない。phase 2では同じgame_dateのphase 1環境を引き継ぐ。
- **midpoint review**：22:00にphase 1の8 slotがすべてterminalであることを確認する。`buildMidpointReviewTransition` に `reviewNote`、`recordedAt` を渡し、返された `gmCurrentState` と `operationsState` を同一commitに含める。game_dateとcursorは変更しない。
- **game-day close**：22:00に前後半16 slotがterminalで、phase 2終端cursorがclose-wait sentinelである場合だけ実行する。`buildCloseTransition` が返す次phase二件のschedule、world_state、gm/current_state、time_progressionのgame_day_closed監査記録、次day_plan、operations checkpointを単一commitに含める。
- **idempotency**：checkpoint IDは `type:game_date`。既存IDは再実行しない。commit成功前にcheckpointを完了扱いにしない。ref更新は取得済みHEADをexpected SHAとして使い、競合時は最新mainから全条件を再判定する。force pushは禁止。

### Active modeのslot cursor ownership

slot AIは、担当キャラクターの記録と同じ原子的commitで通常のslot終端カーソルを更新してよい。これはGMレビューや日付進行ではなく、slot sequenceの機械的な進行である。

- world_stateとgm/current_stateは、current_real_date・current_game_date・current_phase・next_slot_index・current_turn_idを一致させる。current_phaseは該当real_dateのrotation_schedule.phaseと一致させ、欠落も不整合として扱う。

- 通常slot（slot-01〜07）は次slotへ進める。
- phase 1 slot-08の確定後は次real_dateのphase 2 slot-01へ進め、同じgame_dateを維持する。midpoint reviewとcheckpointは独立GMが22:00に行う。
- phase 2 slot-08の確定後は次のreal_dateやgame_dateを作成せず、world_stateとgm/current_stateを同じphase 2 real_date/game_dateに留める。next_slot_indexを8、current_turn_idをphase 2 slot-08のturn_id、gm_phaseをawaiting_game_day_close、statusをawaiting_gm_closeとする。このclose-wait sentinelを解除し次game_dateへ進められるのはGM Operationsだけである。
- slot AIはsentinelを見た場合、新しいgame_dateの行動・schedule・day planを作成せず停止する。

Pure transition builderは状態候補を返すだけでGitHubへ書き込まない。GMタスクは常に最新mainを取得し、候補の全ファイルを一つのGit Data API commitにまとめ、expected SHA付きでmainを更新する。

### Active plannerにおける約束・day planのfail-closed検証

- Active modeのpreflight、midpoint review、game-day closeでは、`planActiveGMOperations` と各transition builderへ、同一HEADから取得した `records/interaction_log.json` 全体を `interactionLog` として渡す。ファイル欠落時に空のentriesへ置き換えない。
- `planActiveGMOperations` は `scripts/continuity.js` の `validateInteractionLog` と `validateDayPlanCommitments` を利用し、day_plan.open_commitment_ids・accepted commitment・protected_dates・skipped_game_datesの一致を事前に確認する。不一致時は `commitment_day_plan_reconciliation_required` で停止し、preflight・midpoint・date closeを実行しない。
- `buildCloseTransition` は現行day_planだけでなく、次の `nextDayPlan` も同じinteractionLogで検証する。次の計画がaccepted commitmentをスキップする、保護していない、open IDが不足・過剰の場合は遷移を拒否する。
- 期限切れslotの単発skipは、GM全体の日付進行とは別の端末確定として引き続き処理できる。ただしskipそのものはgame_dateを進めず、accepted commitmentを変更しない。
- `buildSkipTransition` が作る新規記録の注記は `operational_note` とする。既存履歴の `narrative_note` は変更せず、作中の事実やキャラクター知識として扱わない。
- Active executorのテストでは、accepted commitmentがopen_commitment_idsから欠けたpreflight、次のday planが約束日をskipするclose、正常な保護済み約束、skip noteのフィールドをそれぞれ検証する。


## Phase-2 slot-01 handoff contract

The transition after phase-1 slot-08 deliberately sets `gm/current_state.json` to `gm_phase: "awaiting_phase_2_slot_01"` and `status: "ready"`. This marker is the expected handoff state for phase-2 slot-01; it is not a stale GM lock and must not block the assigned character slot. The marker is GM lifecycle metadata and is not required to be duplicated in `system/world_state.json`. The shared cursor fields (`current_real_date`, `current_game_date`, `current_phase`, `next_slot_index`, `current_turn_id`) must still match exactly in both state files.

A phase-2 slot-01 start is valid only when all of the following hold:
- The current real-date schedule is `after_school_to_sleep`, its `game_date` matches both state files, and its slot-01 is the current pending turn.
- `gm/current_state.json` has `gm_phase: "awaiting_phase_2_slot_01"` and `status: "ready"`.
- The immediately preceding real-date schedule is `morning_to_school_end` for the same `game_date`, and all eight phase-1 slots are `committed` or `skipped`.
- The existing day plan remains `planned` for that same `game_date`. Phase-2 preflight verifies the carry-over; in shadow mode it does not mutate or clear the marker.

After phase-2 slot-01 is committed or skipped, the slot transition changes `gm_phase` to `slot_sequence_in_progress` while advancing the cursor to slot-02. A missing marker, a marker at another cursor, or an incomplete/mismatched phase-1 predecessor is a genuine reconciliation error. Do not repair this by changing character records or by advancing the game date.


## ユーザー承認による時間外slot復旧
通常の実行窓を過ぎたpending slotは、原則として実行・バックフィルせず、既定のskip規則に従う。ただし、ユーザーが対象slotの `turn_id` と担当キャラクターを明示したうえで、時間外の再実行を明確に承認・依頼した場合に限り、その一枠だけを一度限りの `user_authorized_late_recovery` として実行できる。

実行直前に最新mainを再取得し、次の条件をすべて確認する。
- 対象slotがschedule上で `pending` であり、同じ `turn_id` がupdate historyにcommitted/skippedとして存在しない。
- world_stateとgm/current_stateの共通cursorが対象slotを指し、real_date・game_date・phase・担当AI・character_idがscheduleと一致する。
- 対象slotより後続のslotが一件もterminal化していない。後続slotがterminalの場合は順序を戻さず、復旧を中止する。
- 対象slotがskip済み・commit済み・別turnへ移行済みでない。

復旧時は元の `turn_id`、`real_date`、`game_date`、担当AI、character_idを維持する。schedule slotとupdate historyに `recovery.type=user_authorized_late_recovery`、`authorized_by`、`authorized_at`、`executed_outside_normal_window=true` を記録し、AI更新日誌にも時間外のユーザー承認による一回限りの復旧であることを明記する。キャラクター記録・必要な台帳・schedule・update history・cursor handoff・deploy requestを通常slotと同じ単一の原子的Git commitに含める。

復旧は対象slot一件だけに適用し、他の期限切れslotを遡及実行しない。slotのterminal化に伴う通常のcursor handoff以外に、game_dateの進行、skip履歴の変更、固定ローテーションの変更を行わない。ユーザーの承認は当該turn_idだけに有効であり、今後の時間外実行を包括的に許可するものではない。詳細な記録形式は `specs/UPDATE_PROTOCOL.md` の User-authorized late recovery を正とする。

## Narrative quality監査とEpisode Theater
物語品質の監視は specs/NARRATIVE_QUALITY.md、環境・機会への介入は specs/GM_INTERVENTION_RULES.md、共同エピソード制作は specs/EPISODE_THEATER.md を正本とする。これらは既存のGM進行処理とは独立した機能であり、GM checkpoint・slot・game_date・cursorを消費しない。
- shadowでは品質評価、提案、パラメータ、Episodeの状態遷移・公開をGitHubに書き込まない。監査レポート内で候補を報告するだけ。
- active移行後の環境パラメータ適用はGM管理ファイルに限り、承認済み提案・許可済みパラメータ・同一原子的コミットを必須とする。キャラクター個人記録、内面、恋愛感情、関係性数値、私信、既読は対象外。
- Episodeの起案・参加AIレビュー・起案者修整は担当AIの通常slotに追加する作業として扱う。公開は全担当AIの現行version承認とGMの公開前検証が揃った場合だけ。
- Episode公開によって個人日記・人格状態・relationship_views・interaction_logを自動更新しない。各記録は既存の所有権と追記専用ルールに従う。
- GitHub Pagesは episodes/index.json と episodes/published/ のみ配信し、draftsを配信物へ含めない。ただしPublic repositoryのdraft branch/commitはGitHub上で公開される点に注意する。


## 現実のJST時計と次回cursorの日付を分離する

`world_state.current_real_date` と `gm/current_state.current_real_date` は「次に実行するslotの日付」を示す。phase 2 slot-08のcloseが20:00前後に完了すると、現実の暦日がまだ同日でも、これらのcursorは翌real_dateへ先行する。したがってcursorの日付を現在の壁時計の日付として扱ってはならない。

- checkpoint実行時の `now` は、Asia/Tokyoの現実のJST日時から独立に取得する。offset付きISO 8601日時を優先し、UTC値を使う場合も必ずJSTへ変換する。
- `world_state` / `gm/current_state` の `current_real_date` はcursor照合にのみ使い、現実時刻の代用にしない。
- phase 2 slot-08のclose完了後、同じ夜の22:00監査では、当日のphase 2 schedule、16 slot terminal、`game_day_closed` record、次real_dateのcursor、次day planを照合する。一致すれば `already_applied` / `game_day_close_observed` とし、翌日scheduleのpendingを期限切れ扱いしない。
- 期限切れpendingは、壁時計より前の日付、または壁時計と同日でslot実行窓の終了時刻を過ぎたものだけ。未来real_dateのpendingは期限切れではない。
- 正確なJST時計を取得できない、または実行時刻とtask実行窓が整合しない場合は、日付を推測せず `clock_unavailable` / `clock_mismatch` としてfail-closedで停止する。
- 回帰テスト `shadow treats a next-real-date cursor as future after same-night close` は、close後の翌日cursorを持つ22:00監査が前日phase 2のclose観測として扱われることを保証する。


## Shadow観測の証跡とread-only境界

shadow中の独立GM Operationsはread-onlyを維持する。観測結果の証跡は、`gm/operations_state.json` やゲーム状態JSONへcheckpointを書き込む方法ではなく、自動化タスクの実行レポート履歴に残す。shadowでは `completed_checkpoints` が空のままであることは正常であり、証跡不足を理由にshadowのread-only制約を破ってはならない。

各04:00/22:00起動のレポートには、`docs/GM_SHADOW_AUDIT_TEMPLATE.md` の項目を含める。最低限、実行時刻（offset付きJST）、対象checkpoint、参照したmain SHA、実際の壁時計日付、world_state/current_stateのcursor、phase schedule、day plan、期限切れpending候補、close recordとの照合結果、差異、read-only遵守を残す。`current_real_date` は次slotの日付であり壁時計日付の代用ではない。

active cutoverでは、同一の完全なgame_dateについてphase1_preflight、midpoint_review、phase2_preflight、game_day_close_observedの4種類のPASSレポートを実行履歴から取り出し、対象game_dateとmain SHAを対応づけて確認する。対象の異なるcheckpointを寄せ集めて1日分とみなさない。期限切れpendingや不整合が発生した場合は、その説明・解消結果も証跡に含める。切替時に証跡の要約をユーザー確認用の監査報告にまとめる。

