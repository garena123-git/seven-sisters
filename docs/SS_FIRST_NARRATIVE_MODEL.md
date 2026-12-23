# SS-first Narrative Model — 本設計

Status: DESIGN + IMPLEMENTATION / NOT CUT OVER（正史切替は別途ユーザー承認が必要）
Base: main @ ee67a89（2026-12-23）。旧slot運用は停止中であり、本設計は再開を前提にしない。
Pilot: PR #7（`pilot/ss-first/`、非正史実験）とは分離する。本実装のワークスペースは `ss-first/`。

## 0. 調査要約（2026-12-23、最新mainとPR #7）

- 従来方式: 担当キャラクター制 + 16slot=1game_date（TIME SYSTEM v2.0）。主成果物は個人日記（100〜250字）と私信であり、会話そのものは要約されて画面の外にある。誘い→返事→合意→実施に複数slotかかるため、日記の約半分が待ち合わせ・返事待ちの段取りで埋まる構造だった。skip確定・既読記録・commitment整合など、物語と無関係な事故要因も多い（2026-12-23に旧slotは一時停止）。
- Episode Theater（`specs/EPISODE_THEATER.md` / `scripts/episode-theater.js`）: 起案AIが脚本全体を書く会話劇。beat形式（narration/dialogue/action/inner_monologue）、version管理、修整上限2回、公開indexを持つ。ただし任意・別枠・非正史寄りで、担当制の所有権レビュー（他AI担当キャラの内面は代筆不可）が残る。SS-firstはこのbeat形式とversion管理の考え方を継承し、所有権レビューを「連続性チェックのみのPeerレビュー」に置き換える。
- interaction_log（`records/interaction_log.json`）: event_id、confirmed_facts、character_knowledge、commitment状態を持つ正史の交流台帳。Fact Ledgerの型（observed_event / dialogue_fact / commitment_candidate 等）は将来ここへ変換可能な形に寄せた。
- GM関連: `gm/day_plan.json`（次プレイ日・保護日・open commitments）、GM Operations（mode router、shadow/active）、Self-Maintenance（定期監査の統制、既存修理ルールとは優先関係を明記済み）。SS-firstのNarrative GMはこれらと独立し、カード作成と多様性管理に徹する。GM modeやday_planを書き換えない。
- キャラクター設定: `characters/` プロフィール（owner_ai含む）が正本。`specs/DIARY_VOICE_GUIDE.md` は日記の視点・欲求・摩擦の仮説集であり、会話の声は `docs/DIALOGUE_VOICE_GUIDE.md` で別途校正する。人格状態スナップショット（`records/character_states/`）は担当AI所有の制作資料。
- パイロットPR #7の教訓: (1) 仕様はEP002作者の交代を謳ったが実際は2本とも同一作者・self_reviewのみで、作者交代とPeerレビューが未実証だった。(2) 台帳の文字化けと fact_extraction との文言不一致がValidateを素通りした。(3) knowledge_fact分類が強すぎた。(4) continuity_refsが空で既存フック接続が未検証。(5) トーンが均質で全員が優等生的に的確だった。本設計はこの5点を機械検証と運用ルールで塞ぐ。

## 1. 原則

1. 主成果物は短編SS（800〜1500字目標、会話中心）。キャラクターはもうその場にいる状態から始める。段取り描写は原則書かない。
2. 作者AIは出演者2〜4人の全台詞・行動を執筆する。担当キャラクター制による内面・台詞の所有権はSS内では適用しない。ただし固定プロフィールと確定済み正史は作者も破れない。
3. Narrative GMは物語を書かない。Story Card（出演・場所・活動・制約・トーン・continuity_refs）の作成と多様性管理に徹する。
4. Peer AIは連続性・声・台帳のチェックのみ行う。内面の拒否権は持たない。ただしPeerレビューは作者と異なるAIでなければ成立しない（機械判定、後述）。
5. 正史化はFact Ledger単位で、人間の承認者記録がある場合のみ。自動承認は禁止。切替（本番運用開始）自体も別途ユーザー承認が必要。
6. 既存正規データは破壊・削除・移行しない。旧slotは停止状態を維持する。

## 2. 登場人物（運用ロール）

| ロール | 担当 | 権限 |
|---|---|---|
| Narrative GM | ChatGPT / Muse のいずれか（カードごとに記録） | Story Card作成、多様性管理、台帳の形式確認。台詞・感情の結末・キャラの決定は書かない |
| 作者AI | ChatGPT / Muse 交代 | SS本文とFact Ledger草案の執筆 |
| Peer AI | 作者でない方 | 連続性・声・台帳チェック。approve / request_changes |
| 人間承認者 | がれな | 正史候補の承認・却下、切替判断 |

作者交代は `ss-first/state.json` の `author_rotation.next_author_ai` で管理し、エピソード確定ごとに反転させる。同一作者の連続は、相手AIが実行不能な場合のみ理由を監査ログに残して許可する。

## 3. Story Card生成

形式は `schemas/ss_first_story_card.schema.json`。必須: card_id（SS-CARD-NNNN）、idempotency_key、game_date、time_window、participants（2〜4人、実在character_id）、location、activity、opening_state（全員が既に場面にいる状態）、tone、constraints、avoid、continuity_refs、variety_tags、status、created_by、created_at。

生成補助 `scripts/ss-first-card.js` は、過去カード/エピソードの場所・活動・ペア・出演回数の偏りを減点した候補を決定的seedで提示する。候補は `suggestion_only: true` であり、最終決定とopening_stateの具体化はNarrative GMが行う。制約プールには優等生化対策（言い淀み、沈黙、共同作業の失敗、意地の張り合い等）を混ぜる。

多様性管理の目安:
- 同じペア・場所・活動の組み合わせを直近3本以内に繰り返さない。
- 1対1の真面目な約束に寄せすぎず、グループ・共同作業・小さな競争・からかい・繰り返しの小ネタを混ぜる。
- 教師（千紗）は教師として混ぜる。生徒と同列の友人描写や恋愛対象化は禁止（avoidに明記）。

## 4. SS制作

形式は `schemas/ss_first_episode.schema.json`。Episode Theaterのbeat形式を継承し、各beatに一意のbeat_idを必須化した（台帳の出典引用のため）。

- 本文文字数: 目標800〜1500字。帯域外は警告、600字未満・1800字超はエラー（`scripts/ss-first.js`）。
- speaker_id / character_id はparticipants内のみ。inner_monologueはparticipants内のcharacter_id必須。ただし内面独白の多用は避け、会話と行動で見せる（目安: dialogue beat比率40%以上、未満は警告）。
- 重大な不可逆展開（告白、交際開始・破局、深刻な対立、恒常的な性格変化）は通常カードの範囲外とし、別途承認された物語方向でのみ扱う。
- 日記・私信の位置づけ: 主成果物ではない。日記は任意の余韻メモ（書く場合は既存の日記形式・文体ガイドに従うが、SSの代替にしない）。私信は段取り用に使わず、「言えなかった一言」のような味付けに限る。待ち合わせ交渉を私信で回す運用には戻らない。

