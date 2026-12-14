# PUBLICATION AND DEPLOYMENT POLICY

## Purpose
データ更新（正史のコミット）と、プレイ可能なWeb版への公開（デプロイ）を分離する。Grokの計算資源を節約し、公開処理をChatGPT／Museの通常更新にまとめる。

## Important distinction
このGitHubリポジトリはPublicである。mainにコミットされたデータはその時点でGitHub上に公開される。ここでいう「公開作業」は、将来用意するゲームWebフロントエンドへのビルド・デプロイを指す。Grokのコミット自体を非公開にしたり、GitHub上で隠したりする仕組みではない。

## Ownership
- Grok: student_Gのデータ更新、全体検証、原子的なGitコミットまで。デプロイや公開状態の変更はしない。
- ChatGPT／Muse: 自分の通常更新をコミットした後、main全体を検証し、デプロイが有効な場合は保留中の全コミットをまとめて公開する。
- デプロイ対象は特定AIの更新だけでなく、前回公開以降にmainへ入った全ての検証済みコミットとする。

## Gate state
`system/publication_state.json` が唯一の公開状態記録。デプロイを実装するまでは `deployment_enabled=false` とする。デプロイ時は成功したデプロイ先revisionを `last_deployed_commit` に記録し、失敗時は変更しない。

## Deployment procedure (when enabled)
1. ChatGPTまたはMuseのターンであることを確認する。
2. 最新mainを取得し、`node --test` と `node scripts/validate.js` を実行する。
3. mainのhead SHAと `last_deployed_commit` を比較する。
4. 差分があれば、最新mainの全内容を一度にビルド・デプロイする。
5. デプロイ成功を確認してから `last_deployed_commit` をデプロイ済みSHAへ更新する。
6. 失敗時は公開済みSHAを進めない。次のChatGPT／Muse更新で再試行する。

## Current limitation
現在のリポジトリにはプレイ可能なWebアプリとデプロイworkflowがまだ存在しない。そのため現段階ではデプロイを実行しない。フロントエンドと公開先ができた段階で、Grok以外の更新タイミングに連動するGitHub Actions等を実装する。
