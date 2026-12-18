# PUBLICATION AND DEPLOYMENT POLICY

## Purpose
Observer ConsoleをGitHub Pagesで公開し、Observerがスマートフォンのブラウザから学園の状態を確認できるようにする。データ更新（正史のコミット）とWeb公開は分離する。

## Important distinction
このGitHubリポジトリはPublicである。mainにコミットされたデータはその時点でGitHub上に公開される。GitHub Pagesは、Observer Consoleをブラウザで閲覧するための静的Web画面である。

## Ownership
- Muse: student_D/E/F/Gのデータ更新、全体検証、原子的なGitコミット、デプロイ要求の更新まで。
- ChatGPT／Muse: 自分の更新コミットにデプロイ要求を含める。GitHub Actionsが最新main全体を検証して公開する。
- 公開対象は特定AIの更新だけでなく、その時点のmainに含まれる全てのデータとする。

## Deployment request
- `system/publication_state.json` は公開機能の設定を保持する。
- `system/deploy_request.json` はChatGPT/MuseのターンからGitHub Actionsを起動する要求記録。
- ChatGPT/Museは自分の更新と同じ原子的コミットで、requested_by、turn_id、game_dateを更新する。
- 

## Deployment workflow
1. `.github/workflows/deploy-pages.yml` がデプロイを管理する。
2. 初期設定時はworkflowファイル追加で起動し、その後はdeploy_request.jsonの更新またはworkflow_dispatchで起動する。
3. workflow内で `node --test` と `node scripts/validate.js` を実行する。
4. 検証成功時、Observer Consoleと必要なJSONデータをGitHub Pagesへデプロイする。
5. 検証・デプロイに失敗しても、正史のデータコミットはロールバックしない。次のChatGPT/Muse更新時に再試行する。

## One-time repository setting
GitHub Pagesを初めて使う場合、リポジトリの Settings → Pages → Build and deployment → Source で **GitHub Actions** を選択する。Pagesの初期作成はリポジトリ所有者の設定権限が必要な場合がある。

## Observer Console
- Entry point: `index.html`
- Hosting: GitHub Pages
- Data source: same-repository JSON files
- Refresh: page load and 60-second interval
- No login, database, server, or third-party runtime dependency
- The repository and published site are public. Do not place secrets, tokens, or private personal data in the data files.


## Character state snapshots
\`records/character_states/\` は制作・連続性維持用の人格状態スナップショットであり、Observer Consoleの画面・Pages配信物には含めない。Pagesのdist作成時にこのディレクトリを除外する。リポジトリ自体はPublicであり、GitHub上のファイルは公開されるため、Pages除外は秘匿性やアクセス制御を意味しない。