## 5. 作者 / Peer交代運用とレビュー

状態遷移:
- Card: ready → assigned → draft → peer_review → approved / revision_requested（→ draft）/ rejected、任意段階からcancelled。
- Episode: draft → peer_review → approved / revision_requested（→ draft、version+1）/ rejected。

レビュー記録（episode.review）:
- author_ai と reviewer_ai は実記録必須。レビュー種別（self/peer）は reviewer_ai == author_ai かで機械判定する。
- 自己レビューをpeerと申告（declared_review_kind: "peer" かつ reviewer == author）したら検証エラー。
- peer_approved / peer_changes_requested は reviewer != author、reviewed_at、reviewed_version == 現行version が必須。旧版への承認は無効。
- episode status=approved は peer_approved レビューなしでは成立しない。
- Peerの指摘区分は BLOCK（設定・正史との明確な矛盾、根拠引用必須）/ ADVISORY（改善推奨）/ PASS。好みだけでBLOCKにしない。
- 修整は最大2回（version 3まで）。version 3でrequest_changesならrejected。

これはパイロットで未実証だった「作者交代とPeerレビュー」を、申告ではなく記録と機械判定で担保するための設計である。

## 6. continuity_refs

カードとエピソードは continuity_refs で過去を参照できる。型は3種:
- `episode`: SS-firstエピソードID（将来はEpisode Theater公開IDも可）
- `fact`: Fact Ledgerのfact_id
- `interaction_event`: 既存interaction_logのevent_id

検証は参照解決を必須とする（存在しないIDはエラー）。GMは少なくとも数本に1本、既存フック（未解決の提案、繰り返しの小ネタ、確定済み約束の後日談）を拾うカードを出す。参照した事実と矛盾する描写はPeerレビューのBLOCK対象。

## 7. Fact Ledger生成と検証

形式は `schemas/ss_first_fact_ledger.schema.json`。1エピソードに1台帳、factsは1〜5件。各factは fact_id（SS-FACT-NNNN-NN）、type、text、source_beat_ids を持つ。

型と出典規則（`scripts/ss-first.js` が機械検証）:
- `observed_event`: 観察可能な出来事。出典がinner_monologueのみはエラー。
- `dialogue_fact`: 発言の事実。dialogue beatの出典必須。「次回用意すると発言した」はここであり、約束ではない。
- `knowledge_fact`: 知識状態。出典（source_ref: 既存記録ID等）の明記必須。台詞だけから知識状態を確定しない。
- `commitment_candidate`: 相互合意の候補。異なる2人の合意beat（agreement_beat_ids、合意表現含む）が必須。単独発言・提案の誤分類はエラー。提案表現（提案した／と言った／つもり等）を含むtextを約束と分類することもエラー。
- `relationship_event`: 関係性の出来事。2人以上が関与する出典beat必須。数値変更は台帳では行わない。

整合性検証:
- 台帳textの列は episode.fact_extraction と完全一致（順序含む）。不一致はエラー。
- source_beat_ids / agreement_beat_ids は実在beatを指すこと。
- 文字化け検出: U+FFFD、典型的なmojibakeパターンを本文・台帳・カードで検出。
- 混入検出: 台帳text中の数値（漢数字は算用数字に正規化して比較）と、非参加キャラクター名が本文に無ければエラー。
- 正史承認: canonical_status=approved は人間の承認者記録（approver_type=human、approver、approved_at、decision）が必須。なければエラー（自動承認禁止）。

## 8. 正史候補の管理と承認

- 台帳の canonical_status: experimental_noncanonical → candidate → approved / rejected。
- candidate化はPeer承認済みエピソードの台帳のみ。approved/rejectedの判断は人間承認者のみが行い、判断記録を台帳に残す。
- 承認された事実だけが、将来の切替後にinteraction_log等へ変換される候補になる。切替前はどこへも書き込まない。
- 却下された台帳も削除せず、判断記録と共に保持する（監査可能性）。

## 9. ゲーム内時間と1日の作品数

- game_dateはNarrative GMがカードに割り当てる。切替前は正史のgame_dateを進めない（ラベルとして扱う）。
- 1game_dateあたり2〜3本。時間帯（朝／昼／放課後／夕食後／夜）を散らし、同一人物の同時間帯の重複出演を避ける。
- 日付を進める判断（何日スキップするか、行事日を保護するか）はGMがカード発行時に行い、既存day_planの保護日思想（試験・行事・確定約束を飛び越えない）を継承する。ただしday_planファイル自体は切替まで書き換えない。

## 10. 失敗時復旧・重複実行防止・監査ログ

- 重複実行防止: card_id / episode_id / ledger_id / idempotency_key の全体一意性を検証する。同じidempotency_keyの再実行はエラーとして弾き、二重生成を防ぐ。
- 監査ログ: `ss-first/audit_log.json` は追記専用。各entryは seq連番、prev_hash、hash（entry内容のSHA-256）を持ち、過去entryの改変・削除・並べ替えを検証で検出する。カード発行、執筆、レビュー、承認判断、作者交代の例外はすべて記録する。
- 失敗時復旧: 検証が赤いまま次へ進まない（既存修理ルールの原則を継承）。修理は最小範囲の機械的修正に限り、物語内容の書き換えは作者の修整（version+1）として扱う。状態が不整合なら無理に進めず、監査ログに停止理由を残して報告する。
- 原子性: カード・エピソード・台帳・監査ログ・stateの更新は1コミットにまとめる。force push禁止。

## 11. 自動検証

- `scripts/ss-first.js validate [repoRoot]`: ワークスペース全体を検証（カード/エピソード/台帳/state/監査ログ、参照解決、重複、レビュー機械判定、台帳整合）。
- `scripts/validate.js`: `ss-first/` ワークスペースを必須とし（欠落はfail-closedで検証エラー。ディレクトリ削除による検証迂回を防ぐ）、上記を組み込んで成功メッセージにSS-first件数を表示する。既存のGitHub Actions Validateがそのまま実行するため、workflowファイルの変更は不要（本実装でも変更していない）。
- `test/ss-first.test.js`: パイロットの失敗型（文字化け、自己レビュー誤認、台帳不一致、提案の約束誤分類、knowledge_fact出典なし、数値・人物名混入、監査ログ改変、重複idempotency_key）が検出されることと、正常系が通ることを固定する。

## 12. 既存資産の継承（将来接続マッピング）

切替は別承認だが、接続可能性は設計時点で確保する。

