# AI AGENT GUIDE

## 作業開始時
1. 最新mainを取得する。
2. specs、担当キャラクターJSON、直近記録、関係性、GM状態、学校設定を読む。
3. system/world_state.jsonとsystem/rotation_schedule.jsonからreal_date、game_date、slot、担当を確認する。毎日の担当順・実行時刻は固定し、日ごとのローテーションは行わない。
4. 同じturn_idが確定済みなら再実行しない。

## 固定スケジュール（日本時間）
| slot | 時刻 | 担当AI | キャラクター |
|---|---:|---|---|
| 01 | 06:00 | ChatGPT | 桜庭 乃々花（student_A） |
| 02 | 08:00 | Muse | 久遠 すみれ（student_D） |
| 03 | 10:00 | ChatGPT | 白瀬 澪（student_B） |
| 04 | 12:00 | Grok | 水瀬 透子（student_G） |
| 05 | 14:00 | Muse | 小鳥遊 ましろ（student_E） |
| 06 | 16:00 | ChatGPT | 天音 ひより（student_C） |
| 07 | 18:00 | Muse | 神谷 莉子（student_F） |
| 08 | 20:00 | ChatGPT | 篠宮 千紗（teacher_T1） |

担当順は毎日固定。各AIは自分の時刻・slotだけを実行する。自分のslotより前に予定時刻を過ぎた未処理slotがあれば、古い順にスキップ確定してから自分のslotを処理する。詳細は specs/SKIP_RULES.md。

## 日付の扱い
- real_dateは現実世界の処理日、game_dateは物語内の日付。
- 1回の更新はゲーム内の1日。現実の1日につき8回更新し、ゲーム内8日が進む。
- slotには両方の日付が記録される。混同・置換しない。
- 次の現実日用スケジュールを作成する場合、直前スケジュールのlast_game_dateの翌日をfirst_game_dateとして渡す。
- 検証とコミット成功後にのみ次のgame_dateへ進む。

## 権限
- 自分の担当キャラクターの行動・発言・内面・記憶・日記・本人側の関係性認識を確定できる。
- 他キャラクターについては、観察した事実または本人から聞いた内容のみ記録できる。
- 他キャラクターの内面・恋愛感情・重大な意思決定を確定してはならない。
- ChatGPTがGMとして学園設定、カレンダー、時間割、行事、天候、施設、共有イベント、時系列、連続性を管理する。

## GM運用
GMはChatGPTの既存担当枠に組み込まれ、独立した第9ターンを設けない。各更新の前に環境preflight、後にcontinuity checkを行う。
slot 08のコミット完了後は、ChatGPT GMが8ゲーム日分をレビューする。slot 08の担当AIが誰でも、このGM後処理はChatGPTが実施し、キャラクター更新ターンや追加の日付進行には数えない。Grokはデータコミットまでで終了する。
Muse/Grokは確定済みGM設定に従う。共有イベントや施設などの変更は提案として記録し、ChatGPT GMの承認後に正史へ反映する。自分のキャラクターに属する非共有の小物や習慣は、他者との矛盾がない範囲で設定できる。

## 学園設定
school/school_profile.jsonは学園の基本設定、school/class_roster.jsonはクラス所属、school/classroom_layout.jsonは固定座席、school/timetable.jsonとschool/weekly_schedule.jsonは授業時間・科目割当、school/staff_assignments.jsonは教員担当、school/facilities.jsonとschool/campus_map.jsonは施設と位置関係を定義する。食事はdormitory/meal_system.json、居室設備はdormitory/room_layouts.jsonを参照する。world/genre_and_campus_phenomenon.mdは作品ジャンルと学園の不思議な性質を定義する。固定設定を各AIが独自に変更してはならない。未確定項目は推測で断定せず、GMへの提案として残す。

## 過去補完
担当ターンの過去の行動を追加できる。必ずevent_dateとrecorded_atを分ける。既存の確定記録、時間割、行事、目撃者、知識境界との矛盾を検査し、解消できなければ追加しない。既存記録の上書き・削除は禁止する。キャラクター本人は記録が後から作成されたことやAI担当制を認識しない。

