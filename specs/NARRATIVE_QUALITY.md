# NARRATIVE QUALITY

## Purpose
作品のジャンル要素と読み物としての品質を継続的に観察し、単調化・交流不足・関係性の描写不足を早めに検出する。品質評価はキャラクターを数値で動かすための制御器ではなく、GMと担当AIが次の創作機会を検討するための診断資料である。

## Evaluation dimensions
| Dimension | Weight | Observation focus |
|---|---:|---|
| yuri | 0.30 | 女性同士の親密さ、特別な時間、憧れ、近づき方、距離感の揺れ。恋愛成立を要求しない |
| love | 0.30 | 好意の自覚・表現、片想い、照れ、すれ違い、関係性の変化。本人が確定していない感情をGMが推定しない |
| comedy | 0.10 | 性格から自然に生じる掛け合い、軽い勘違い、間、微笑ましさ。作品の主軸にしない |
| story | 0.30 | 展開の多様性、場面の具体性、声の個性、テンポ、意外性、伏線・約束の回収、読後の余韻 |

各軸を1〜5で独立評価する。1は反復・不足が明瞭、3は安定している、5は特に印象的であることを表す。重み付き合計は全体傾向の参考値にすぎず、単一スコアを目標化しない。各軸の個別評価・根拠・定性的所見を優先する。

## Observation windows
- 直近3・7・14件の「実際にプレイされたgame_date」を見る。 - 各窓は最後の3/7/14件の完了済みgame_dateそのものに固定する。どれか1日でも評価が欠ける・confidence不足ならinsufficient_dataとし、さらに古い評価で穴埋めしない。カレンダー上の空白日・スキップ日はサンプルに数えない。 `derivePlayedGameDates()`は `time_progression.progression_history` の `game_day_closed` recordと `update_history` の2日×8枠 terminal turnを突合し、完了したゲーム日だけを返す。`buildQualitySnapshot()`には必ずこの戻り値を `playedGameDates` として渡す。未指定時は評価を一件も採用しない。
- 3件未満、または3件の評価根拠の信頼度がlowの場合、介入候補を自動生成しない。
- まず3ゲーム日を短期監視の基準にする。7・14ゲーム日は長期傾向・一時的な揺れの判別に使う。
- 1日単位の静かな日を不足とはみなさない。偶然や会話の量を機械的に増やさない。

## Evidence and information boundaries
評価には、実際に確認できる `records/diary_index.json`、`records/interaction_log.json`、`records/story_threads.json`、公開済み `episodes/published/` の参照を添える。私信、既読、非公開内面返信、人格状態スナップショット、本人側relationship_views、担当AIの未確定メモを評価根拠として保存しない。リポジトリとGitHub PagesはPublicであるため、秘密・個人情報を記録しない。

評価コメントは「作品上どの描写が見えたか」を述べる。登場人物の真の気持ちや、日記に書かれていない行動を診断・補完しない。根拠参照は観察可能なシーンを指し、採点理由を簡潔に記す。

## Suggested triggers
- yuri / love / story: 直近3ゲーム日の平均が2.5以下、または前の3件から0.75以上低下した場合にwatch候補。
- comedy: 比重が小さいため、直近3ゲーム日の平均が1.75以下の場合だけwatch候補。
- confidenceが不足する場合は `insufficient_data` とし、介入しない。
- 低評価は「恋愛・百合イベントを強制する理由」ではない。提案の目的は、会話・共同体験・余韻・選択肢の幅を増やすことに限る。

## Storage
- `gm/narrative_quality/quality_state.json`: 評価履歴、現在の環境パラメータ、適用履歴。
- `gm/narrative_quality/intervention_queue.json`: 提案・承認・辞退・適用の状態。
- `gm/narrative_quality/event_catalog.json`: 結果を拘束しないイベント種別のカタログ。
- `scripts/narrative-quality.js`: 純粋な評価・提案・検証ロジック。

品質評価はGM checkpointに連動する追加監査であり、slot、game_date、cursorを進めない。shadowでは読み取り専用で、評価・提案・パラメータをGitHubへ保存しない。初期導入中は既存の評価履歴がないため、最低3ゲーム日の評価を蓄積するまでは品質不足を断定しない。