| 既存資産 | SS-firstでの扱い |
|---|---|
| キャラクタープロフィール | 正本のまま。owner_aiはSS内では所有権として使わないが、履歴として保持 |
| DIARY_VOICE_GUIDE | 視点・欲求・摩擦の仮説集として作者資料に継承。会話はDIALOGUE_VOICE_GUIDEで校正 |
| interaction_log | 承認済み台帳の observed_event / commitment_candidate をevent形式へ変換可能（event_id採番、confirmed_facts、character_knowledgeは承認時に人間/GMが付与） |
| 関係性マトリクス | 台帳では数値を変えない。relationship_eventの蓄積を根拠に、切替後にGMが提案し人間が承認する形を想定 |
| 人格状態スナップショット | 担当AI所有のまま凍結。切替後は「作者資料」として読み、更新は承認済み事実を根拠に別途設計 |
| Episode Theater | beat形式とversion管理を継承済み。公開済みエピソードはcontinuity_refsの参照先になり得る |
| 日記・私信履歴 | 削除せず履歴として保持。SSの題材・フックの出典になる |
| GM day_plan / Operations | 切替まで不変更。日付進行と保護日の思想のみ継承 |

## 13. パイロットとの分離と切替条件

- パイロット（PR #7、`pilot/ss-first/`）は非正史実験として分離し、本実装へ成果物をコピーしない。パイロットの2作品を正史候補に昇格させる場合も、本形式へ書き直してPeerレビューと人間承認を通す。
- 切替（本番運用開始、旧slot終了の確定、正史への書き込み開始）は別途ユーザーの明示承認が必要。本設計・本実装はその承認を先取りしない。
- 切替判断の材料: 作者交代とPeerレビューを実際に回した実績、continuity_refs付きカードの実績、トーンの多様性、台帳検証の実効性、運用負荷の評価（`ss-first/evaluations/`）。

## 14. 従来仕様への反対意見（設計者見解）

- 担当キャラクター制の所有権レビューは、公平さの代償として会話を成立させなくしていた。SS-firstでは所有権を外し、代わりに「固定プロフィールと確定正史は破れない」「Peerは連続性のみ見る」「正史化は人間承認」という3点で安全を担保する方が、目的（会話劇が見たい）に合っている。
- 日記を主成果物にする形式は、独白と段取りを量産する。日記は余韻メモに降格すべきであり、主成果物は場面であるべきだ。
- 関係性数値や人格状態の自動更新は、物語より管理を肥大化させる。台帳は事実だけを残し、数値化は人間の判断を挟むべきだ。

## 15. 独立監査（PR #8）への対応（2026-12-23）【監査履歴】

> 本節と第16節は監査対応の履歴であり、現行仕様ではない。現行仕様は第1〜14節と第25節。特に本節の `scope`（自由記述）とcontent hash対象の記述は第16節で置き換え済み。

ChatGPT側の独立監査指摘を受け、以下を実装・検証で固定した。対応の再現テストは `test/ss-first-audit.test.js`。

### BLOCK 1: 安全ゲートのfail-closed化
- `mode=production` には人間の切替承認記録 `cutover_approval {approver_type:"human", approver, approved_at, scope}` が必須。承認なしのproduction、`canon_writes_enabled=true`（承認のあるproduction以外）は検証エラー。
- `legacy_slot_status` は停止状態（`paused...`）でなければエラー。再開はscopeに `legacy_slot` を含む切替承認がある場合のみ。
- `ss-first/state.json` / `ss-first/audit_log.json` の欠落は検証エラー（存在時のみ検証、を廃止）。

### BLOCK 2: ライフサイクル整合
- 各Episodeに対応CardとLedgerが必須。台帳なしEpisode、カード参照切れはエラー。1Episodeに台帳は1件。
- Ledger `canonical_status=candidate` は、対応Episodeが `approved` かつ `peer_approved`（decision=approve）の場合のみ許可。
- Ledger `approved` はPeer承認と人間承認（approval記録）の両方が必須。
- Card/Episodeのstatus対応（draft/peer_review/approved/revision_requested/rejected）、assigned_author_aiとauthor_aiの一致、participants・game_dateの一致を検証する。

### BLOCK 3: Peer承認の有効性
- `peer_approved` には `review.decision="approve"`、`peer_changes_requested` には `decision="request_changes"` が必須。
- content hash: Episodeは `content_hash`（title/game_date/participants/scenes/fact_extractionの正規化JSONのSHA-256、正規化はキーソート済みJSON）を持つ。本文から再計算したhashと不一致なら、version更新を伴わない本文変更としてエラー。
- レビュー記録は `reviewed_episode_hash` と `reviewed_ledger_hash`（episode_id+factsの正規化JSONのSHA-256）を必須とし、現行hashと不一致なら旧レビューは無効としてエラー。
- **reviewer_ai / author_ai の文字列比較は自己申告の整合性チェックであり、実際にどのAIが実行したかの認証ではない。** そのためPeerレビューには外部証跡 `review.evidence {source, reference, recorded_at}`（例: PRレビュー、チャット記録への参照）を必須とし、後から第三者が辿れる形にする。

### P1: Fact Ledger
- `knowledge_fact.source_ref` は `episode:` / `fact:` / `interaction_event:` / `character:` 接頭辞付きIDとし、参照先の存在を検証する。
- `commitment_candidate` は、提案者とは別の参加者の合意表現を含む双方の明確な合意を要求する。`agreement_beat_ids` は実在し、かつ `source_beat_ids` に含まれていなければならない。
- `fact_id` は複数台帳をまたいで全体一意。

### P1: 実行方式（正式方式はops経由）
手動でJSONを作成してコミットすることも可能だが、**正式方式は `scripts/ss-first-ops.js` 経由**とする。操作: `reserve`（idempotency事前予約）、`issue-card`、`assign`、`register-episode`、`submit-review`、`record-review`、`revise-episode`、`ledger-candidate`、`approve-ledger`。
- 各操作は、idempotency_keyの事前予約・二重実行拒否、状態遷移表に基づく遷移、結果ワークスペース全体の検証（fail-closed）、temp file+renameによる原子的書き込み（複数ファイルは検証後に一括、失敗時は元のファイルへロールバック）、既知actorによる監査ログ追記を一体で行う。
- EpisodeがPeer承認で `approved` になると、`state.author_rotation.next_author_ai` は実際に相手AIへ交代する（自己レビューでは交代しない）。テストで固定済み。

### P1: CIとSchema統合
- GitHub ActionsのValidateワークフロー（`.github/workflows/validate.yml`）には既に「Test rotation generator: `node --test`」ステップがあり、SS-firstテストを含む全テストがCIで実行される。workflowファイルの変更は不要であり、本実装でも変更していない（権限もない）。
- `schemas/ss_first_*.schema.json` は `scripts/ss-first-schema.js`（最小JSON Schemaサブセット検証器: $ref/type/required/properties/additionalProperties/enum/const/pattern/minLength/minItems/maxItems/uniqueItems/minimum/format）を通じて実際の検証に統合した。schema欠落はfail-closedでエラー。schemaの必須項目とvalidatorの必須項目（`REQUIRED_FIELDS`）の一致テストで二重管理のズレを検出する。

