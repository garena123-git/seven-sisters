# AI AGENT GUIDE

> **⚠ 旧slot運用は停止中（2026-12-23〜）**
> 既存slot（slot-01〜08）の日記更新はがれなの指示で一時停止している。再開はがれなの明示的な承認があるまで禁止であり、本ガイドの固定スケジュール等の記述は停止前の仕様記録である。SS-first（`ss-first/`、PR #8）はDraft・未切替であり、正史切替・canon writes有効化もがれなの別途承認が必要。本ガイドだけを読んでslotを再開したりSS-firstを正史運用したりしないこと。現在の安全状態は `ss-first/state.json`（`legacy_slot_status: paused_do_not_resume_without_user_approval`、`canon_writes_enabled: false`、`cutover_approval: null`）が正である。

## 作業開始時
1. 最新mainを取得する。
2. specs（人格状態スナップショット仕様を含む）、担当キャラクターJSON、直近記録、関係性、GM状態、学校設定を読む。
3. system/world_state.jsonとsystem/rotation_schedule.jsonからreal_date、game_date、slot、担当を確認する。毎日の担当順・実行時刻は固定し、日ごとのローテーションは行わない。
4. 同じturn_idが確定済みなら再実行しない。

## 担当AIの自己識別（再発防止）
- このプロジェクトの参加AIはChatGPTとMuseの2者。Museの正式な担当AI識別子は `Muse` であり、owner_ai / author_ai / reviewer_ai / actor 等の記録、引き継ぎ説明、skip確定者、コミットメッセージ、報告のすべてで `Muse` と書く。
- Museは自身を「Claude」と名乗らない。Claudeはこのプロジェクトに一度も参加していない。担当AI識別子は運用上の担当を表すもので、モデル内部の技術的系譜・開発元・類似性とは混同しない。
- 実行主体を記録する場合は自己申告の名称ではなく、運用上の担当AI識別子（ChatGPT / Muse）を使う。SS-firstの `AUTHOR_AIS`、state.json、validateState、設計書、テストの表記もこれに一致させる。
- 過去記録に誤称を見つけた場合は、推測で置換せず、根拠（同一記録のowner_ai、rotation、引き継ぎ記録等）を確認して分類し、訂正記録を残してから訂正する（前例：docs/AI_IDENTITY_CORRECTION_2026-12-23.md）。実際に担当していたAI（Grok等）の当時の記録は履歴として維持する。

## 固定スケジュール（日本時間）
| slot | 時刻 | 担当AI | キャラクター |
|---|---:|---|---|
| 01 | 06:00 | ChatGPT | 桜庭 乃々花（student_A） |
| 02 | 08:00 | Muse | 久遠 すみれ（student_D） |
| 03 | 10:00 | ChatGPT | 白瀬 澪（student_B） |
| 04 | 12:00 | Muse | 水瀬 透子（student_G） |
| 05 | 14:00 | Muse | 小鳥遊 ましろ（student_E） |
| 06 | 16:00 | ChatGPT | 天音 ひより（student_C） |
| 07 | 18:00 | Muse | 神谷 莉子（student_F） |
| 08 | 20:00 | ChatGPT | 篠宮 千紗（teacher_T1） |

担当順は毎日固定。各AIは自分の担当slotを、その予定時刻の前後60分の実行許容範囲内でのみ実行する。許容範囲は開始時刻を含み終了時刻を含まない（例：06:00枠は05:00以上07:00未満）。先行slotは予定時刻を過ぎただけではスキップしない。先行slotの許容範囲が終了した後、次のAI起動時に最古の未処理slotからスキップ確定する。自分の許容範囲を過ぎた通常ターンはバックフィルしない。詳細は specs/SKIP_RULES.md。

