# 担当AI誤称の調査・訂正記録（2026-12-23）

## 背景
Muse（担当AI識別子 `Muse`）が、自身を「Claude」と誤って記録していた箇所が過去記録に残っていた。がれなの確認（2026-12-23）により、このプロジェクトの参加AIはChatGPTとMuseであり、Claudeは一度も参加していない。したがって過去記録のClaude表記は原則すべてMuseの誤称として扱い、記録ごとの根拠で確認した。

## 調査範囲
リポジトリ全体（ブランチ `ss-first-implementation`、訂正前head `b6a1111`）を `Claude`（大文字小文字不問）および「クロード」で検索した。出現は2ファイル・18行・19箇所のみ：
- `gm/current_state.json`：6行・7箇所
- `records/diary_index.json`：12行・12箇所

`AI_AGENT_GUIDE.md`、rotation_schedule、update_history、個人日記本文、owner_ai等の識別子フィールドには出現なし（owner_aiの値はChatGPT / Muse / Grokのみ）。

## 分類結果
- A（Muse実行なのにClaudeと記録）→ Museへ訂正：19箇所
- B（実際にClaudeが実行と確認できる）→ 維持：0箇所
- C（実行主体を特定できない）→ 要確認：0箇所

## A判定の根拠（記録ごと）
1. 透子担当引き継ぎ（2026-12-17、Grokからの引き継ぎ）に関する5箇所
   （gm/current_state.json 2箇所、diary_index.json の `diary-student_G-2026-04-28-01` note 1箇所、`ai-update-2026-12-17-slot-04` 2箇所）：
   同じAI更新日誌エントリの `owner_ai` は `Muse`、summaryにも「新担当（Muse）が追記」と明記。AI_AGENT_GUIDEのslot表でも透子担当はMuse（2026-12-17に透子をGrokから引き継ぎ）。引き継ぎ先はMuseであり、Claude表記は誤称。
2. skip確定者に関する12箇所
   （gm/current_state.json 4箇所、diary_index.json の `ai-update-2026-12-17-slot-06-skip` / `ai-update-2026-12-20-slot-03-skip` / `ai-update-2026-12-21-slot-06-skip` / `ai-update-2026-12-23-slot-03-skip` 各2箇所）：
   各AI更新日誌エントリの `owner_ai` は `Muse`。gm側の同一文にも「次slot-04はMuse担当の水瀬透子」等とあり、確定者は次枠担当のMuse。Claude表記は誤称。
3. 次枠担当の言及1箇所（diary_index.json `ai-update-2026-12-21-slot-04` handoff_notes「次slot-05はMuse担当の小鳥遊ましろ」）：
   slot-05担当はrotation上Muse（AI_AGENT_GUIDE slot表）。誤称。
4. 表記自体への言及1箇所（gm/current_state.json 運用同期確認「過去のGrok／Claude表記は当時の担当履歴としてのみ扱う」）：
   担当履歴ではなく誤称だったため、「過去記録中の担当AI誤称は2026-12-23に訂正済み（本ドキュメント）」へ書き換えた。Grok表記（実際に担当していた時期の記録）は当時の担当履歴として維持する。

## 訂正内容
- 上記19箇所のうち18箇所は、対象フレーズ単位でClaude→Museに置換（単純全置換ではない）。
- 1箇所（上記4）は訂正済みである旨の文へ書き換え。
- 物語内容・キャラクターの行動・日付・イベントID・関係性情報・owner_ai等の識別子は変更していない。
- Gitの過去コミット履歴は書き換えていない。本訂正は通常の追加コミットで行い、SS-first実装修正とは別コミットに分離した。

## 訂正対象外
- Grok表記：実際に担当していた時期の記録であり、owner_ai: Grok等は当時の担当履歴として維持。
- 本ドキュメント内の「Claude」言及：誤称の訂正記録として意図的に残す。
- Git過去コミットのメッセージ・内容：履歴として維持（書き換えない）。