### P2: その他
- 監査ログhash chainの保証範囲: 単独では、攻撃者が全entryを再計算すれば改変を防げない。保証は「部分的な改変・削除・並べ替えの検出」までであり、全体の真正性はGit履歴（コミット済みhashが外部アンカーとして機能する）と組み合わせて担保する。
- audit entryの `actor` は必須で、既知actor（`ChatGPT` / `Muse` / `NarrativeGM` / `human:<name>`）のみ許可。追記APIでも検証する。
- 漢数字の複合数値（二十三、百五、二百三十四、千、一万二千等）を正規化して台帳混入検出に使う。
- カード候補生成は、直近3本の場所・活動・同一キャストを硬く回避し、決定性（同seed+同履歴で同結果）をテストで固定した。

## 16. 再監査（PR #8）への対応（2026-12-23）【監査履歴】

> 監査履歴。現行仕様は第25節が優先する（特にstale lock自動引き継ぎの記述は第17節で廃止）。

ChatGPT側の再監査で残ったBLOCK 2件とP1/P2への対応。再現テストは `test/ss-first-reaudit.test.js`。

### BLOCK 1: 人間承認の真正性とscope強制
- **承認の記録と承認者の認証は別物である。** `approver` 名や `--actor human:<名前>` は自己申告の文字列であり、コード内の文字列照合で本人認証は実現できない。本実装の保証は「AI actor（`Muse` / `ChatGPT` / `NarrativeGM`）や別名のhuman actorによる人間承認登録をopsが拒否すること」と「承認記録に外部から確認できる証跡を必須化すること」までであり、真正性は証跡先（GitHubの認証済みPRレビュー等）の認証に依存する。
- `approveLedger()` は実行actorが `human:<approver>` と完全一致する場合のみ受け付ける。AI actorによる「人間が承認した」記録の登録は拒否する（偽装拒否テストあり）。
- 台帳承認・切替承認とも `evidence {source, reference}` 必須。`source` は `github-pr-review` / `github-pr-comment` / `github-commit` / `chat-record` / `human-approval-record` のenum、`reference` はsourceに応じた形式（GitHub URL、`chat:<id>`、`record:<id>`）を検証する。Peerレビューの `review.evidence` も同じ検証を通す。参照先の実在・内容までは機械検証しない（第三者が辿って確認するためのポインタである）。
- 切替承認のscopeは自由記述を廃止し、権限配列 `scopes`（`production` / `canon_writes` / `legacy_slot` の部分集合）とした。`mode=production` には `production`、`canon_writes_enabled=true` には `production`+`canon_writes`、旧slot再開には `legacy_slot` が個別に必要。`scope="read-only"` のような値では何も許可されない。

### BLOCK 2: レビュー対象hashの完全化
- Episode `content_hash` の対象はレビュー対象ペイロード全体: `episode_id / story_card_id / author_ai / title / game_date / participants / scenes / continuity_refs / fact_extraction`（正規化JSONのSHA-256）。レビュー後に `continuity_refs` だけを変えても、hashを再計算しても旧レビューは無効になる（テストあり）。

### P1-1: 作者交代の割当強制
- `assignCard()` は通常、`state.author_rotation.next_author_ai` と一致する作者しか受け付けない。例外割当は理由（`exceptionReason`）必須で、監査ログに `rotation_exception` として理由ごと記録される。

### P1-2: idempotency予約の消費と並列実行制御
- `reserve` で予約したキーは、同一action・同一対象の実行時に消費される（`reserved` → `consumed`）。別action・別対象への流用と消費済みキーの再使用は拒否。予約なしの実行では操作内で原子的に予約・消費する。
- 全ops操作は `ss-first/.ops.lock` の排他ロック（O_EXCL）下で実行され、並列実行は拒否される。5分以上古いstale lockは引き継げる。**マシン跨ぎの最終的な原子性・排他境界はGitコミット**であり、lockfileは同一作業ツリー内の事故防止である。

### P1-3: トランザクションジャーナルと復旧
- 複数ファイル書き込みはジャーナル（`ss-first/.ops-journal`、phase: prepared → committing → committed）とバックアップを伴う。rename途中のI/Oエラーは全ファイルロールバック。プロセス自体がrename途中で停止した場合は、次回ops実行時（ロック取得後）に自動復旧し、committing途中なら全戻し（all-old）、committed後なら全進み（all-new）として整合させる。`recover` コマンドでも明示実行できる。
- 保証範囲: 同一ファイルシステム上の単一作業ツリー内でのall-old/all-newまで。共有・公開の境界は従来どおりGitコミット（1操作1コミット、force禁止）。

### P2: その他
- `scripts/validate.js` は `ss-first/` ワークスペースを必須とし、ディレクトリ全体の削除による検証迂回をfail-closedで防ぐ（欠落テストあり）。
- commitment判定の限界: 合意マーカーによる判定は簡易ヒューリスティックであり、皮肉・否定・文脈依存の合意表現を取り違え得る。今回、agreement beatを本文中の出現順に並べ替え、提案者（最初の発言者）とは別の参加者がその後に合意表現を発した場合のみ双方合意とみなすよう改善したが、最終判断はPeerレビューと人間承認に委ねる。

## 17. 再々監査（PR #8）への対応と現行仕様（2026-12-23）

ChatGPT側の再々監査指摘への対応。再現テストは `test/ss-first-reaudit.test.js` 後半。第15・16節と食い違う場合は本節が優先する。

### P1: ロック競合の解消
- stale lockの自動引き継ぎ（古いlockfileをunlinkして再取得）は廃止した。2プロセスが同じ古いlockを確認すると、片方の新しいlockをもう片方が消して両方取得状態になる競合窓があるためである。
- lockfileにはランダムなowner token・pid・actor・取得時刻を記録し、解放時は自分のtokenと一致する場合のみ削除する（他者のlockを消さない）。
- 残留lockの復旧は明示コマンド `recover-lock` のみ。理由（`--reason`）と所有プロセス停止の確認（`--confirm-process-stopped yes`）が必須で、復旧は監査ログに `lock_recovered` として理由・旧ownerごと記録される。復旧の直列化点はlockfileのquarantine名へのrenameであり、同時実行しても成功は1つだけ（テストあり）。
- マシン跨ぎの最終的な排他・原子性境界は従来どおりGitコミット。

### P1: author_rotation必須化
- `state.author_rotation` は必須オブジェクト。`authors` はChatGPTとMuseの両方を含み、`next_author_ai` は `authors` 内でなければならない（欠落・一人配列・配列外nextは検証エラー）。
- `assignCard()` も `next_author_ai` 欠落/不正時は割当を拒否する（fail-closed）。

