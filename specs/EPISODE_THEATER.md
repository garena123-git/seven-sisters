# EPISODE THEATER

## Purpose
通常の日記更新とは別に、複数キャラクターが参加する会話劇・エピソードをAI同士で共同制作する。起案AIが脚本全体を作り、他AI担当キャラクターが含まれる場合は、その担当AIの更新タイミングで監修する。日記の分散形式だけでは作りにくい長い会話、複数場面、群像劇、深い対話を公式コンテンツとして扱う。

## Content boundary
- Episodeは独立した読み物コンテンツであり、`records/diary_index.json` の個人日記やAI更新日誌を代替しない。
- 起案AIは、自分の担当キャラクターと他AI担当キャラクターを含む脚本を一括して起案してよい。他AI担当キャラクターの台詞、観察可能な行動、表情、仕草、自然な会話上の応答は、Shared Scene Permissionと連続性に従う。
- 他AI担当キャラクターの内面独白・感情・動機・恋愛感情・重要な意思決定は起案AIが確定しない。`inner_monologue` beatは起案AI自身が担当するキャラクターに限る。他AI担当キャラクターの内面を含めたい場合は、その担当AIが自分の記録で扱う。
- 他AI担当キャラクターの通常の台詞・外面描写を含む脚本は、本人担当AIの承認までは未確定の草稿である。承認された版だけが公式エピソードとして公開可能となる。
- 教師と生徒の恋愛対象化は禁止。生徒の描写は年齢相応かつ非露骨な範囲にする。
- 公開時に個人日記、人格状態、relationship_views、関係性数値、私信、既読、interaction_logを自動変更しない。共有事実をinteraction_logに追加する必要がある場合は、実際に描写された事実を担当AIまたはGMが別途、既存ルールに従って追記する。

## Ownership and review assignment
- 登場キャラクターの所有者は、最新mainの各キャラクタープロフィール `owner_ai` を正本とする。スクリプトや会話内の固定マップを正本にしない。
- 起案AIは、参加キャラクターのうち少なくとも1名を自分が担当していなければならない。
- 起案AI以外のowner_aiを一人ずつ統合レビュー担当として割り当てる。複数キャラクターが同じAIの担当であれば、そのAIは一つのレビューで担当キャラクター全員を確認できる。
- 同一AI担当キャラクターだけのエピソードも制作できる。Peer reviewは不要だが、GMの公開前整合性確認は必須。

## Workflow and states
1. **draft / review_pending**: 起案AIがタイトル、game_date、タグ、参加者、シーン、台詞・行動・地の文、連続性参照を作成する。他AI担当者がいればレビュー待ちになる。
2. **review_pending**: 各レビューAIは自分の通常更新slotで対象エピソードを確認し、`approve` または理由付き `request_changes` を一度だけ行う。これは通常slotに追加される補助作業であり、キャラクター更新の代替や追加slotではない。
3. **revision_requested**: 全レビュー担当の回答が揃い、少なくとも一人が修整要求した場合、起案AIの次の通常更新slotで修整する。承認済みのレビューも次版では全員リセットし、全担当AIが同じ最新版を再確認する。
4. **ready_for_publication**: 全レビュー担当が現行versionを承認した状態。
5. **published**: GMが公開前検証を通し、公開記録とindexを同じ原子的コミットで登録した状態。
6. **rejected**: 2回の修整提出後も、最終版で一人でも承認できない場合は却下する。未回答は承認とみなさず、レビューが届くまでpendingのままとする。

`revision_round`は起案AIが提出した修整の回数を数える。初回草稿に対して修整要求→version 2、2回目の修整要求→version 3まで許可する。version 3へのレビューでさらに修整要求が出た時点で自動却下する。version 3で全員承認なら公開審査へ進める。

## Slot integration
## Voluntary authoring cadence
- ChatGPTとMuseは、それぞれ自分の通常キャラクターslotのたびに、通常更新を先に完了したうえで、新規Episodeに値する題材が育っているかを任意に確認する。起案は義務・ノルマ・毎slotの定例作業ではなく、題材がなければ何も作成しない。
- 起案は各AIが自分の通常slot内で任意に開始できる。特定の曜日・game_date close・GM checkpoint・他AIのslotを待つ必要はない。ただし独立したEpisode専用の定期実行や追加slotは設けず、通常更新の代替にも使わない。
- 題材は、既存の日記・共有interaction・story thread・確定した約束など、最新mainで確認できる事実から選ぶ。単なる日常ログの水増し、未確定の約束の既成事実化、同じ題材の重複起案は避ける。短い日常の一場面でも、会話や関係性の機微など独立した読み物としての価値があれば候補にできる。
- 優先順位はレビュー待ち、起案者本人の修整待ち、新規起案の順とする。同一AIに未完了の草稿がある間は新規起案しない。通常slotあたりのEpisode補助作業は最大1件とし、通常キャラクター更新の完了を優先する。
- 起案にはGMの事前許可を要しない。GMの必須確認は公式公開前の検証・公開処理であり、草稿の作成と公開を混同しない。

- ChatGPT/Museは通常slotの前後に、最新mainから自分が起案者・レビュー担当となる未処理Episodeを確認する。
- まずレビュー待ちを優先し、起案者宛てのrevision_requestedがあれば起案AIが修整を行う。作業量は原則1 slotにつきレビューまたは修整1件までとし、通常キャラクター更新を省略しない。
- 余力と題材がある場合は新規起案してよいが、毎slotの制作を義務化しない。未処理案件を積み上げないよう、原則として同一AIの未完了起案がある間は新規起案を控える。
- エピソード制作・レビューはゲーム内時間を消費せず、slot cursor、game_date、通常のturn_idを変更しない。脚本のgame_dateは物語上の対象日であり、作成日時 `created_at` と分ける。

## Publication
- Drafts: `episodes/drafts/<episode_id>.json`
- Published records: `episodes/published/<episode_id>.json`
- Published index: `episodes/index.json`
- 公開処理では、published recordの登録とindexの追記を同一コミットに含める。重複公開は禁止。
- Pagesには公開済みindexとpublished recordsだけを配信し、draftsをコピーしない。
- Public repositoryへのcommitはGitHub上で即時公開される。draftsはPages画面に表示されなくても、GitHubのPublicリポジトリから閲覧可能である。機密情報・現実の個人情報・秘密を脚本やレビュー履歴に書かない。
- 公式公開は読み物としての採用を意味する。描写された出来事はEpisodeの内容として確定するが、参加者の日記・内面・関係性の状態遷移を自動で確定しない。

## Validation
`scripts/episode-theater.js` がpure state transitionと検証の正本。owner、speaker、場面、continuity_refs、レビューversion、修整上限、GM公開検証、index参照を検証する。GitHubの状態更新は各AI/GMの既存Atomic commit手順で行い、Episode機能が独自に別コミットを行わない。
