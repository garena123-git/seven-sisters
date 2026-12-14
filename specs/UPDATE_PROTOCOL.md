# UPDATE PROTOCOL

## 1. Read
最新main、共通ルール、現在の状態、担当キャラクター、関連する直近記録を読む。

## 2. Validate turn
ターンID、担当者、ゲーム内日付、未確定状態を確認する。既に確定済みなら重複実行しない。

## 3. Reconstruct past (optional)
前回担当日以降などの未記録期間について、自然で矛盾しない日常を追加できる。必須ではない。

## 4. Validate retroactive entries
授業・休日・場所・既存イベント・目撃者・知識境界・他キャラ記録を確認する。矛盾があれば修正または破棄する。

## 5. Current-day action
現在の日付の行動を作成する。担当キャラクターの内面と意思決定を更新する。

## 6. Record
学校日誌、個人日記、関係性、story threads、更新履歴を必要に応じて更新する。

## 7. Validate whole change
JSON構文、ID、日付、担当権限、重複、時系列、関係性の根拠、記録参照を検証する。実装済みの基本検証は \`node scripts/validate.js\` で実行する。

## 8. Commit transaction
検証成功後にコミットする。コミット成功を確認した後にのみ \`current_game_date\` と \`next_slot_index\` を進める。

## Failure
失敗時はゲーム内日付を進めない。同じターンIDを維持し、最新mainを取得して安全に再試行する。途中生成の未確定ファイルを正史として扱わない。