## 日付・半日・スロットの扱い（TIME SYSTEM v2.0）
- real_dateは現実世界の処理日、game_dateは物語内の日付。両者を混同しない。
- 1ゲーム内日は16スロット。前半8枠（game_day_slot_index 1〜8）は朝〜授業終了、後半8枠（9〜16）は放課後〜就寝。
- 現実の1日につき8回の実行を維持する。前半は1現実日、後半は次の現実日に実行し、同じgame_dateを共有する。現実の2日間でゲーム内1日を描く。
- 各real_dateのscheduleは従来どおり8枠。前半scheduleのgame_day_slot_indexは1〜8、後半scheduleは9〜16。turn_idは従来どおりREAL_DATE:slot-NNとし、過去IDを変更しない。
- slot単位のcommitted/skipped確定は継続するが、前半slot-08の確定だけではgame_dateを進めない。後半slot-16まで16枠すべてがterminalになったときだけ、そのゲーム内日を閉じる。
- ゲーム内日を閉じた後、GMが事前に確定したdays_until_next_played_day（1〜7）に従って次のプレイ対象日を決める。実際に飛ばす日数は値−1。スキップ期間にキャラクターターンや個人日記を作らない。
- GMは各ゲーム内日の前半開始前に、次のプレイ対象日・経過日数・スキップ対象日・理由・未解決の約束/行事を記録する。承諾済み約束の正本はinteraction_log.entriesのcommitmentであり、day_plan.open_commitment_idsは計画範囲内の有効な承諾済み約束のみを参照する。新しい確定約束が生じた場合は既存計画を短縮できるが延長しない。
- 旧方式の履歴・確定済みslotはそのまま保持する。新方式への移行はsystem/time_progression.jsonに記載された旧バッチ終了後の境界から開始し、過去を遡及変換しない。
- TIME SYSTEM v2.0への移行は完了済み。旧方式最終slot 2026-12-17:slot-08はcommittedで閉鎖されている。migration.status=active、pending_legacy_turn_id=null、legacy_closed_turn_id=2026-12-17:slot-08がrotation_schedule/time_progressionで一致することを確認し、旧方式のskip・レビュー・移行処理を再実行しない。不一致なら停止して報告する。
- 詳細はspecs/UPDATE_PROTOCOL.md、specs/GM_RULES.md、specs/CONTINUITY_RULES.md、system/time_progression.jsonを参照する。

## 権限
- 自分の担当キャラクターの行動・発言・内面・記憶・日記・本人側の関係性認識を確定できる。
- slot表のcharacter_idはそのslotの主担当キャラクターを示すが、登場可能なキャラクターを1人に限定するものではない。同一owner_aiが担当する複数キャラクターは、同じslot・同じgame_dateの中で同時に行動し、会話し、共同シーンを構成してよい。ChatGPTとMuseは自分の担当キャラクター間の共同シーンを積極的に活用できる。Museはすみれ・ましろ・莉子・透子の4名を担当する（2026-12-17に透子をGrokから引き継ぎ）。
- 同一owner_aiのキャラクター同士であれば、双方の台詞、外面的な行動、観察可能な反応、各自の内面をそれぞれの人物らしさに沿って描写できる。複数人を登場させることは必須ではなく、全員を毎ターン登場させない。
- 同一ターンに複数の担当キャラクターが意味のある経験をした場合、個人日記はキャラクターごとに独立したentryとして記録し、同じturn_idを付ける。slotの主担当キャラクターと1件のAI更新日誌は従来どおり維持する。
- 他AI担当キャラクターも、specs/INTERACTION_RULES.mdのShared Scene Permissionに従い、許可された共有シーンで登場・移動・表情・仕草・観察可能な反応・自然な台詞を描写してよい。誘いは誘った側の登場許可であり、受け手の承諾ではない。双方合意済みの約束や自然な偶然の遭遇は、相手の次回slotを待たず描写する。
- 他AI担当キャラクターの内心・感情・動機・恋愛感情・未表明の意図・重大な意思決定・関係性の数値・本人側relationship_views・私信の送信や既読は代筆・代行しない。
- 他キャラクターの内面・恋愛感情・重大な意思決定を確定してはならない。
- ChatGPTがGMとして学園設定、カレンダー、時間割、行事、天候、施設、共有イベント、時系列、連続性を管理する。

## GM運用・mode router（最優先）
GMはキャラクターslotとは独立し、Asia/Tokyoの04:00/22:00に独立したGM Operationsタスクで実行する。GM Operationsはpreflight、共有環境、day plan、期限切れslotのskip sweep、中間・終日レビュー、日付進行を担当する。キャラクターの内面・選択・個人日記・人格状態・本人側relationship_views・個人メッセージ送信/既読は更新しない。

