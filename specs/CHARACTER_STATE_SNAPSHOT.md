# SEVEN SISTERS 人格状態スナップショット仕様 v0.3（承認済み）

- 承認日: 2026-12-18
- 状態: ChatGPT / Muse 合意済み。実装・運用基準
- 保存先: \`records/character_states/<character_id>.json\`

## 1. 目的と基本方針

日記などのエピソード記憶を一次記録として維持しながら、各キャラクターが経験を通じて獲得した現在の認識・感情傾向を、短く根拠付きで継続利用する。

- 三層モデル（固定プロフィール／現在の人格状態／エピソード記憶）を採用する。
- 人格状態の項目は \`growth\` / \`current_concerns\` / \`relationship_views\` / \`open_concerns\` の4種類に限定する。
- 更新できるのは当該キャラクターの担当AIのみ。
- 4種類すべてで \`evidence_ids\` を必須とする。
- \`confidence\` は \`provisional\` / \`established\` の2値で、\`growth\` と \`relationship_views\` のみが持つ。
- 日記・交流記録などを事実関係の一次記録とし、人格状態は要約・解釈であって正本を置き換えない。
- 8人共通仕様とし、篠宮千紗（teacher_T1）にも適用する。

## 2. 三層モデルと既存ファイルとの境界

| 層 | 保存場所 | 性質 |
|---|---|---|
| 固定プロフィール | \`characters/students/*.json\`、\`characters/teacher*.json\` | 口調・基本性格・価値観・基本的な苦手／避けたいこと・譲れないもの。原則変更しない |
| 現在の人格状態 | \`records/character_states/<character_id>.json\` | 経験で変化した認識・感情傾向。担当AIのみ更新 |
| エピソード記憶 | \`records/diary_index.json\`、\`records/interaction_log.json\` 等 | 実際に起きた出来事。追記専用、削除・圧縮しない |

- \`knowledge_state.json\` は知識の由来・境界を管理する。人格状態に「何を知っているか」を書かない。
- \`interaction_log.json\` は約束・誘いの状態の正本。人格状態には本人がどう受け止めているかだけを書く。
- \`story_threads.json\` は長期伏線・未解決事項の正本。本人の主観的な気がかり・願望は \`open_concerns\` に記録し、該当するスレッド等を参照できる。
- 食い違いが生じた場合、事実関係はエピソード記憶側を正とし、人格状態側を修正する。
- \`evidence_ids\` は記述を支える根拠。 \`related_ids\` は関連する約束・イベント・ストーリー上のスレッド。相互に代用しない。

### 固定プロフィールとの境界

「苦手・避けたいこと」「譲れないもの」など初期設計に属する要素は、原則プロフィール側に置く。経験による向き合い方の変化は \`growth\` に記録し、人格状態の更新だけを理由にプロフィールを自動変更しない。プロフィール自体の変更は明示的な設定変更として別途根拠と理由を残す。

## 3. JSON形式

トップレベルは以下のフィールドをすべて必須とする。日付は実在する \`YYYY-MM-DD\`、該当項目がない配列は \`[]\` とし、\`null\` は使わない。

| フィールド | 型 | 内容 |
|---|---|---|
| \`schema_version\` | string | \`"1.0"\` |
| \`character_id\` | string | 既存キャラクターID |
| \`owner_ai\` | string | \`ChatGPT\` または \`Muse\` |
| \`updated_at\` | date string | 最終更新の現実日付 |
| \`last_reviewed_game_date\` | date string | 全体レビューを最後に完了したゲーム日 |
| \`growth\` | array | 現在有効な成長項目 |
| \`current_concerns\` | array | 現在の心理的関心 |
| \`relationship_views\` | array | 対人関係についての本人の認識 |
| \`open_concerns\` | array | 継続中の願望・未完了の気がかり |

### 項目別フィールド

| 項目 | 必須フィールド | 任意フィールド |
|---|---|---|
| \`growth\` | \`id\`, \`statement\`, \`confidence\`, \`evidence_ids\`, \`since_game_date\` | なし |
| \`current_concerns\` | \`id\`, \`statement\`, \`evidence_ids\`, \`since_game_date\` | なし |
| \`relationship_views\` | \`target_character_id\`, \`view\`, \`confidence\`, \`evidence_ids\` | なし |
| \`open_concerns\` | \`id\`, \`statement\`, \`evidence_ids\`, \`since_game_date\` | \`related_ids\` |

- \`id\` は空でない文字列。項目IDは同一キャラクター内で重複させず、取り下げ後も再利用しない。
- \`target_character_id\` は既存の他キャラクターID。対象1人につき1件。
- \`statement\` / \`view\` は空でない120文字以内の短い記述。
- \`confidence\` は \`provisional\` または \`established\`。current/open concernsには付けない。
- \`evidence_ids\` は日記 \`entry_id\`、交流 \`event_id\`、メッセージ \`message_id\` 等の文字列配列。4種類すべて必須で、1件以上・空文字なし・重複なし。
- \`since_game_date\` は状態・傾向が始まったゲーム日。
- \`related_ids\` は \`open_concerns\` のみ任意指定できる。該当するinteraction event、story thread等の実在IDを記録し、指定する場合は1件以上・空文字なし・重複なし。

### JSON例

\`\`\`json
{
  "schema_version": "1.0",
  "character_id": "student_A",
  "owner_ai": "ChatGPT",
  "updated_at": "2026-12-18",
  "last_reviewed_game_date": "2026-05-03",
  "growth": [],
  "current_concerns": [],
  "relationship_views": [],
  "open_concerns": []
}
\`\`\`

この例の空配列は初期状態の形式例である。実際の初期状態では、根拠を確認できた項目だけを追加する。サンプル内のIDを実在する記録IDとして流用しない。

## 4. 4種類の項目の意味

- **growth**: 性格の成長・変化。現在有効な項目のみ。状況依存の一時的な行動や気分は含めない。
- **current_concerns**: 現在意識している感情・心理的関心。一時的なものも含み、解消したら外す。
- **relationship_views**: 人間関係に対する本人の主観。対象1人につき1件。相手の内面を事実として断定しない。
- **open_concerns**: 実現したいこと、継続中の願望、未完了の気がかり。果たされた・不要になったら外す。

\`current_concerns\` は「今感じていること」、\`open_concerns\` は「これから果たしたい／終わっていないこと」。同じ約束でも、遅れたことへの気がかりは前者、次こそ果たしたい願望は後者に置く。

## 5. 所有権・知識境界

- ChatGPT担当: student_A（乃々花）、student_B（澪）、student_C（ひより）、teacher_T1（千紗）。
- Muse担当: student_D（すみれ）、student_E（ましろ）、student_F（莉子）、student_G（透子）。
- 自分の担当分だけを作成・更新する。他担当の状態は制作資料として参照できるが、自キャラクターの作中知識として流用しない。
- 相手キャラクターの内面・意図・感情を事実として断定しない。本人が経験した事実と、本人の主観的な受け止め方を分けて書く。
- 担当移管時は新担当が引き継ぐ。過去の変化はGit履歴で追跡し、変更理由と根拠を残す。

## 6. 根拠・成長判断・履歴

- 4種類すべてに根拠IDを付け、根拠のない心理状態・人格変化・関係認識・願望を追加しない。
- 1回の出来事では \`provisional\` まで。同じ傾向が複数回・複数日に現れたら \`established\` への昇格を検討する。数値基準は設けず、担当AIが根拠の蓄積を見て判断する。
- 一時的な感情は \`current_concerns\` に置き、\`growth\` に混ぜない。
- 固定プロフィールを簡単に否定・上書きしない。状況依存の行動と長期的変化を分ける。初期性格と矛盾する変化には複数日・複数回の根拠と理由が必要。
- スナップショットには現在有効なgrowthだけを保持する。取り下げ・統合・修正の履歴はGitコミットで追跡する。
- establishedの項目を安易に削除しない。取り下げ時は反証の根拠・理由をコミットメッセージまたはAI更新日誌に残す。項目変更時は根拠IDの追加と変更理由を残す。

## 7. 更新・定期レビュー・読み込み

- 毎ターンの更新は義務にしない。意味のある変化があった時だけ、通常ターンの原子的コミットに含める。
- 5〜7ゲーム日ごとに担当AIが自分の担当分を全体レビューする。
- 周期はカレンダー日数ではなく、前回レビュー以降、そのキャラクターの確定記録（個人日記、参加した確定済み交流イベント等）が追加されたゲーム日を数える。同じゲーム日は1日。スキップ日・記録のない日は数えない。
- 初期運用では担当AIが記録を確認して数える。機械集計は必要性が確認されてから導入する。
- レビューではprovisionalの昇格・取り下げ、current/open concernsの整理、relationship_viewsの更新を行い、完了時に \`last_reviewed_game_date\` を更新する。ファイル更新時は \`updated_at\` も進める。
- 毎回プロフィールと自キャラ状態を読む。直近の日記は1〜3件、未解決の約束・イベントはinteraction_log / story_threadsの該当分を読む。古い日記はevidence_idsから必要な分だけ参照する。他キャラの状態は制作資料としてのみ扱う。

## 8. サイズ上限

- growth最大10件、current_concerns最大5件、open_concerns最大5件。
- relationship_viewsは対象キャラクター1人につき1件。
- statement / viewは各120文字以内。エピソード本文は書かず、ID参照に留める。
- 上限超過時は古いprovisionalの統合・取り下げを先に検討する。

## 9. バリデータ（4段階）

1. **段階1・構造検証（実装）**: トップレベル必須項目、項目別必須フィールド、型、許可値、日付、件数・文字数上限、evidence_idsの非空・重複、項目IDとtarget_character_idの重複を検証する。
2. **段階2・担当検証（実装）**: owner_aiとプロフィール上の現在の担当割り当てを照合する。
3. **段階3・参照検証（警告として実装）**: evidence_idsと指定されたrelated_idsを既知のdiary_index / interaction_log / private_messages / story_threadsと照合する。不在の場合は対象ファイル・JSONパス・IDを表示する警告を出すが、現段階ではCIを失敗させない。
4. **段階4・判定強化（未導入）**: 参照先ID体系・検索範囲の網羅と複数レビュー周期での安定を確認し、別途合意してから不在IDをエラー化する。

根拠が記述内容を本当に裏付けているかという意味判断は、バリデータではなく担当AIが行う。

**初期状態が未作成、ディレクトリが未作成、またはディレクトリ内にJSONがない場合も検証は成功する。** 全キャラクター分のファイル存在を必須にしない。

## 10. 初期状態の作成と導入

- 既存日記から確実に言えることだけを薄く記述し、provisional多めで開始する。根拠がない項目は追加せず、空配列でよい。
- 各担当AIが自分の担当分だけを順次作成する。他AI担当分を代作しない。全員同時に揃える必要はない。
- 初期状態作成は通常ターンと別枠。game_date、real_date、slot、物語上の出来事を進めない。
- 今回の基盤実装では、担当AI別の初期状態JSONを作成しない。Muse担当4名（student_D/E/F/G）はMuseが作成し、ChatGPT担当4名はChatGPTが別枠で作成する。

## 11. Observer Console / 公開範囲

- character_statesは制作・連続性維持用の内部資料として扱い、Observer Consoleの画面・配信アセットには含めない。
- GitHub Pagesのdist作成時に \`dist/records/character_states/\` を除外する。
- リポジトリ自体はPublicであり、mainへのコミットはGitHub上ですぐ公開される。Pages除外は秘匿・アクセス制御を意味しない。秘密情報や現実の個人情報を入れない。

## 12. 実装ファイル

- \`schemas/character_state.schema.json\`: JSON形式のスキーマ定義。
- \`scripts/character-state.js\`: 構造・担当・参照警告の検証処理。
- \`scripts/validate.js\`: 全体検証への統合。
- \`test/character-state.test.js\`: 初期状態未作成、空ディレクトリ、正常例、担当不一致、参照警告、構造違反のテスト。
- \`records/character_states/README.md\`: 保存場所・所有権・初期状態未作成の説明。

