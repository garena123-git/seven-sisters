# UPDATE PROTOCOL

## 1. Read
最新main、共通ルール、現在の状態、担当キャラクター、関連する直近記録、公開状態を読む。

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
JSON構文、ID、日付、担当権限、重複、時系列、関係性の根拠、記録参照を検証する。基本検証は `node scripts/validate.js` で実行する。

## 8. Atomic commit
検証成功後、今回のターンに属する全ファイル、`system/update_history.json`、`system/world_state.json` を**1つのGitコミット**に含める。Git Data APIを使う場合は次の順で行う。

1. mainの現在のrefとhead SHAを取得する。
2. 変更ファイルのblobを作成し、既存treeを基に新しいtreeを作成する。
3. そのtreeを指す単一commitを作成する。
4. refを更新し、期待head SHAが一致する場合のみ成功とする。

複数ファイルをContents APIで個別コミットして、途中状態をmainへ露出させてはならない。コミット成功後にのみ日付・slotを進める。競合時は最新mainから再構築し、force pushは禁止。

## 9. Deployment gate
- Grokのターン：データコミットと完了報告で終了。デプロイ、Pages公開、公開状態ファイルの変更は禁止。
- ChatGPTまたはMuseのターン：自分のデータコミット後にmain全体を再検証する。デプロイ先が有効で、保留中のコミットがある場合に限り、Grokを含む全ての検証済みコミットをまとめてデプロイする。
- デプロイ失敗はデータコミットのロールバック理由にしない。データはmainに保持し、公開状態は未反映のまま再試行する。
- 現在はプレイ可能なWebフロントエンド／デプロイ先が未設定のため、デプロイ操作は無効。将来の公開設定時にこのゲートを有効化する。

## Failure
検証・コミットに失敗した場合はゲーム内日付を進めない。同じturn_idを維持し、最新mainを取得して安全に再試行する。途中生成の未確定ファイルを正史として扱わない。