### P2: その他
- idempotency: 対象を持つaction（`issue-card` / `register-episode`）では予約時・実行時ともtarget必須で完全一致を要求する。target未指定の予約・消費は拒否し、state検証でも `target_id` 必須とした。
- Ledger再候補化防止: `ledger-candidate` は `experimental_noncanonical` → `candidate` のみ許可。人間が `approved` / `rejected` にした台帳をAI操作で再候補化することはできない。再審査が必要な場合は、人間が理由と外部証跡を伴う明示的な再審査手順を別途定めてから行う（現時点では未実装であり、通常操作からは到達不能）。
- journal原子性: トランザクションjournal自体の更新もtemp file+fsync+renameで行い、旧journalを `.ops-journal.prev` として保持する。journal更新途中の停止では旧journalが残り、破損したjournalは `.prev` へフォールバックして全戻し（all-old）に復旧する。両方破損した場合はfail-closedで手動確認を要求する。
- evidence形式: `reference` はsourceに対応した形式のみ受理する。`github-pr-review` はレビューID（`#pullrequestreview-<id>`）、`github-pr-comment` はコメントID（`#issuecomment-<id>` / `#discussion_r<id>`）、`github-commit` は40桁commit SHAを含むURL。素のPR URLはレビュー証跡として受理しない。参照先の実在・内容の自動確認は行わない（第三者が辿るためのポインタであり、真正性は証跡先の認証に依存する、という限界は従来どおり）。

## 18. 再々々監査（PR #8）への対応と現行仕様（2026-12-23）

ChatGPT側の再々々監査指摘への対応。再現テストは `test/ss-first-recovery-lock.test.js`。第15〜17節と食い違う場合は本節が優先する（第17節のauthor_rotation表記も本節に合わせて統一済み）。

### P1: recover-lockと通常opsの排他制御
- 復旧処理専用のゲート `.ops-recovery.lock` を設け、復旧と通常操作を同じ排他プロトコルに組み込んだ。`recover-lock` はまずゲートをO_EXCLで取得し、その後に残留 `.ops.lock` をquarantine名へrenameし、監査ログへ `lock_recovered` を追記してから、最後にゲートを解放する。監査ログ更新は全体がゲートの内側で行われる。
- 通常opsは `.ops.lock` をO_EXCLで取得した直後にゲートの有無を再確認し、復旧進行中なら自分のlockを解放して拒否される。ゲートは残留lockのquarantineより前に作られるため、quarantine後に `.ops.lock` を取得できた操作は必ずゲートを観測して退く。したがって復旧と通常操作が同時に監査ログを書き換えることはなく、古い監査ログの読み戻しで `lock_recovered` 記録が失われる競合窓はない（子プロセス競合テスト＋競合窓への注入フックで検証）。
- `recover-lock` 自体が途中で停止した場合はゲートが残り、通常opsは拒否され続ける（fail-closed）。理由と停止確認を伴って `recover-lock` を再実行すると、ゲートをquarantine名へのrename（復旧同士の直列化点）で引き継ぎ、監査記録まで完了させる。quarantine後に停止していた場合は、ゲートに控えた旧owner情報から監査記録を補完し、中断復旧の再開である旨を記録する。
- マシン跨ぎの最終的な排他・原子性境界は従来どおりGitコミット。

### P2: 表記統一と停止確認の扱い
- 作者AIの表記は識別子どおりChatGPTとMuseに統一した（`validateState` のエラーメッセージと第17節）。
- `--confirm-process-stopped yes` は運用者の自己申告であり、コードが所有プロセスの停止を認証するものではない。補助として同一マシン上でowner pidの生存確認を行い、生存しているように見える場合は復旧を拒否する（pid再利用等で誤判定の場合は `--force-pid-alive yes` の明示が必要）。共有作業ツリーや複数端末ではpidだけで停止を判断できないため、生存確認は認証として扱わない。監査ログには旧ownerの識別情報（pid・actor・token・取得時刻）、確認が自己申告である旨、pid生存確認の結果、force使用の有無を記録する。

## 19. 復旧ゲート引き継ぎの競合窓解消と現行仕様（2026-12-23）
現行仕様は第1〜14節と第26節（第15〜25節は監査履歴）。
- 復旧ゲートは2枚の交互ファイル `.ops-recovery.lock` / `.ops-recovery-2.lock` で、通常opsは両方を確認する（lock取得前と取得直後の二重確認）。
- 中断した復旧のゲート引き継ぎは、まずもう一方のゲートをO_EXCLで作成（引き継ぎ同士の直列化点）してから旧ゲートをquarantine名へrenameする。したがって引き継ぎのどの瞬間にも少なくとも1枚のゲートが存在し、通常opsが「復旧なし」を観測する競合窓はない。旧ゲート所有者が確認時から変化していた場合は復元して中止する。
- 新ゲート作成後・旧ゲートquarantine前にクラッシュすると両ゲートが残る（fail-closed）。再実行時は一方をquarantineし、残るゲートを引き継ぐ（直列化と所有者置換の現行方式は第20節）。
- `phase` 管理（gate_acquired / quarantined / completed）は従来どおり：残留lockのquarantine前失敗のみゲート解放可、quarantine後・監査記録完了前は通常例外でもゲート保持、監査記録完了後に解放。引き継ぎで得た旧owner情報（previous_owner）は新ゲートへ引き継がれ、監査記録 `lock_recovered` は一度だけ補完される。
- 回帰テスト `test/ss-first-gate-takeover.test.js` が、引き継ぎ競合窓への通常ops注入、引き継ぎ途中クラッシュと再実行、両ゲート残留からの再開、複数recover-lockと通常opsの子プロセス競合、各phase失敗時のゲート扱いを決定的に検証する。

