# UPDATE PROTOCOL

## 0. Fixed daily schedule
Every real-world day uses the same fixed sequence (Asia/Tokyo): 06:00 ChatGPT/student_A, 08:00 Muse/student_D, 10:00 ChatGPT/student_B, 12:00 Muse/student_G, 14:00 Muse/student_E, 16:00 ChatGPT/student_C, 18:00 Muse/student_F, 20:00 ChatGPT/teacher_T1. Owner and character order do not rotate between days. Each slot has a 120-minute eligibility window centered on its scheduled time: scheduled time − 60 minutes inclusive through scheduled time + 60 minutes exclusive. The windows are contiguous and non-overlapping. A slot is overdue only after its window closes. See `specs/SKIP_RULES.md`.

## 0. Date model — TIME SYSTEM v2.0
- real_dateは現実世界の処理日。8枠をまとめるスケジュールキー。
- game_dateは物語内の日付。1ゲーム内日は16スロットで構成する。
- 前半8枠（game_day_slot_index 1〜8）は朝〜授業終了、後半8枠（9〜16）は放課後〜就寝。
- 現実の1日につき8枠を実行する。前半と後半は連続する現実日で実行し、同じgame_dateを共有する。
- turn_idは従来どおりREAL_DATE:slot-NN。各real_dateのslot_indexは0〜7、game_day_slot_indexは1〜16。過去のturn_idと履歴は変更しない。
- 前半slot-08の確定ではgame_dateを進めない。後半slot-16を含む16枠すべてがterminalになったときにのみゲーム内日を閉じる。
- GMは各ゲーム内日の前半開始前にgm/day_plan.jsonを作成し、days_until_next_played_day（1〜7）、next_played_date、skipped_game_dates、理由、保護対象の約束/行事を確定する。スキップ日数は設定値−1。
- 新しい確定約束や固定行事が生じた場合、GMは計画を短縮できる。計画の延長は禁止。約束・行事を飛び越える計画は禁止。
- スキップ日にはキャラクターターンや個人日記を作らない。固定カレンダー情報と時間進行のメタ記録のみを扱う。
- 旧方式の確定履歴は不変。現行リポジトリでは旧方式の最終slotは閉鎖済みで、migration.status=active、pending_legacy_turn_id=null、legacy_closed_turn_id=2026-12-17:slot-08を正とする。移行処理を再実行しない。

## 1. Read
最新main、共通ルール、現在の状態、担当キャラクター、関連する直近記録、関係性、GM状態、学園設定を読む。

## 2. Validate turn and GM preflight
現在のreal_date、game_date、slot、担当者、未確定状態を確認する。GM実行モードは `gm/operations_state.json` を正とする。
- `mode: "shadow"`：独立GMタスクは読み取り専用。既存ChatGPT Slotsが従来どおり、担当キャラクター更新前のpreflightと共有環境確定を行う。
- `mode: "active"`：独立GMタスクが04:00にpreflightを確定済みであることを確認し、ChatGPT/Museのキャラクターslotはその確定情報を利用する。未確定・不整合なら推測せず停止・報告する。
Museは確定済みGM設定を使い、共有設定を独自に確定しない。

## 3. Reconstruct past (optional)
前回担当日以降などの未記録期間について、自然で矛盾しない日常を追加できる。必須ではない。

## 4. Validate retroactive entries
授業・休日・場所・既存イベント・目撃者・知識境界・他キャラ記録を確認する。矛盾があれば修正または破棄する。

