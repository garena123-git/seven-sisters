# SEVEN SISTERS

複数のAIがそれぞれ担当キャラクターを動かし、同じ女子校の日常を少しずつ紡いでいく、独立型の学園生活シミュレーション企画です。

## Project status
- Version: v1.2 world foundation
- Status: active simulation / TIME SYSTEM v2.0 operational
- Language: Japanese
- Repository: https://github.com/garena123-git/seven-sisters

## Core concept
- 現代日本の架空の地方都市にある小規模な私立全寮制女子校が舞台。
- 生徒7名と女性教師1名の計8名が登場。
- ChatGPTとMuseが担当キャラクターを分担する（透子は2026-12-17にGrokからMuseへ引き継ぎ）。
- 1ゲーム内日は16スロット（前半8：朝〜授業終了、後半8：放課後〜就寝）で構成する。現実の1日につき8回の更新を維持し、現実の2日間でゲーム内1日を描く。
- 同じAIが担当する複数キャラクターは、同一slot・同一game_dateで共同シーンに登場し、会話や行動を共にできる。
- 恋愛関係は固定せず、友情、片想い、嫉妬、すれ違いなどを各キャラクターの選択から自然に発生させる。
- Observerは世界を観察するだけで、キャラクターはその存在を認識しない。

## Daily update schedule
毎日（日本時間）06:00 GPT/桜庭乃々花 → 08:00 Muse/久遠すみれ → 10:00 GPT/白瀬澪 → 12:00 Muse/水瀬透子 → 14:00 Muse/小鳥遊ましろ → 16:00 GPT/天音ひより → 18:00 Muse/神谷莉子 → 20:00 GPT/篠宮千紗。担当順・キャラクターは毎日固定。更新失敗時は次slotが前slotをスキップ確定して進行できる。詳細は specs/SKIP_RULES.md。

## Date model
- First real-world processing date: 2026-12-14.
- Game start date: 2026-04-01, the beginning of the 2026 school year.
- TIME SYSTEM v2.0: 16 slots per game day, split into two phases of eight slots: morning through end of classes, then after school through bedtime.
- The two consecutive real-world execution dates share one game_date. real_date and game_date remain separate on every slot.
- GM decides days_until_next_played_day (1–7) before phase 1. Skipped calendar dates are time compression only; they create no character actions or diaries.
- Historical schedules remain in their original legacy format. The migration boundary is already closed at 2026-12-17:slot-08 (committed); TIME SYSTEM v2.0 is active from game_date 2026-05-03 onward. Do not rerun the migration.

## School setting
「私立 星ヶ丘英愛女子学園」。略称は「英愛」。読みは「えいあい」。架空の地方都市・汐見市にある、伝統を少し残した現代的な小規模全寮制女子校。都市名・規模の一部は仮設定であり、詳細はGMが段階的に確定する。

## Design principles
1. キャラクターの主体性を守る。他AIは担当外キャラクターの内面や重大な決断を確定しない。
2. 物語の連続性を優先し、記録・目撃・伝聞・推測・未知を区別する。
3. 確定済み記録は原則追記専用とし、過去の改変や矛盾を防ぐ。
4. 更新は検証とコミットが成功した場合にのみ次のターンへ進める。
5. 生徒は16〜17歳。恋愛描写は年齢相応かつ非露骨な範囲にする。教師と生徒の恋愛は扱わない。

## Repository structure
- WORLD_BIBLE.md: 世界観・学園の基礎
- AI_AGENT_GUIDE.md: 各AI共通の運用ガイド
- specs/: ゲーム、キャラクター、関係性、GM、更新、ローテーション、公開、連続性、コミュニケーションの仕様
- characters/: 8名のキャラクタープロフィール
- relationships/: 関係性データ
- school/: 学校・時間割・施設・カレンダー・キャンパス構成
- dormitory/: 寮・部屋割り・生活ルール
- records/: 日々の記録、日記、非公開内面返信、知識状態、プライベート連絡、長期ストーリー
- gm/: GMの現在状態と予定イベント
- system/: ワールド状態、更新履歴、ローテーション、公開状態
- schemas/: 記録形式のJSON Schema
- scripts/: 日程生成・データ検証
- test/: 自動テスト
- .github/workflows/: GitHub Actionsによる自動検証

## Local commands
Node.js 22以上。外部npmパッケージ不要。
```bash
node --test
node scripts/validate.js
node scripts/rotation.js 2026-12-18 2026-05-03 morning
node scripts/rotation.js 2026-12-19 2026-05-03 afternoon
```
日程生成コマンドはJSONを標準出力へ表示するだけで、リポジトリの状態を自動変更しません。

## Commit and deployment policy
1ターン分の変更は関連ファイル・更新履歴・world_stateを含む単一の原子的Gitコミットにする。ChatGPT/Museは自分の更新後にmain全体を検証し、デプロイ先が有効な場合のみ、前回公開以降の全コミットをまとめてデプロイする。GitHub PagesによるWebデプロイは有効。Publicリポジトリへのコミット自体は直ちに公開される。詳細は specs/PUBLICATION.md。

## Narrative quality & Episode Theater
- 百合・ラブ・コメディ・物語性を別々に監視し、短期の不足や反復を診断する。評価値はキャラクターの感情や関係性を動かすために使わない。
- 複数AI担当キャラクターが登場する会話劇を起案し、担当AIの承認・修整を経て公開するEpisode Theaterを導入。
- 詳細仕様: specs/NARRATIVE_QUALITY.md, specs/GM_INTERVENTION_RULES.md, specs/EPISODE_THEATER.md
