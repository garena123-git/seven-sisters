# GM CUTOVER CHECKLIST

この文書は `gm/operations_state.json` を `shadow` から `active` へ切り替える前後の手順を定義する。shadow観測が完了していない状態でactiveに変更してはならない。

## 1. Shadow観測の合格条件

最低1つのgame_dateを、phase 1開始からphase 2終端まで丸ごと観測する。シャドータスクの起動ログだけでなく、毎回のmainの状態とChatGPT Slotsが実際に確定した結果を照合する。各実行の証跡はGM Operations taskの実行レポート履歴に残し、`docs/GM_SHADOW_AUDIT_TEMPLATE.md` の項目を満たす。shadow中はoperations_stateやゲーム状態JSONへcheckpoint証跡を書き込まない。

- phase1_preflight：当日slot-01開始前のcursor、schedule、day_plan、migrationが一致。
- midpoint_review：phase 1の8 slotがすべてterminal。game_dateは変わっていない。
- phase2_preflight：同じgame_dateのphase 2開始前のcursor、前半引継ぎ、day_planが一致。
- game_day_close_observed：既存ChatGPT Slotsが終日closeを実施し、16 slotがterminal。progression_historyのgame_day_closed記録、次game_date、次day_plan、world_state/current_stateが一致。
- expired pendingが発生した場合、期限切れの判定とskip順がSKIP_RULESに一致し、terminal済みslotを重複処理しない。
- 説明できないcursor、real_date、game_date、phase、migration、day_planの不一致が0件。
- ChatGPT Slotsの従来のGM判断とshadowの判定に差がある場合、理由を解消し記録する。
- 4種類のPASSレポートはすべて同じ完全なgame_dateに属し、参照main SHA・実行時刻・cursor・schedule・day_plan・close recordが追跡できる。対象が異なる日付のcheckpointを寄せ集めない。
- shadow中の `completed_checkpoints` が空であることはread-only設計どおりであり、未完了checkpointと誤判定しない。

shadow開始がphase 1の途中だった場合、そのgame_dateは完全な観測対象に数えない。次のphase 1からphase 2 closeまでを観測する。

## 2. active executorの実装完了条件

**modeをactiveへ変更するだけでは切替完了ではない。** mainにはmode別guardrail、Active planner、skip/preflight/midpoint/close transition builder、phase 2 close-wait sentinelのvalidator、Active用テストが追加された。これらはpure transitionであり、GitHub commitの実行自体はGM Operations taskが最新mainとexpected SHAを使って行う。Active cutover前に以下を仕上げ・検証する。

- `validateOperationsState` と `schemas/gm_operations_state.schema.json` がshadow/active両方を判別し、modeに対応したguardrailsとcutover criteriaを検証する。
- `buildPreflightTransition` がconfirmed_environment・GMメモ・checkpointを一体化し、phase 2では同一game_dateのphase 1環境引継ぎを必須にする。
- Active planner / transition builderへ同一HEADのinteraction_logを渡し、preflight・midpoint・close前にaccepted commitmentとcurrent/next day planを横断検証する。約束日をskipする次day_planはclose拒否する。active skipは新規operational_noteを記録し、旧narrative_noteは保持する。
- `buildMidpointReviewTransition` がレビュー記録とcheckpointだけを追加し、game_date・cursorを変更しない。
- active guardrailsはGM管理データのcommit、world_state等の更新、期限切れslotのskip確定、終日レビュー・日付進行を許可する。ただしキャラクター個人日記、人格状態、本人側relationship_views、個人メッセージの送信・既読は引き続き禁止。
- GM処理を単一の原子的Gitコミットで行い、checkpointの二重実行を防ぐ。コミット成功前にcheckpointを完了扱いにしない。
- 04:00 preflight、22:00 midpoint/game-day close、期限切れpending、day plan保護対象、migration不一致、Git競合・失敗を含むテストを追加する。
- phase 1 midpointでは日付を進めず、phase 2で16 slotすべてがterminalの場合だけ日付を進める。
- 既存ChatGPT Slotsのmode routerを維持する。activeではGM処理を行わず、キャラクター更新のみを行う。ただしSKIP_RULESで認められた期限切れslotの単発fallbackは許可する。
- Museの保存済み自動タスクにもmode routerを反映し、active時はGMが確定した共有環境を読み、担当キャラクターのみを更新する。
- 新GM Operationsタスクのpromptをactive実行手順に更新し、最新mainのmodeを読むまで何も書き込まないfail-closed動作を確認する。

## 3. Cutoverの実行順序

1. shadow観測条件を満たしたことを、ユーザーと確認できる形でまとめる。
2. active executor、schema、validator、テスト、ChatGPT/Museのタスク指示を準備する。まだ `operations_state.mode` はshadowのままにする。
3. GM Operationsタスクをactive対応promptへ先に更新する。タスクは毎回mainのmodeを読むため、状態がshadowの間は読み取り専用を維持する。
4. ChatGPT SlotsとMuseの保存済みタスクのmode routerを確認する。active時にslot側がGMレビューや日付進行を重複実行しないことを確認する。
5. 全テスト成功後、単一コミットで `gm/operations_state.json` をactiveへ変更し、schema・validator・必要な運用文書を同期する。
6. mainのactive state、次checkpoint、GitHub Actionsを確認する。GM Operationsが実行を確認するまでは、ChatGPT/Museはmodeを読み違えて推測で動かない。
7. 最初のactive運用を監査し、GMタスクがGM管理処理を実行し、slot AIがキャラクター更新だけを行っていることを確認する。

## 4. Rollback

active運用で障害が発生した場合は、二重権限を避けるため、以下の順でshadowへ戻す。

1. GM Operationsタスクをshadow read-only promptへ戻す。
2. `gm/operations_state.json` をshadowへ戻し、全write guardrailsをfalseにする。
3. mainとcursorを照合し、最後に成功したatomic commit以降を再実行しない。
4. ChatGPT Slotsがshadow modeで従来のGM処理を再開することを確認する。
5. 既にterminalとなったslot、完了済みcheckpoint、適用済みday planを巻き戻したり二重処理したりしない。

## 5. 公開範囲の注意

seven-sisters本体リポジトリはPublicである。GitHub Pagesから除外しているファイルもGitHub上では公開される。active化しても非公開データの保護にはならない。秘密のGMメモ、APIキー、認証情報、公開すべきでない個人情報を本体リポジトリへ追加しない。GMだけの情報保存が必要になった段階でPrivateな保管先とアクセス経路を別途設計する。


## 6. 現在の実装状態（2026-12-19）

- Active plannerと純粋状態遷移helperを追加済み。期限切れskipは1件ずつ、preflightは環境・GMメモ・checkpointを一体化、phase 1 midpointはレビュー記録・checkpointのみで日付/cursorを維持、phase 2 terminal後はclose-wait sentinel、game-day closeは16 slot terminal後のみ次の二つのphase scheduleを生成する。
- schemaと全体validatorはshadow/active modeおよびphase 2 close-wait sentinelを検証する。
- 追加したActive用のunit testsとGitHub Actionsが成功することを確認する。Actionsが失敗・未完了の間はこの項目を完了扱いにしない。
- GM Operations automation promptをshadow read-only / active executorの二段構成に更新する。ただしstate modeはshadowのまま保つ。
- ChatGPT SlotsとMuseの保存済みpromptにcursor終端規則を明記する。特にphase 2 slot-08後はslot AIが日付進行しないことを確認する。
- shadow観測の完全game_date（phase1 preflight、midpoint、phase2 preflight、close observed、説明不能な不整合ゼロ）を満たすまでmodeをactiveへ変更しない。