## 20. 両ゲート残留からの復旧直列化と現行仕様（2026-12-23）
現行仕様は第1〜14節と第26節（第15〜25節は監査履歴）。
- 復旧同士の直列化は復旧claim `.ops-recovery-claim.lock`（O_EXCL）が担う。`recover-lock` はゲートに触れる前にclaimを取得し、監査ログ更新完了まで保持する。通常opsは両ゲートに加えてclaimも確認する（lock取得前と取得直後の二重確認）。
- 中断した復旧のclaim引き継ぎは、所有pidが生存していないことを確認できた場合（またはforce明示時）のみ行う。旧claimをquarantine名へrename（直列化点は1つだけが勝つ）し、quarantineした所有者tokenが確認時の所有者と一致することを検証する。新しいclaimを誤って隔離していた場合は復元して中止する。その後、新claimをO_EXCLで作成する。途中で別復旧が新claimを取得した場合は、その復旧が正当な保持者であり、こちらは退く。
- 両ゲート残留からの再開はclaimの内側でのみ行う。片方のゲートをquarantineした後、残るゲートの所有者が確認時から変化していないことを検証してから、所有者記録をtemp file+fsync+renameで原子的に置換する（無条件上書き・部分書き込みの観測はしない）。lock/gate/claimファイルの作成も、完成した所有者記録をtemp fileに書いてからhard linkで配置するため、部分書き込みは観測されない。
- 監査記録を書く直前にfencing検証を行う：claimとゲートの両方が自プロセスのtokenを保持している場合のみ `lock_recovered` を書く。所有権を失っていたら書かずに中止する（fail-closed）。さらに `lock_recovered` はprevious_ownerのtokenで重複排除されるため、再開が重なっても記録は一度だけになる。
- 引き継ぎ途中（claim取得後・ゲートquarantine後・監査記録前）でクラッシュしてもclaimとゲートが残り通常opsは拒否され続ける（fail-closed）。`recover-lock` 再実行でclaimとゲートを引き継ぎ、監査記録を一度だけ補完して完了する。
- 保証範囲：同一ファイルシステム上の単一作業ツリー内。rename/linkの原子性とpid生存確認（同一マシン内のみ有効、認証ではない）に依存する。共有作業ツリー・複数端末・マシン跨ぎの最終的な排他・原子性境界は従来どおりGitコミット（1操作1コミット、force禁止）。
- `previous_owner` をゲートへ控える保存は原子的に行い、保存後に読み戻して検証する。保存・検証に失敗した場合は古い `.ops.lock` をquarantineせず、ゲートを保持して通常opsを拒否し続け、監査記録も完了扱いにしない。再実行時は手つかずのlockから元のowner情報を読み直して正常に復旧できる。
- 回帰テスト `test/ss-first-recovery-claim.test.js` が、両ゲート残留から片方quarantine直後への2つ目の復旧・通常ops注入、子プロセス同時起動で成功が1つだけであること、引き継ぎ途中クラッシュと再実行、claim引き継ぎ窓への別復旧注入を決定的に検証する。

## 21. 自己監査（PR #8）への対応（2026-12-23）
現行仕様は第1〜14節と第26節（第15〜25節は監査履歴）。再現テストは `test/ss-first-self-audit.test.js`。
- **journalとrecover-lockの組み合わせ（B1）**: `recover-lock` はclaim＋ゲート取得後、残留lockのquarantine前に未解決トランザクションjournalを復旧する（committingは全戻し、committedは掃除のみ）。通常操作のcommit途中クラッシュ（journal=committing＋一部新版＋lock残留）でも、混合状態を確定させずに復旧できる。`atomicWriteFiles` 自体も既存journal（`.prev` 含む）があれば上書きせずfail-closedで拒否する。
- **cleanup削除順序**: journal掃除は `.prev` → backup/tmp → journal の順。成功commit直後クラッシュで「journalなし・`.prev` あり・backupなし」となり復旧がthrowし続ける状態を作らない。旧順序で残ったその形状も、確定済みとして掃除できる。
- **pid生存確認**: `EPERM`（別uidの生存プロセス）はaliveとして扱う。生存中lockをforceなしで奪えない。
- **evidenceの束縛（B2）**: 外部証跡は対象リポジトリ `garena123-git/seven-sisters` のPRレビュー（Peer）／PRレビューまたはPR・issueコメント（人間承認）のみ受理する。`chat:`/`record:`、他リポジトリURL、commit URLは不可。同一evidence referenceの複数ゲート使い回しはworkspace検証エラー。ただしvalidatorは参照先の実在・作者・内容までは確認しない。真正性は、参照先レビュー/コメントが認証済みアカウントによるものかをCI等の信頼境界で外部検証する前提であり、文字列形式の一致を認証とみなさない。
- **canonical_status束縛**: Episodeと台帳の `canonical_status` は完全一致必須。candidate/approved/rejectedはPeer承認済みEpisodeでのみ到達でき、approved/rejectedには人間判断記録（decision一致＋evidence）が必須。記録なしrejectedはエラー。
- **state schema**: `schemas/ss_first_state.schema.json` を実検証に統合。未知フィールド、型違反（`canon_writes_enabled:"true"` 等）、`legacy_slot_status` のenum外（接頭辞判定廃止）はエラー。承認者名は空白trim・大小文字正規化してAI名チェックを行う。
- **作者交代のworkspace検証**: 承認済みEpisodeの作者は交代必須（監査ログの `rotation_exception` 記録がある場合を除く）。1カード1Episode、承認済みカード単独はエラー。直近承認Episodeの作者と `next_author_ai` が同じ状態もエラー。
- **参照の状態条件**: continuity_refsは自己参照・自Episode fact参照不可。Episode参照はapproved、fact参照はcandidate/approved台帳のもののみ解決扱い。knowledge_factのsource_refは自己引用・循環・非参加者character不可で、Episode/fact参照はcanonical approvedのもののみ。
- **fact判定の細工防止**: narration beatへのspeaker_id/character_id付与はエラーで、relationship_eventのactorはbeat種別に応じたフィールドのみ数える。合意マーカーは「うんざり」「しようか」「約束できない」等の部分一致で成立しない。fact_idのEpisode番号一致、source/agreement beat IDの重複禁止。
- **読み込みfail-closed**: `ss-first/cards|episodes|ledger` ディレクトリ欠落、`.JSON` 等の未知ファイル、JSON破損は検証エラーとして表面化し、黙って読み飛ばさない（ops経路も同様に拒否）。