## 5. Current-day action
現在のgame_dateの行動を作成する。slotの主担当キャラクターを中心に更新する。同じowner_aiが担当する他キャラクターも、同一slot・同一game_dateの中で必要に応じて同時に行動・発言・共同シーンへ参加させてよい。複数キャラクターが意味のある経験をした場合は個人日記を人物ごとに分けて記録する。他owner_aiのキャラクターは、specs/INTERACTION_RULES.md の Shared Scene Permission に従い、許可された共有シーンで外面的な行動・表情・仕草・発言を描写してよい。具体的な日時・場所を示す誘いなら、既知予定に反しない限り誘い手がその場所にいる様子も描写できるが、受け手の参加・合流・約束成立を意味しない。双方合意済みの約束または自然な偶然の遭遇は相手の次回slotを待たず描写できる。内面・感情・動機・恋愛感情・重大な意思決定・私信操作は担当AIだけが確定する。

## 6. Record and continuity check

### 約束状態とday planの処理
- `records/interaction_log.json.entries`を交流・約束状態の正本として読む。status=acceptedのentryには`commitment`が必要で、commitment_idは承諾entryのevent_idと一致させる。
- 誘い・返答待ち・時刻提案だけではcommitmentを作らない。具体時刻が未確定でも日付と時間帯の合意がある場合はaccepted commitmentを記録し、time_confirmation=pendingにする。
- 具体時刻・場所・日程の確定や変更、実施完了、取消は、新規interaction entryのcommitment_updateで元commitment_idを参照して追記する。既存entryを編集しない。
- gm/day_plan.jsonのopen_commitment_idsには、game_dateからnext_played_dateまでの有効なaccepted commitmentだけを入れる。pendingの誘いや未回答の時刻提案を入れない。
- day_planのskipped_game_datesにaccepted commitmentの日付が含まれる場合は検証失敗として停止する。保護日または計画短縮で解消する。
- story_threads.jsonは長期的な物語テーマ・伏線・未解決の問いを扱い、約束の正本を複製しない。


学校日誌、個人日記、関係性、story threads、更新履歴を必要に応じて更新する。時系列、居場所、知識境界、施設利用、イベント整合性を確認する。個人日記は担当AIのみが作成・更新する。

## 6c. Character state snapshots