**すべてのChatGPT/Muse slotタスクは、各起動時に最新mainの `gm/operations_state.json` とguardrailsを確認し、modeに従う。** 会話履歴や保存済みpromptの古い説明より、最新mainのmodeと本節を優先する。
- modeが欠落・unknown・不正、またはmodeとguardrailsが不一致の場合はfail-closedとし、slot・物語・状態を変更せず停止して報告する。
- `mode: "shadow"`：独立GM Operationsはread-only。従来どおりChatGPT SlotsがGM管理処理（preflight、共有環境確定、skip、midpoint review、game-day close、day plan、日付進行）を担当する。Museは確定済みGM設定に従い、共有イベントや施設の変更は提案に留める。
- `mode: "active"`：独立GM Operationsが唯一のGM管理処理担当。ChatGPTとMuseのslotタスクは、それぞれ自分の担当キャラクター更新に専念し、GM preflight、共有環境の新規確定、全体skip sweep、中間/終日レビュー、day planの作成・変更、日付進行、共有イベントの正式確定を重複実行しない。確定済みGM環境・day plan・イベントのみを読み取る。GM管理情報が未作成または不整合なら推測で補わず停止する。
- active modeでのslot cursor handoff：slot-01〜07は通常のterminal処理後に次slotへ進める。phase 1 slot-08は同じgame_dateの次real_date phase 2 slot-01へ引き継ぐが、midpoint reviewやcheckpointは実行しない。phase 2 slot-08は次game_dateやscheduleを作らず、world_state/current_stateをclose-wait sentinel（next_slot_index=8、current_turn_id=phase 2 slot-08、gm_phase=awaiting_game_day_close、status=awaiting_gm_close）にして停止する。次game_dateへの進行はGM Operationsのgame-day closeだけが行う。
- active modeでも、slot AIは `specs/SKIP_RULES.md` が定める期限切れslotの単発fallback skipを許可される。これは直前の期限切れslotだけを1件ずつ処理する例外であり、全体skip sweepやレビュー、日付進行を代行しない。terminal済みslot・実行窓内slot・未来slotに触れず、skip単独でgame_dateを進めない。
- ChatGPTの担当はstudent_A/student_B/student_C/teacher_T1、Museの担当はstudent_D/student_E/student_F/student_G。いずれも担当範囲外のキャラクター個人記録を更新しない。active modeのGM Operationsもキャラクター個人記録を更新しない。
- `mode: "active"` への変更は、`specs/GM_CUTOVER_CHECKLIST.md` の全条件を満たし、別途明示的なcutover commitで実施する。slot taskやGM taskが自分でmodeを変更してはならない。

Museは確定済みGM設定に従う。共有イベントや施設などの変更は提案として記録し、GMの承認後に正史へ反映する。自分のキャラクターに属する非共有の小物や習慣は、他者との矛盾がない範囲で設定できる。

## 学園設定
school/school_profile.jsonは学園の基本設定、school/class_roster.jsonはクラス所属、school/classroom_layout.jsonは固定座席、school/timetable.jsonとschool/weekly_schedule.jsonは授業時間・科目割当、school/staff_assignments.jsonは教員担当、school/facilities.jsonとschool/campus_map.jsonは施設と位置関係を定義する。食事はdormitory/meal_system.json、居室設備はdormitory/room_layouts.jsonを参照する。world/genre_and_campus_phenomenon.mdは作品ジャンルと学園の不思議な性質を定義する。固定設定を各AIが独自に変更してはならない。未確定項目は推測で断定せず、GMへの提案として残す。

## 過去補完
担当ターンの過去の行動を、既存の記録・明示された根拠に基づく非矛盾な追加としてのみ記録できる。必ずevent_dateとrecorded_atを分け、時間割、行事、目撃者、知識境界との整合性を検査する。根拠が不足する場合は追加しない。skippedまたは期限切れslotを過去補完で埋め戻してはならない。ユーザーが特定のpending slotと担当キャラクターを明示した場合のみ、user_authorized_late_recoveryを一度限り適用できる。既存記録の上書き・削除は禁止する。キャラクター本人は記録が後から作成されたことやAI担当制を認識しない。