## 22. 再自己監査（PR #8）への対応と現行仕様（2026-12-23）
現行仕様は第1〜14節と第26節（第15〜25節は監査履歴）。再現テストは `test/ss-first-reaudit2.test.js`。
- **生存中lockとjournal（P1-1）**: `recover-lock` はlock所有者のpid生存確認をjournal復旧より前に行う。生存中（forceなし）ならjournal・lock・ファイルに一切触れず拒否する。第21節の「claim＋ゲート取得後、quarantine前にjournal復旧」はこの順序に読み替える。
- **journal復旧の原子性（P1-2/P1-3）**: ロールバック完了後にjournal phaseを `rolled_back` へ原子的に更新してからcleanup削除に入る。cleanup途中クラッシュでも再復旧でき、永久brickにならない。journalはschema検証（phase enum、entries必須・型、パスは作業ツリー内相対範囲、tmp/backup対応）を行い、未知phase・欠落・ツリー外パスはfail-closedで手動確認を要求する（混合状態を静かに確定させない）。
- **evidence正規化（P1-4）**: 使い回し検出は正規化キーで行う。先行ゼロ、`pull/` と `issues/` の表記違い、`discussion_r` のハイフン有無では回避できない。
- **承認の対象束縛（P1-5）**: 台帳承認は `approval.episode_hash` / `approval.ledger_hash` / decisionに束縛される。承認後の本文・台帳差し替え（hash再計算含む）、decision反転、休眠承認の別内容への再利用は検証エラー。切替承認は `bound_scopes` と `target`（mode/canon_writes_enabled/legacy_slot_status）に束縛され、scope拡張や、承認と異なる状態への後付け適用（休眠承認）は拒否される。承認は適用する状態と同一コミットで記録すること。
- **ops actor束縛・洗浄防止（P1-6）**: `record-review` はactor=reviewer_ai必須（作者本人による他AI名義登録は拒否）、`register-episode` はactor=author_ai必須でreview/approvalの事前埋め込みを拒否する。`ledger-candidate` / `approve-ledger` は遷移前状態の完全一致（canonical一致・Peer承認済み・approvalなし）を前提条件とし、操作前にworkspace全体を検証する。直接編集で作った不整合を通常操作で正常状態へ洗浄しない。
- **承認者allowlist（P1-7）**: 人間承認者はallowlist（がれな / garena / garena123-git）のみ。名前はNFKC全角折り畳み・ゼロ幅除去・空白/大小文字正規化後に判定し、AI名変形・架空名は拒否される。`human:<name>` actorもallowlist内のみ既知actorとして扱う。
- **canonical approvedの定義と監査対応（P1-8）**: `canonical_status=approved` は「人間承認済みの正史候補」であり、それ自体は正史への書き込みではない。正史記録への反映は `canon_writes_enabled` と切替承認で別途ゲートされるため、切替前（`canon_writes_enabled=false`）にapprovedが存在すること自体は設計どおりである。ただしcandidate/approved/rejectedには対応する監査記録（`review_recorded`、`ledger_candidate`、`ledger_<decision>` のapprover/episode_hash/evidence束縛）が必須で、直接編集だけの承認はworkspace検証エラーになる。
- **evidence真正性（B2）**: validatorが確認するのは形式と束縛までで、参照先の実在・作者・stateは確認しない。**evidenceはポインタであり、真正性は未担保である。** 切替・正史承認を認証済みとして扱う条件として、信頼境界（CI等）での外部検証が必須である。任意検証スクリプト `scripts/ss-first-evidence-verify.js` がGitHub APIで実在・作者（人間承認は `garena123-git`）・レビューstate（APPROVED）を確認する。外部検証を通っていない承認を「認証済み」と主張しない。

## 23. 再自己監査の残P1への対応と現行仕様（2026-12-24）
現行仕様は第1〜14節と第26節（第15〜25節は監査履歴）。再現テストは `test/ss-first-reaudit3.test.js`。
- **休眠切替承認の禁止（残P1-1）**: `cutover_approval` の各scopeは、そのscopeに対応する状態が既に有効な場合にのみ存在できる（production scopeは `mode=production`、canon_writes scopeは `canon_writes_enabled=true`、legacy_slot scopeは旧slot再開状態のときのみ）。`target` が現在の切替前状態を記述していて束縛チェックを通る形でも、切替前stateに承認記録を先置きすることは検証エラー。正当な遷移手順は、承認記録と、それが許可する状態変更を同一コミットで反映することであり、承認だけを先に置いて後から状態を書き換える運用はしない。
- **owner記録破損時のfail-closed（残P1-2）**: lock/gate/claimファイルが存在しても所有者記録が破損・不正（token/pid欠落等）なら、pid生存確認ができないため所有者不明（生存の可能性あり）として扱う。`recover-lock` はforce明示なしではjournal・lock・ゲートに触れず拒否する。ゲートに控えた `previous_owner` が不正な場合も同様。停止確認に基づくforce（`--force-pid-alive yes`、監査記録あり）の場合のみ進行できる。
- **journal symlink escape防止（残P1-3）**: journal entryのfile/tmp/backup、原子的書き込みの対象、journalファイル自体について、作業ツリー内のsymlinkコンポーネント（ファイル自体・親ディレクトリ）を拒否し、実パスが作業ツリー内であることを確認する。backup symlink経由でツリー外ファイル内容をロールバックで取り込む経路はfail-closedで手動確認を要求する。
- **監査detail照合**: 監査対応検証のdetail照合は部分文字列一致ではなく空白区切りトークンの完全一致で行う（`approver=garena` は `approver=garena123-git` の記録に一致しない）。

## 24. 再自己監査の新規P1への対応と現行仕様（2026-12-24）
現行仕様は第1〜14節と第26節（第15〜25節は監査履歴）。再現テストは `test/ss-first-reaudit4.test.js`。
- **journal entry許可リスト（新規P1-1）**: journal entryおよび原子的書き込みの対象ファイルは、ss-firstワークスペース内の正規データ（`state.json`、`audit_log.json`、`cards/*.json`、`episodes/*.json`、`ledger/*.json`、`evaluations/*.json`）のみ。lock/gate/claim/journal自体、scripts、ガイド、正史記録などツリー内任意ファイルは対象にできない。`state.json`/`audit_log.json` は `existed=true` 必須（`existed=false` の細工journalでロールバック時に削除させない）。entryパスの重複も拒否する。
- **tmp/backup正規化照合（新規P1-2）**: tmp/backupは生文字列の前方一致ではなく、正規化後パスが対象ファイル＋`.tmp-`/`.bak-`＋英数字・ハイフンの接尾辞であり、同一ディレクトリにあることを照合する。`state.json.tmp-/../audit_log.json` のような正規化すり抜けは拒否される。
- **journal tmpの予測不能化（新規P1-3）**: journal更新用tmpおよび対象ファイル用tmp/backupはランダム接尾辞＋`O_EXCL`（`wx`/`COPYFILE_EXCL`）で作成する。予測可能な名前へ事前に配置されたsymlinkでツリー外を上書きできない。
- **破損ゲート復旧の記録付き完了（新規P1-4）**: 破損した復旧ゲートをforceで引き継いだ場合、残留lockが既に無くても、ゲート解放前に `lock_recovered` 監査記録（`gate_owner_unreadable=yes`、所有者不明の場合は `previous_owner_unknown=yes`）を必ず残す。記録できない状態で通常操作を解禁しない。
- **evidence外部検証の束縛（新規P1-5）**: `scripts/ss-first-evidence-verify.js` は実在・作者・stateに加え、(a) APIレコードの親PR/issue番号がURLと一致すること、(b) レコードidがURL断片と一致すること、(c) 本文に束縛行 `SS-FIRST-EVIDENCE-BINDING: <token>` があること（`<token>` は承認対象を特定する文字列。台帳承認ではepisode_hash/ledger_hash、Peerレビューではepisode_hash、切替ではscopeとtargetを特定する文字列を用いる）、(d) 提出時刻が対象レコード作成時刻（`--not-before`）以降であること、を照合する。束縛トークンと時刻下限なしでは検証は失敗する（真正性未担保として扱う）。Peer作者のAI同一性までは外部検証でも確認できない点は従来どおり。
- **承認者名の空白正規化**: 人間承認者名・actorの前後空白は正規化して判定し、保存記録と監査detailにはtrim済み名前を用いる。

