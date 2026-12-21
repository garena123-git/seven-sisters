# GM NARRATIVE INTERVENTION RULES

## Purpose
GMは物語を代筆するのではなく、キャラクターが自分の意思で交流できる環境・機会・話題を整える。介入は観察結果と根拠に基づき、必要最小限にする。

## Intervention ladder
1. **Observe**: 変化を記録せず、状況を継続観察する。
2. **Ambient opportunity**: 共同作業、季節の展示、図書室の特集、寮ラウンジの催しなど、参加を強制しない自然な接点を環境に用意する。
3. **Episode pitch**: 会話劇の題材・場所・外的なきっかけを起案AIに提案する。誰が参加するか、何を話すか、どう感じるかは指定しない。
4. **Major story opportunity**: 大きな転機につながり得る条件は候補として提示し、既存の約束・連続性・ユーザー方針と照合してから慎重に扱う。告白、交際、拒絶、和解などの結果をGMが決めてはならない。

## Allowed adjustable parameters
- `shared_opportunity_level`: 0〜2。複数キャラクターが自然に関われる環境機会の供給密度。
- `episode_pitch_cadence`: low / normal / high。起案AIに提示する会話劇の題材提案頻度。
- `group_scene_variety`: low / normal / high。二人・少人数・グループの環境機会の種類の幅。

これらはGMが管理する環境・提案の設定である。パラメータを変更しても、キャラクターの参加・台詞・内面・恋愛感情・好感度・relationship_views・人格状態は変化しない。

## Proposal and application
- すべての調整は根拠付きの提案として作る。提案は `proposal_only` とし、評価履歴・根拠・目的・変更候補を記録する。
- GMが提案を承認または辞退する。shadow modeでは提案の採点・登録・承認・適用を含むGitHub書込みを一切行わない。
- 承認済みパラメータの適用は、`gm/operations_state.json` がactiveであり、GM Operationsの正式な手順が許可した場合だけ行う。適用はGM管理ファイルに限定し、対象パラメータと履歴を同じ原子的コミットに含める。
- 1つのgame_dateに重複した同種介入を重ねない。既に使えるイベント・約束・場所がある場合は新しいイベントを増やす前に既存の機会を活用する。
- 不確かな天候・外部条件・キャラクターの所在や参加意思を確定扱いしない。

## Prohibited actions
- 恋愛感情、好意、嫉妬、親密度、関係性の数値や本人側relationship_viewsを直接変更する。
- キャラクターの内面、台詞、行動、参加、同意、約束、既読、私信、個人日記、人格状態をGMが作成・変更する。
- 作品のスコアを上げるために同じペアやイベント形式を繰り返す。
- 百合・ラブ・コメディの評価をキャラクターの義務やノルマにする。

詳細な採点窓と評価根拠は `specs/NARRATIVE_QUALITY.md` を参照する。