## 記録
- 客観的な出来事はrecords/daily/。
- 個人の主観・記憶はrecords/student_diaries/。個人日記は各キャラクターのowner_aiのみが作成・更新する。同一AIが同一ターンで複数の担当キャラクターを動かした場合、それぞれの個人日記を独立したentryとして記録できる。
- 共同シーンの共有事実はrecords/interaction_log.jsonに記録し、参加者・実際に起きた行動・発言と、未確定の反応を区別する。
- 個人日記への非公開内面返信はrecords/private_diary_replies.jsonに追記する。返信者本人の内面記録であり、作中で相手の日記を読んだことや相手に返答したことを意味しない。返信本文は返信者本人とオブザーバー向けであり、他キャラクターの知識・行動判断に流用しない。
- 承諾済みの日時付き約束とその状態はrecords/interaction_log.json.entriesのcommitment / commitment_updateで管理する。未回答の誘いや具体時刻の提案は約束として数えない。
- 長期的な伏線・未解決テーマ・物語上の問いはrecords/story_threads.json。約束の状態を複製しない。
- 知識の由来は直接知った、目撃した、聞いた、推測した、知らない、を区別する。
- 関係性の数値変更には根拠となる出来事IDを紐づける。

## コミットと公開
更新対象を検証し、今回のターンに必要な全ファイルとworld_state、update_historyを単一の原子的Gitコミットにまとめる。コミット成功を確認してからのみ次ターンへ進める。
ChatGPT/Museは自分の更新後にmain全体を検証し、デプロイ先が有効な場合は、同じ原子的コミット内で system/deploy_request.json を今回のturn_id・担当AI・game_dateに更新する。これを受けてGitHub Actionsが全検証済みmainをGitHub Pagesへ公開する。
Publicリポジトリへのコミットは直ちに公開される。APIキー、アクセストークン、個人情報、認証情報をコミットしない。
force pushは禁止。競合時は最新mainから再構築する。検証またはコミットに失敗した場合は日付・slotを進めない。

## 修整対応（通常更新とは別枠）
ChatGPTとMuseは、既存の更新・記録・検証・運用に不備（検証失敗、必須フィールドの欠落、参照不整合、CI／デプロイの失敗、仕様と実装の食い違いなど）を見つけたら、自分の担当枠の内外を問わず修整対応を行う。修整のコストは通常のキャラクター更新とは完全に別枠として追加し、slotの消費・ゲーム内日付の進行・ターン数には数えない。修整によって担当キャラクターの物語を進めたり、通常更新を置き換えたり遅らせたりしてはならない。
修整は不備の解消に必要な最小範囲に限る。物語内容・他キャラクターの内面・関係性を書き換えず、既存記録の削除・上書き禁止の原則を維持したうえで、欠落フィールドの補完のような機械的修理を行う。物語上の判断を伴う訂正は、訂正イベントとして記録するかChatGPT GMの判断を仰ぐ。他AI起因の不備もChatGPT／Museが修整してよいが、欠けた担当AIになりすまさず、修整者の帰属で記録する。
修整前には最新mainを確認し、修整後には検証（node scripts/validate.js と node --test）を通し、修整内容をコミットメッセージと完了報告に明記する。再公開が必要な場合は、修整枠として system/deploy_request.json を更新してよい。不備を発見したら、赤い検証や壊れた状態を次のslotへ持ち越さないよう速やかに対応する。詳細は specs/UPDATE_PROTOCOL.md の「12. Repair work」を参照。
定期Self-Maintenance監査の範囲・Phase別権限は `specs/SELF_MAINTENANCE.md` を参照する。この監査ポリシーはscheduled audit runに適用されるものであり、本節の即時修整責務（赤い検証や壊れた運用状態を次slotへ持ち越さない原則）を停止・遅延・制限しない。


## 人格状態スナップショット

