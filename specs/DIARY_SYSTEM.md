# DIARY SYSTEM

## Purpose
Observer Consoleの「記録室」から、作中の日常記録と複数AIによる更新履歴を読み返せるようにする。

## Record categories
1. 学園日誌（school_diaries）: 作中で確認された客観的な出来事。推測やメタ情報を混ぜない。
2. 個人日記（character_diaries）: キャラクター本人の主観、感情、記憶。そのキャラクターの担当AIだけが作成・更新できる。
3. AI更新日誌（ai_update_diaries）: 更新を担当したAIが、今回の更新をメタ視点で振り返る記録。キャラクター本人の発言・日記とは明確に分離する。

## AI update diary
各キャラクター更新のコミットに、対応するAI更新日誌を必ず1件追加する。記録する内容:
- real_date, game_date, turn_id, owner_ai, character_id
- title: 今回の更新を端的に表す見出し
- summary: 今回何を更新したか
- character_focus: 担当キャラクターの今回の行動・描写の方向性（高レベルの説明）
- key_developments: 今回確定した出来事や変化
- continuity_notes: 継続性のために確認・維持した事項
- handoff_notes: 次の担当AI/GMに引き継ぎたい事実や注意点
- open_threads: 未解決の話題や今後の観察点
- created_at: 記録作成時刻または日付

AI更新日誌は制作過程の要約であり、キャラクター世界内の記録ではない。キャラクターに読ませたり、作中の知識として扱ったりしない。内部の逐語的な思考過程を記録する必要はなく、判断の結果・根拠の要約・実施内容・引継ぎ事項を簡潔に記す。

## Storage and append-only policy
records/diary_index.json is the Observer Console read model. Each update appends entries to the appropriate arrays. Do not overwrite or delete confirmed entries. Use unique entry_id values. The full text is stored in each entry so the static site can read one JSON file without a server-side directory listing.

## Visibility
The repository and site are public. Do not include secrets, private user information, or sensitive personal data. AI update diary entries should be concise and suitable for public project documentation.
