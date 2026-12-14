# SEVEN SISTERS

複数のAIがそれぞれ担当キャラクターを動かし、同じ女子校の日常を少しずつ紡いでいく、独立型の学園生活シミュレーション企画です。

## Project status

- Version: v1.1 development foundation
- Status: initial setup / rotation and validation tooling
- Language: Japanese
- Repository: https://github.com/garena123-git/seven-sisters

## Core concept

- 現代日本の小規模な女子校・学生寮が舞台。
- 生徒7名と女性教師1名の計8名が登場。
- ChatGPT、Muse、Grokが担当キャラクターを分担する。
- 1回の更新でゲーム内時間が1日進む。現実の1日につき8回の更新を行う。
- 恋愛関係は固定せず、友情、片想い、嫉妬、すれ違いなどを各キャラクターの選択から自然に発生させる。
- Observerは世界を観察するだけで、キャラクターはその存在を認識しない。

## Design principles

1. キャラクターの主体性を守る。他AIは担当外キャラクターの内面や重大な決断を確定しない。
2. 物語の連続性を優先し、記録・目撃・伝聞・推測・未知を区別する。
3. 確定済み記録は原則追記専用とし、過去の改変や矛盾を防ぐ。
4. 更新は検証とコミットが成功した場合にのみ次のターンへ進める。
5. 生徒は16〜17歳。恋愛描写は年齢相応かつ非露骨な範囲にする。教師と生徒の恋愛は扱わない。

## Repository structure

- \`WORLD_BIBLE.md\`: 世界観の基礎
- \`AI_AGENT_GUIDE.md\`: 各AI共通の運用ガイド
- \`specs/\`: ゲーム、キャラクター、関係性、GM、更新、ローテーションの仕様
- \`characters/\`: 8名のキャラクタープロフィール
- \`relationships/\`: 関係性データ
- \`school/\`: 学校・時間割・施設・カレンダー
- \`dormitory/\`: 寮・部屋割り・生活ルール
- \`records/\`: 日々の記録、日記、知識状態、長期ストーリー
- \`gm/\`: GMの現在状態と予定イベント
- \`system/\`: ワールド状態、更新履歴、ローテーション
- \`schemas/\`: 記録形式のJSON Schema
- \`scripts/\`: 日程生成・データ検証
- \`test/\`: 自動テスト
- \`.github/workflows/\`: GitHub Actionsによる自動検証

## Local commands

Node.js 22以上を使用します。外部npmパッケージは不要です。

\`\`\`bash
# 90日分の条件を含むローテーション生成テスト
node --test

# リポジトリ内JSON・人物・寮・関係性・保存済み日程を検証
node scripts/validate.js

# 日付と前日最終担当AIを指定して日程を生成
node scripts/rotation.js 2026-12-14 Grok
\`\`\`

日程生成コマンドはJSONを標準出力へ表示するだけで、リポジトリの状態を自動変更しません。生成した日程は内容を確認してから \`system/rotation_schedule.json\` に保存してください。

## Commit and deployment policy\n\n- 1ターン分の変更は、関連ファイル・更新履歴・world_stateを含む単一の原子的Gitコミットにする。\n- Grokは検証とデータコミットまで。Web版へのデプロイは行わない。\n- ChatGPT／Museは自分の更新後にmain全体を検証し、デプロイ先が有効な場合に限り、前回公開以降の全コミットをまとめてデプロイする。\n- 現時点ではWebアプリ／デプロイ先が未設定のため、デプロイは無効。\n- 注意：Publicリポジトリへのコミット自体は直ちにGitHub上で公開される。「デプロイ延期」はゲームWeb版への反映を延期する意味であり、GitHub上のソースやデータを隠すものではない。\n- 詳細は `specs/PUBLICATION.md` を参照。\n\n## Safety and privacy

このリポジトリはPublicです。創作設定・架空の記録のみを保存してください。APIキー、アクセストークン、個人情報、外部サービスの認証情報は絶対にコミットしないでください。