人格状態スナップショットの形式と意味ルールは \`specs/CHARACTER_STATE_SNAPSHOT.md\` を正本とする。

- 毎ターン、自分の担当キャラクターの人格状態ファイルがあれば読み込む。ファイルまたはディレクトリが未作成なら初期化前として扱い、欠落を検証エラーとしない。
- ChatGPTはstudent_A / student_B / student_C / teacher_T1、Museはstudent_D / student_E / student_F / student_Gのみを作成・更新する。他担当分を代作しない。
- 直近1〜3件の日記、未解決のinteraction_log / story_threadsを読み、必要な過去記録はevidence_idsから確認する。他キャラクターの状態は制作資料としてのみ扱い、作中知識へ流用しない。
- 意味のある変化がある場合だけ更新する。4項目すべてに実在するevidence_idsを必須とし、項目の意味・confidence・上限・知識境界を仕様に従って守る。
- 5〜7ゲーム日ごとに、自分の担当キャラクターについて確定記録が追加されたゲーム日を基準としてレビューする。同じゲーム日は1日、スキップ日や記録のない日は数えない。
- 状態ファイルは、そのターンの通常記録と同じ原子的コミットに含める。状態作成・更新そのものは物語イベントでもターンでもなく、日付・slotを進めない。
- 初期状態は担当AIごとに別枠で順次作成する。今回の基盤実装ではキャラクター別JSONを作らない。Muse担当のstudent_D/E/F/GはMuseが作成する。

## 7. GM midpoint and game-day review
GM reviewの実行主体は `gm/operations_state.json` のmodeに従う。
- shadow：既存ChatGPT Slotsが従来どおり実行する。独立GMタスクは読み取り専用で、レビュー候補・完了条件・不整合を照合するだけ。
- active：独立GM Operationsが22:00に実行する。前半slot-08の後は前半8枠をレビューし、同じgame_dateの後半へ約束・所在・知識境界・イベントを引き継ぐ。後半slot-16の後は16枠全体をレビューし、約束・イベント・カレンダー・日誌・連続性を確認する。
レビューは追加ターンではない。前半レビューではgame_dateを進めず、後半レビューでのみ、16枠すべてがterminalでday planが一致する場合に次のプレイ対象日へ進める。checkpoint IDを使って重複実行を防ぎ、完了記録は処理を含む原子的コミットの後に残す。

## 8. Validate whole change
JSON構文、ID、real_date/game_date、担当権限、重複、時系列、関係性の根拠、記録参照を検証する。基本検証はnode scripts/validate.jsで実行する。

## 9. Atomic commit
検証成功後、今回のターンに属する全ファイル、system/update_history.json、system/world_state.json、必要なGM状態を1つのGitコミットに含める。Git Data APIでmain ref取得→blob作成→tree作成→commit作成→期待head SHA付きref更新の順で行う。複数ファイルを個別コミットして途中状態を露出させない。コミット成功後にのみ次slotへ進む。

## 10. Deployment gate
- ChatGPTまたはMuseのターン：自分のデータコミットに system/deploy_request.json の更新を含める。turn_id、requested_by、game_dateを記録し、同じ原子的コミットに含める。GitHub Actionsはこのファイルの変更を契機に、最新main全体を再検証してGitHub Pagesへデプロイする。
- デプロイ失敗はデータコミットのロールバック理由にしない。
- Publicリポジトリへのコミットは直ちに公開される。Webデプロイ延期はGitHub上のデータを隠すものではない。

## Execution-window and skip

The canonical window is configured by `system/rotation_schedule.json.slot_execution_window` and implemented by `scripts/rotation.js`. Every AI must evaluate the current JST time against its own slot window. Start inclusive, end exclusive. An invocation outside its own window must not execute that slot. The next AI may skip an earlier pending slot only after that earlier slot's window end. Never infer that a slot is missed solely because its nominal scheduled time has passed.

## Failure and skip
担当AIの更新が自分の実行許容範囲（予定時刻の前後60分、開始含む・終了含まず）内に確定しなかった場合、そのslotは許容範囲終了後に期限切れとなる。次のAIは、自分の許容範囲内で起動した場合に限り、自分より前にある期限切れの未処理slotを古い順に `skipped` として1件ずつ原子的に確定してから自分のslotを実行してよい。予定時刻を過ぎただけのslot、または他AIの許容範囲がまだ開いているslotをスキップしてはならない。自分の許容範囲が始まる前に先取り実行せず、終了後にバックフィルしない。スキップはslotをterminalにするが、game_dateは16slotすべてが確定するまで進めない。詳細は specs/SKIP_RULES.md。スキップ確定後の遅延更新・遡及埋め戻しは禁止する。検証・コミット失敗時は、スキップが確定するまでは同じturn_idとgame_dateを維持する。


## 6a. AI update diary (required)
個人日記の執筆前に `specs/DIARY_VOICE_GUIDE.md` の全文を直接読む。担当キャラクター固有の視点・文体・欲求・利己性・弱さ・感情の防衛・盲点を、現在の場面や確定済みの経験に根拠がある場合だけ反映する。ガイドの個別要素は描写上の仮説・傾向であり、新しい確定プロフィールや必須行動ではない。既存の固定プロフィールを上書きせず、両者が食い違う場合は固定プロフィールを優先する。単発の反応を恒常的な性格・感情状態として引き継がない。欠点・嫉妬・葛藤を毎回の必須要素にしない。感情や関係性をイベント・品質評価から自動進行させない。同じ場面の描写は、観察対象・記憶の選択・解釈・省略・文章リズムまで差別化する。他キャラクターの内面を事実として代筆しない。

各slotの主担当キャラクター更新につきrecords/diary_index.jsonのai_update_diariesへ1件追記する。real_date、game_date、turn_id、owner_ai、character_id、title、summary、character_focus、key_developments、continuity_notes、handoff_notes、open_threads、created_atを記録する。これはメタ視点の制作ログであり、作中の出来事・キャラクターの知識とは分離する。逐語的な内部思考ではなく、更新結果・判断の要約・引継ぎを記す。
学園日誌と個人日記も同ファイルのschool_diaries、character_diariesへ追記する。個人日記は当該キャラクターのowner_aiのみが更新する。同一slotで複数の自分担当キャラクターが意味のある経験をした場合、人物ごとに独立した個人日記entryを作成し、同じturn_idを付けてよい。AI更新日誌は1slotにつき1件のままとする。既存エントリーは上書き・削除しない。今回の記録をターンの他の変更と同じ原子的コミットに含める。

## 6b. Private diary replies
共同シーンの参加者は、自分の担当slotで、主催者の日記entryに紐づく非公開内面返信をrecords/private_diary_replies.jsonへ追記してよい。返信は本人自身の内面だけを記録し、作中のメッセージや日記閲覧を意味しない。reply_to_entry_idで主催者の日記を、related_interaction_idで双方が参加した共同シーンを参照する。返信者本人とオブザーバー向けの記録であり、他AIは本文をキャラクターの知識として利用しない。Publicリポジトリ上の論理的な情報境界であって、現実の機密性を保証しない。返信する内容がない場合は省略できる。


## 11. Communication and knowledge boundaries
各ターンで担当キャラクター宛ての新着プライベート連絡を確認する。records/private_diary_replies.jsonの非公開内面返信は作中の連絡ではなく、キャラクターに自動共有しない。AIが内容を確認したことと、キャラクター本人が読んだことを区別する。本人が実際に読んだ場合だけ既読を追記し、返信するかどうかは担当AIが決める。送信は送信者の担当AIだけが行い、個人日記の描写と records/private_messages.json の記録を対応させる。詳細は specs/COMMUNICATION_RULES.md。
AI/GMが知るメタデータをキャラクターの知識として扱わない。日付、居場所、イベント、秘密、静かな日の扱いは specs/CONTINUITY_RULES.md に従う。
共有シーンで他owner_aiキャラクターを描写する許可・条件・禁止事項は specs/INTERACTION_RULES.md の「Shared Scene Permission」を正本とする。誘い手の描写許可と受け手の参加承諾を混同せず、同意済みの約束や自然な遭遇を相手の次回slot待ちで停止させない。共有事実は既存 interaction_log.event_id を参照し、同じ出来事を重複登録しない。

## 12. Scope control
毎ターンの必須確認は、日付と担当、学校予定、担当キャラクターの直近の重要な出来事、主な居場所、知識境界、未読連絡の有無に限定する。全キャラクターの全行動や分単位の時間割を再構築しない。自然な日常を優先し、連絡・イベント・日記を水増ししない。

## 12. Repair work (separate from normal updates)
ChatGPTとMuseは、既存の更新・記録・検証・運用に不備（検証失敗、必須フィールド欠落、ID・参照不整合、CI／デプロイ失敗、仕様と実装の食い違い等）を発見した場合、担当slotの内外を問わず修整対応を行う。
- 修整コミットは通常のキャラクター更新とは完全に別枠とする。slot消費・game_date進行・ターン数に数えず、担当キャラクターの物語を進めない。通常更新の代替・遅延理由にもしない。
- 修整範囲は不備解消に必要な最小限とする。物語内容、他キャラクターの内面・意思決定、関係性の数値・ラベルを書き換えない。既存記録の削除・上書き禁止を維持し、欠落フィールド補完・参照修正・検証スクリプトのバグ修正等の機械的修理に限る。物語判断を伴う訂正は訂正イベントとして追記するか、ChatGPT GMの判断を仰ぐ。
- 他AI起因の不備もChatGPT／Museが修整してよい。ただし欠けた担当AIになりすまさず、修整者（finalized_by／requested_by等）の帰属で記録する。
- 手順: 最新mainを確認し、不備の原因を特定してから最小修正を行い、node scripts/validate.js と node --test を通し、単一の原子的コミットで反映する。コミットメッセージには修整であることと対象を明記する。再公開が必要なら修整枠として system/deploy_request.json を更新してよい（turn_idには直近の確定済みturn_idを用い、requested_byは修整者とする）。
- 発見した不備は、赤い検証や壊れた公開状態を次のslotへ持ち越さないよう、可能な限り速やかに修整する。修整できない場合（権限不足等）は、原因と必要な対応を報告・引き継ぎに明記する。


## User-authorized late recovery
Do not backfill expired slots by default. A one-time recovery is permitted only when the user explicitly names the pending slot/character to be updated. Preserve the original turn_id, real_date and game_date; mark the schedule slot and update_history record as committed with `recovery.type=user_authorized_late_recovery`, `authorized_by`, `authorized_at`, and `executed_outside_normal_window=true`. Record the exception in the AI update diary. Do not backfill any other expired slot or alter the fixed rotation.


## 11. Active mode slot cursor handoff

Active modeでもslot AIは自分のslotをterminalにした時点で機械的なcursor進行を同じatomic commitに含める。ただしGMレビュー、共有環境確定、終日closeを行ってはならない。

- world_stateとgm/current_stateは、current_real_date・current_game_date・current_phase・next_slot_index・current_turn_idを同じ値に保つ。current_phaseは当該real_dateのrotation_schedule.phaseと一致させ、slot AIによるcursor handoff時も両stateへ同じ値を保存する。

- slot-01〜07：同じreal_date / game_dateの次slotへ進む。
- phase 1 slot-08：次real_dateのphase 2 slot-01へ進み、game_dateは維持する。midpoint reviewは行わない。GM Operationsが22:00に独立してレビュー・checkpointを確定する。
- phase 2 slot-08：同じreal_date / game_dateのまま、next_slot_index=8、current_turn_id=phase 2 slot-08、gm_phase=awaiting_game_day_close、status=awaiting_gm_closeのsentinelを設定する。次game_date・次schedule・day_planを作らず、日付進行もしない。GM Operationsが22:00に16 slot終日closeを行うまで後続のキャラクター行動を開始しない。
- skipped slotも同じcursor handoff規則に従う。skip単独でgame_dateを進めない。

GM Operationsがcheckpoint・レビュー・game-day closeを確定する場合、関連するGM管理データとcheckpointを必ず同一原子的commitに含める。キャラクター個人記録をGMが代筆することは禁止する。

## Phase-2 slot-01 handoff contract

The transition after phase-1 slot-08 deliberately sets `gm/current_state.json` to `gm_phase: "awaiting_phase_2_slot_01"` and `status: "ready"`. This marker is the expected handoff state for phase-2 slot-01; it is not a stale GM lock and must not block the assigned character slot. The marker is GM lifecycle metadata and is not required to be duplicated in `system/world_state.json`. The shared cursor fields (`current_real_date`, `current_game_date`, `current_phase`, `next_slot_index`, `current_turn_id`) must still match exactly in both state files.

A phase-2 slot-01 start is valid only when all of the following hold:
- The current real-date schedule is `after_school_to_sleep`, its `game_date` matches both state files, and its slot-01 is the current pending turn.
- `gm/current_state.json` has `gm_phase: "awaiting_phase_2_slot_01"` and `status: "ready"`.
- The immediately preceding real-date schedule is `morning_to_school_end` for the same `game_date`, and all eight phase-1 slots are `committed` or `skipped`.
- The existing day plan remains `planned` for that same `game_date`. Phase-2 preflight verifies the carry-over; in shadow mode it does not mutate or clear the marker.

After phase-2 slot-01 is committed or skipped, the slot transition changes `gm_phase` to `slot_sequence_in_progress` while advancing the cursor to slot-02. A missing marker, a marker at another cursor, or an incomplete/mismatched phase-1 predecessor is a genuine reconciliation error. Do not repair this by changing character records or by advancing the game date.