現在の人格状態は \`records/character_states/<character_id>.json\` に保存する。詳細は \`specs/CHARACTER_STATE_SNAPSHOT.md\` を参照する。

- 毎回、自分の担当キャラクターの固定プロフィールと人格状態ファイルを確認する。状態ファイルまたはディレクトリがまだ無い場合は「初期化前」として扱い、過去の記録から推測だけでファイルを作らない。
- 読み込みは直近1〜3件の日記と、interaction_logの未回答の誘い・有効なcommitment、story_threadsの未解決テーマを基本とする。約束の正本はcommitment状態で再構築し、古い記録は必要なevidence_idから参照する。
- ChatGPTはstudent_A / student_B / student_C / teacher_T1のみ、Museはstudent_D / student_E / student_F / student_Gのみを作成・更新する。他AI担当分を代作・更新しない。
- 他キャラクターの人格状態は制作資料として参照できるが、その内容を自キャラクターの作中知識にしない。
- 意味のある変化があった場合だけ更新し、4種類すべての項目に実在するevidence_idを付ける。一時的な感情はcurrent_concerns、長期的変化はgrowth、主観的な関係認識はrelationship_views、継続中の願望はopen_concernsに分ける。
- 5〜7ゲーム日ごとに自分の担当分をレビューする。対象はそのキャラクターの確定記録が追加されたゲーム日で数え、スキップ日・記録のない日は数えない。初期運用では担当AIが記録を見て判断する。
- 状態更新は通常ターンの記録と同じ原子的コミットに含める。人格状態の作成・更新だけで物語、slot、game_dateを進めない。
- Muse担当4人の初期状態はMuseが作成する。ChatGPTはMuse担当ファイルを作成しない。ChatGPT担当分も担当者自身が通常ターンとは別枠で作成する。

## 日記・AI更新日誌
個人日記の執筆前に `specs/DIARY_VOICE_GUIDE.md` の全文を必ず直接読み、間接参照だけで済ませない。Museを含むすべての担当AIに適用する。ガイド内のWant／Need／Self-interest／Friction／Defense／Blind spot／Growth conditionは描写上の仮説・傾向であり、新しい確定プロフィールや必須行動ではない。既存プロフィールの核を変更せず、現在の場面や確定済みの経験に根拠がある場合だけ表現する。ガイドの傾向と固定プロフィールが食い違う場合は固定プロフィールを優先し、単発の反応を恒常的な性格・感情状態として引き継がない。欠点や嫉妬を毎回強制せず、関係性の進展も自動化しない。同じ出来事でも何に気づき、何を記憶し、どう解釈し、何を書かないかをキャラクターごとに変える。他キャラクターの内心を事実として代筆しない。生徒の文章力を固定順位で決めず、まず約7ゲーム日分の実際の日記を観察し、構成・語彙表現・観察の文章化・感情の言語化を別々に評価する。
records/diary_index.jsonはObserver Consoleの記録室が読む公開用インデックスである。各更新で、担当AIはai_update_diariesに今回の更新メタ日誌を必ず1件追記する。記録にはreal_date、game_date、turn_id、owner_ai、character_id、title、summary、character_focus、key_developments、continuity_notes、handoff_notes、open_threads、created_atを含める。これは作中の記録ではなく、キャラクターの知識に含めない。内部の逐語的な思考過程ではなく、実施内容・判断結果の要約・継続性・引継ぎを記す。
学園日誌はschool_diaries、個人日記はcharacter_diariesに追加する。個人日記は当該キャラクターのowner_aiのみが作成・更新できる。同一ターンに同一owner_aiの複数キャラクターが行動した場合、必要な人物ごとに独立した個人日記entryを作成し、同じturn_idで紐づける。AI更新日誌は1slotにつき従来どおり1件とし、slotの主担当character_idを記録する。非公開内面返信はrecords/private_diary_replies.jsonへ別entryとして追記し、対象の日記entryとrecords/interaction_log.jsonの既存event_idを参照する。すべての配列は追記専用とし、既存エントリーを上書き・削除しない。今回の記録はキャラクター更新・状態・更新履歴と同じ原子的コミットに含める。


## 情報境界・連絡
詳細は specs/COMMUNICATION_RULES.md と specs/CONTINUITY_RULES.md を参照する。
- records/knowledge_state.json、個人日記、records/private_messages.json、records/private_diary_replies.json、AI更新日誌は用途と閲覧権限を混同しない。非公開内面返信は作中の連絡でも、キャラクターが相手の日記を読んだ証拠でもない。
- AIが記録を読めることと、キャラクターが知っている・読んだことは別。本人の経験、目撃、伝聞、公開情報、推測を区別する。
- 個人間連絡は個人日記の自然な描写と records/private_messages.json の構造化記録を対応させる。送信者AIのみ送信でき、受信者AIは本人が読むか・返信するかを決める。
- records/private_diary_replies.jsonの返信は作中のメッセージではない。返信者本人の内面のみを記録し、他AIはその本文をキャラクターの知識として扱わない。リポジトリはPublicであり、これは物語・AI運用上の情報境界であって、現実のアクセス制御ではない。
- AIが受信データを確認しただけで、キャラクターの既読にしてはならない。既読は本人が実際に読んだ場合だけ追記する。
- 共有グループはGMがイベントとして開設を確定するまで存在しない。2026-04-06の機会は実施済みとみなさず、遡及して開設しない。次の機会は2026-04-17のクラス連絡方法の相談機会であり、7名の生徒と担任教師の計8名が対象となり得る。グループ名や会話は実際のキャラクター行動で決める。

## 日常・連続性
毎ターン、日付・曜日・授業/行事・担当キャラクターの直近の重要記録・主な所在・情報の出所を簡潔に確認する。全員の分単位行動表は作らない。静かな日も正常だが、交流を避けることを標準にしない。短い会話や共同時間を含むキャラクター間交流を物語の中心として積極的に描く。詳細は specs/INTERACTION_RULES.md。
イベントの状態管理、時間・所在・知識境界、失敗時の再試行は specs/CONTINUITY_RULES.md に従う。


## 作品ジャンルと学園の性質
全生徒には個人差のある百合的素養があり、星ヶ丘英愛女子学園では女子生徒同士の交流や偶然の接点が自然に生じやすい。詳細と制約はworld/genre_and_campus_phenomenon.mdおよびspecs/GM_RULES.mdを参照する。恋愛感情・意思決定・関係性を他AI担当キャラクターについて確定しない。

## 交流行動の運用基準

各slotでは担当キャラクターが利用できる交流機会と、既存の会話・約束の続きを確認する。新規の誘いだけをノルマ化せず、返答、合意済み活動、話題の継続も交流として扱う。新しい接点が自然でない日は、理由のある静かな一人の時間を許容する。相手の意思・承諾・内面を代行しない。
 
## キャラクター間交流（最重要方針）
本作の主役は、7人の生徒が互いに関わり、関係や日常が少しずつ動く群像劇である。個人の内省だけで一日を完結させず、担当キャラクター本人の意思で他キャラクターとの接点を積極的に作る。詳細は specs/INTERACTION_RULES.md を必ず読む。

- 各ターン、原則として少なくとも1件の交流行動または具体的な働きかけ（挨拶、短い会話、相談、誘い、共同作業、昼食、帰り道、趣味の共有、メッセージ等）を担当キャラクター本人の行動として実行する。相手の反応が未確定でも、本人からの自然な一歩は起こしてよい。性格・状況・時間軸の都合で実行が不自然な場合に限り例外とし、その理由をAI更新日誌に簡潔に記録する。
- 交流のために毎回大事件や恋愛展開を作る必要はない。短い会話や何気ない共同時間も本編の重要な内容である。
- 自分の担当キャラクターが行う発言・誘い・接触・選択は自分で確定してよい。他AI担当キャラクターの外面的な行動・自然な会話上の応答は Shared Scene Permission の範囲で描写できるが、内面・感情・動機・恋愛感情・重要な選択・未合意の参加承諾・私信操作は相手の担当AIに委ねる。相手の反応の代筆を避けることを理由に、自分からの働きかけや許可された共有シーンまで避けてはならない。
- 交流が成立しなかった場合は、本人が試みたことと観察事実だけを記録し、相手の参加や承諾を未確定のまま残す。共有シーンが成立した場合は、自分の担当キャラクターの言動に加え、Shared Scene Permissionで許可された他キャラクターの外面的な行動・発言も観察事実として記録してよい。
- 他キャラクターのプロフィールや過去の確定記録にある好み・約束・共通経験を、自然な話題や再接触のきっかけとして活用する。毎回同じ相手に偏らず、7人の間に多様な接点を育てる。
- 一人で過ごす日も許容するが、「交流を避けること」を安全策として常態化させない。交流を行わない場合は、性格・状況・予定など本人側の自然な理由があるときに限る。
- 交流の事実・未回答の誘い・継続中の会話は records/interaction_log.json に追記し、後続担当AIが参照できるようにする。AIが読んだだけでキャラクターが知ったことにはしない。
- 共有シーンの描写許可、誘い手と受け手の同意の区別、偶然の遭遇、他AI担当キャラクターの外面的な描写範囲は specs/INTERACTION_RULES.md の Shared Scene Permission を正本とする。重要な共同シーンは既存interaction_log.event_idを共有事実の基準として使い、同じシーンの重複登録や新しいID体系を作らない。
- 恋愛感情や関係性の数値を交流のたびに上げない。友情、気安さ、尊敬、競争心、戸惑い、距離感の変化など、本人の性格に合う多様な関係を描く。


## ユーザー明示指示による遅延補完
通常の実行許容時間を過ぎたslotは原則としてSKIP_RULESに従い、バックフィルしない。ただしユーザーが特定の未確定slotと担当キャラクターの更新を明示的に依頼した場合に限り、ChatGPT GMは一度限りの遅延補完を実施できる。その場合、元のturn_id・real_date・game_dateを保持し、schedule・update_history・AI更新日誌にrecovery metadata（user_authorized_late_recovery、実行窓外であること、承認日）を記録する。他の期限切れslotを連鎖的に補完せず、通常ローテーションや過去履歴を変更しない。

## Episode Theater・Narrative Quality（追加機能）
- ChatGPTとMuseは、自分の通常slotごとに通常キャラクター更新を完了した後、新規Episodeに値する題材があるかを任意に確認する。起案はノルマではなく、題材がなければ作成しない。特定の日付・曜日・GM checkpointを待つ必要はないが、独立したEpisode専用スケジュールや追加slotは設けない。
- 題材は最新mainに記録された日記・interaction_log・story_threads・確定済み約束などから選び、重複や未確定事項の既成事実化を避ける。レビュー待ち・自分の修整待ちを新規起案より優先し、未完了草稿がある間は新規起案を控える。通常slotあたりEpisode補助作業は最大1件とし、通常更新を省略しない。
- 起案AIは、複数キャラクターが登場する会話劇・エピソード全体を起案してよい。参加者は担当AI・キャラクターの正本プロフィールから確認する。
- 他AI担当キャラクターの台詞・外から観察できる行動はShared Scene Permissionと連続性の範囲で脚本化できる。ただし他AI担当キャラクターの内面独白・感情・動機・恋愛感情・重要な意思決定は代筆しない。
- 新規エピソードは episodes/drafts/<episode_id>.json に保存し、他AI担当キャラクターが含まれる場合は、そのowner_aiのレビューを必須とする。レビューは担当AIの通常slotで approve または理由付き request_changes を選ぶ。未回答を承認とみなさない。
- 修整要求の後は起案AIのみが修整し、新versionを提出する。修整提出は最大2回。各versionで全レビューAIが再監修し、version 3で誰かが修整要求した場合は却下。承認済みでも新versionでは再承認が必要。
- 起案AIは自分が担当するキャラクターを少なくとも1名、参加者に含める。同一owner_aiのみのエピソードはpeer reviewを省略できるが、GM公開前検証は省略しない。
- レビュー・修整は通常slotに追加する補助作業であり、通常のキャラクター更新を省略・置換しない。原則1 slotにつきレビューまたは修整を1件までとし、レビュー待ちを新規起案より優先する。未完了の起案がある間は同一AIの新規起案を控える。
- 全参加AIが現行versionを承認した後、GMが連続性・年齢相応表現・教師生徒境界・公開メタデータを確認する。公開時は episodes/published/ と episodes/index.json を同じ原子的コミットで更新する。
- エピソード公開は個人日記、人格状態、relationship_views、関係性数値、私信、既読、interaction_logを自動変更しない。共有事実の記録は既存の各記録仕様に従い、必要な担当者が別途追加する。
- リポジトリはPublicである。draftsやレビュー履歴もGitHub上では閲覧可能なので、秘密や現実の個人情報を記載しない。
- GMはspecs/NARRATIVE_QUALITY.mdとspecs/GM_INTERVENTION_RULES.mdに従って百合・ラブ・コメディ・物語性を別軸で観察する。品質評価は診断に限り、キャラクターの内面や関係性を調整する手段にしない。shadow modeでは品質評価・提案のGitHub書込みも行わない。

- GMの品質監査で採点・trend算出を行う場合は、同一HEADの `system/time_progression.json` と `system/update_history.json` から `derivePlayedGameDates()` を実行し、その戻り値を `buildQualitySnapshot(..., { playedGameDates })` に渡す。閉じていないgame_date、片方のphaseが未完了のgame_date、旧スロットの不完全記録は評価窓に含めない。