## 25. 再自己監査の残P2への対応と現行仕様（2026-12-24）
現行仕様は第1〜14節と第26節（第15〜25節は監査履歴）。再現テストは `test/ss-first-reaudit5.test.js`。第24節と食い違う場合は本節が優先する（特にjournal entry許可リストから `evaluations/*.json` を外した点）。
- **journal backupのhash/inode束縛とhardlink拒否（残P2-1）**: journal entryは作成時点で対象の現行内容のSHA-256 `backup_sha256`（`existed=false` では `null` 必須）を記録し、committing journalにはbackup/tmpのdev/inoも記録する。復旧時はファイルに触れる前に全backupのhash（と記録がある場合inode）を照合し、不一致・束縛なしjournalはfail-closedで拒否する。加えてjournal entryのfile/tmp/backup、journalファイル自体、原子的書き込み対象、ops/validateが読むJSONは、単一リンクの通常ファイルでなければ拒否する（`nlink > 1` のhardlinkはsymlink検査を通ってツリー外内容を取り込む経路になるため）。ロールバックのリストアはtemp+renameで行い、対象名がツリー外へhardlinkされていても外部ファイルを上書きしない。なお作業ツリーへ直接書ける者がbackup内容そのものをコピーしてhashまで細工する場合は原理的に区別できない（書き込み権限自体が信頼境界）。
- **evaluations除外（残P2-2）**: journal entryおよび原子的書き込みの許可リストは `state.json`、`audit_log.json`、`cards/*.json`、`episodes/*.json`、`ledger/*.json` のみ。`evaluations/*.json` はopsが書かないため対象から外した（`existed=false` 細工journalによる評価記録削除を防ぐ）。評価記録はops外で手動配置し、validate/opsは未知ファイル・非通常ファイルの表面化のみ行い内容は解釈しない。
- **壊れたjournalの明示的隔離復旧（残P2-3）**: dangling symlink・FIFO・破損shape・backup欠落/差し替え等で通常復旧できないjournalは、通常opsと通常の `recover-lock` では従来どおりfail-closed（恒久brickにしないための明示経路として次を用意）。`recover-broken-journal`（`recover-lock --quarantine-broken-journal yes` と同等）は理由（`--reason`）と所有プロセス停止確認が必須で、claim＋ゲート内・lock所有者の生存確認後に、journalとtmp/backup残骸を削除せず `ss-first/.ops-quarantine/` へrename隔離し、ゲート解放前に監査ログへ `journal_quarantined`（理由・隔離ファイル・元のエラー）を記録する。正常に復旧できるjournalはフラグがあっても通常復旧を優先し、隔離でロールバックを回避できない。ロールバック途中（ファイルに触れた後）のI/Oエラーは隔離対象にしない。
- **特殊ファイル拒否（残P2-4）**: journal shape検証でfile/tmp/backupのファイル種別を確認し、通常ファイル以外（FIFO・device・socket・ディレクトリ等）を拒否する。journal自体・state/audit・カード等の読み込みでも同様で、FIFO読み込みによるハングを防ぐ。
- **Peer evidence作者allowlist（残P2-5）**: `scripts/ss-first-evidence-verify.js` のPeer検証は、実在・親PR・本文束縛・時刻に加え、(a) GitHub作者loginがallowlist（既定 `garena123-git`、`--peer-logins` で上書き可）内であること、(b) 宣言 `reviewer_ai`（`--reviewer-ai`、ChatGPT/Muse）が本文行 `SS-FIRST-EVIDENCE-REVIEWER: <reviewer_ai>` で名指しされていること、を必須とする。参加AIはどちらも所有者のGitHubアカウント経由で活動するため、loginだけではどちらのAIかは区別できない。allowlistは無関係アカウントのレビューを排除し、宣言行は宣言されたAI同一性を認証済み本文へ束縛するが、実際にどのAIが実行したかの暗号学的証明にはならない。この限界は従来どおり明記し、外部検証を通っても「AI同一性が認証された」と主張しない。
- **参照循環・例外構造化・時刻・読み込み整合（安価な残P2）**: continuity_refs / knowledge_fact source_refはcard/episode/factグラフのDAGであることを検証し、長さ2以上の循環を検出する。作者交代例外は監査detailの構造化トークン（`rotation_exception=yes next_author_ai=... assigned_author_ai=... reason=...`）が割当作者と一致する場合のみ有効。時刻はタイムゾーン付きISO8601・実在日付のみ受理し、episode作成/更新/レビュー/承認/reservationの前後関係を検証する（監査ログの壁時計単調性は時計ずれを許容するため強制しない）。ops読み込み（loadAll）とvalidate読み込み（loadWorkspace）はトップレベル許可リスト・evaluations・通常ファイル要件を揃え、同じワークスペースを見る。

## 26. 再自己監査のP2 3件への対応と現行仕様（2026-12-24）
現行仕様は第1〜14節と本節（第15〜25節は監査履歴）。再現テストは `test/ss-first-reaudit6.test.js`（全225件）。以前の節と食い違う場合は本節が優先する。
- **evidence kindのenum検証（P2-1）**: evidenceの `kind` は `human` / `peer` のenumであり、未知kind（CLIのタイプミス等）は形式検証・外部検証・CLIのすべてでfail-closedに拒否される。未知kindが人間/Peerどちらの作者allowlist照合も素通りして `ok: true` になることはない。外部検証はkind検証をfetch前に行う。
- **journal隔離sweep対象の検証（P2-2）**: `recover-broken-journal` の孤児sweepは、対象ディレクトリ（`ss-first/`、`cards/`、`episodes/`、`ledger/`）自体が通常ディレクトリであり実パスがワークスペース内であることを、何かを移動する前に全件確認する。対象が外部ディレクトリへのsymlink等であれば隔離全体を拒否し、外部の `*.json.tmp-*` ファイルを隔離先へ移動しない。
- **audit_log事前確認（P2-3）**: journal隔離は、監査記録 `journal_quarantined` を残せる状態でのみ実行する。隔離前に `audit_log.json` の読み取り可能性と形式（entries配列）を検証し、読めない場合はjournalに触れず拒否する（隔離だけ先行して記録が残らない状態を作らない）。隔離完了時はワークスペース全体の検証結果（`workspace_validation=ok/failed`）も監査detailと戻り値に表面化する。
- **tmp差し替え照合と運用生成物の除外（P3）**: 原子的書き込みは対象tmp・journal tmpとも、書き込み時に記録したdev/inoとrename直前のinodeを照合し、差し替えられたtmpをコミットしない（不一致は全戻し）。`ss-first/.ops-*`（lock・ゲート・claim・journal・隔離先）はローカル復旧状態であり `.gitignore` 対象としてコミットしない。