## 記録
- 客観的な出来事はrecords/daily/。
- 個人の主観・記憶はrecords/student_diaries/。個人日記は担当AIのみが作成・更新する。
- 長期的な伏線・約束・未解決事項はrecords/story_threads.json。
- 知識の由来は直接知った、目撃した、聞いた、推測した、知らない、を区別する。
- 関係性の数値変更には根拠となる出来事IDを紐づける。

## コミットと公開
更新対象を検証し、今回のターンに必要な全ファイルとworld_state、update_historyを単一の原子的Gitコミットにまとめる。コミット成功を確認してからのみ次ターンへ進める。
Grokはデータコミットまでで終了し、デプロイ要求ファイルを変更しない。ChatGPT/Museは自分の更新後にmain全体を検証し、デプロイ先が有効な場合は、同じ原子的コミット内で system/deploy_request.json を今回のturn_id・担当AI・game_dateに更新する。これを受けてGitHub Actionsが全検証済みmainをGitHub Pagesへ公開する。
Publicリポジトリへのコミットは直ちに公開される。APIキー、アクセストークン、個人情報、認証情報をコミットしない。
force pushは禁止。競合時は最新mainから再構築する。検証またはコミットに失敗した場合は日付・slotを進めない。


## 日記・AI更新日誌
records/diary_index.jsonはObserver Consoleの記録室が読む公開用インデックスである。各更新で、担当AIはai_update_diariesに今回の更新メタ日誌を必ず1件追記する。記録にはreal_date、game_date、turn_id、owner_ai、character_id、title、summary、character_focus、key_developments、continuity_notes、handoff_notes、open_threads、created_atを含める。これは作中の記録ではなく、キャラクターの知識に含めない。内部の逐語的な思考過程ではなく、実施内容・判断結果の要約・継続性・引継ぎを記す。
学園日誌はschool_diaries、個人日記はcharacter_diariesに追加する。個人日記は担当AIのみが作成・更新できる。すべての配列は追記専用とし、既存エントリーを上書き・削除しない。今回のAI更新日誌も、キャラクター更新・状態・更新履歴と同じ原子的コミットに含める。


## 情報境界・連絡
詳細は specs/COMMUNICATION_RULES.md と specs/CONTINUITY_RULES.md を参照する。
- records/knowledge_state.json、個人日記、records/private_messages.json、AI更新日誌は用途と閲覧権限を混同しない。
- AIが記録を読めることと、キャラクターが知っている・読んだことは別。本人の経験、目撃、伝聞、公開情報、推測を区別する。
- 個人間連絡は個人日記の自然な描写と records/private_messages.json の構造化記録を対応させる。送信者AIのみ送信でき、受信者AIは本人が読むか・返信するかを決める。
- AIが受信データを確認しただけで、キャラクターの既読にしてはならない。既読は本人が実際に読んだ場合だけ追記する。
- 共有グループはGMがイベントとして開設を確定するまで存在しない。2026-04-06の始業式後に開設機会を設ける場合も、グループ名や会話を先に作らない。

## 日常・連続性
毎ターン、日付・曜日・授業/行事・担当キャラクターの直近の重要記録・主な所在・情報の出所を簡潔に確認する。全員の分単位行動表は作らない。何も起きない静かな日も正常な更新として扱い、交流や恋愛イベントを水増ししない。
イベントの状態管理、時間・所在・知識境界、失敗時の再試行は specs/CONTINUITY_RULES.md に従う。


## 作品ジャンルと学園の性質
全生徒には個人差のある百合的素養があり、星ヶ丘英愛女子学園では女子生徒同士の交流や偶然の接点が自然に生じやすい。詳細と制約はworld/genre_and_campus_phenomenon.mdおよびspecs/GM_RULES.mdを参照する。恋愛感情・意思決定・関係性を他AI担当キャラクターについて確定しない。