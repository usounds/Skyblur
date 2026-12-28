---
name: update
description: モノレポ全体（ルートおよび packages/* 配下）のパッケージ更新、pnpm audit（脆弱性・deprecations）・pnpm peers check・GitHub (gh) アラートの全件対応、および lint・型チェック・ビルド・単体テスト・E2E テストの正常終了までを柔軟に管理します。パッケージ更新、脆弱性・非推奨・peer 警告修正、pnpm audit / gh アラート対応、または /update が指示されたときに使用します。
---

# Update & Security Skill

このスキルは、モノレポ全体（ルートおよび `packages/*` 配下）のパッケージ更新、脆弱性・GitHub アラートの全件対応、および各種テスト・E2E の正常終了までを、状況に応じて柔軟に実行・管理します。

> [!IMPORTANT]
> **スキル編集 vs スキル実行の判別**:
> ユーザーが「スキルを作って / 更新して / 改善して」と依頼した場合は、このドキュメント（または関連スクリプト）の編集のみを行い、パッケージ更新コマンドを実行しないでください。実際に更新・アラート対応・検証を行う依頼（例: `/update`、パッケージ更新の実行指示）を受けた場合のみ、以下のワークフローを実行してください。

## 実行方針（融通を利かせるための原則）

1. **スコープの柔軟性**:
   - 指示に応じて、モノレポ全体（ルート + `packages/*` すべて）または特定パッケージ（例: `packages/frontend`、`packages/backend`、`packages/shared`、`packages/jetstream-consumer`、ルートのみ）を対象とする。
   - `packages/*` の構成はハードコードせず、実行時に `package.json`・`pnpm-workspace.yaml`・各パッケージ配下（`package.json` / `go.mod` 等）を動的に確認する。
2. **未コミット変更の保護**:
   - 未コミットの変更があっても**自動では中断しない**。先に `git status` / `git diff --stat` で既存の差分を把握し、それを上書き・破棄せず維持したまま作業する。
   - ユーザーの明示的な指示がない限り、`git commit` や `git push` は行わない。
3. **自力復旧を優先した継続**:
   - 依存関係の更新に伴う軽微な破壊的変更（型エラー、Lint エラー、古い `pnpm-workspace.yaml` の `overrides` 残存、テスト修正、Playwright ブラウザ未導入等）で即停止せず、原因を調査してプロジェクト規約（UI・デザイン属性の維持、`any` 禁止等）の範囲内で修正し、再検証する。
   - 大きな設計変更・UI 変更が必要な場合、または認証・シークレット操作・環境制約で自力解消できない場合のみ停止してユーザーに報告する。
4. **実行環境への配慮**:
   - ネットワークやホーム設定（`~/.config/gh`、`pnpm` ストア/設定、Next.js ビルド等）へのアクセスがサンドボックスで制限される場合は、環境の実行ルールに従って必要最小限のコマンドのみ権限付きで実行する。

---

## ワークフロー

### 1. 事前確認と対象検出（自動実行）
プロジェクトルートで以下を確認し、作業範囲と現状を把握します。

1. **変更状態の記録**:
   - `git status` および `git diff --stat` を実行し、開始時点の未コミット変更を把握する（以降、既存差分は保持する）。
2. **ワークスペースとパッケージの検出**:
   - ルートの `package.json`、`pnpm-workspace.yaml`、および `packages/*` 配下を確認する。
   - 各 `packages/*` について、`package.json` の `scripts.update` 有無、テスト/ビルド/Lint スクリプト、および `go.mod`（Go パッケージ）等の有無を把握する。
3. **現状のベースライン確認（推奨）**:
   - `pnpm -r outdated`（更新候補）
   - `pnpm audit`（脆弱性）
   - `pnpm audit deprecations`（非推奨パッケージ。1件以上あると終了コード 1 になるため、新規増分の切り分けに使う）
   - `pnpm peers check`（peer dependency 不整合。1件以上あると終了コード 1 になるため、出力や `--json` で中身を確認する）

---

### 2. パッケージのアップデート（ルート / 各 `packages/*` 対応）
対象範囲に応じて、ルートおよび各 `packages/*` の更新を柔軟に組み合わせて実行します。

1. **pnpm ワークスペースの更新**:
   - **モノレポ全体を更新する場合**:
     1. 各パッケージの `update` スクリプト（`ncu` 等）をロックファイル競合を避けて順次実行する:
        - `pnpm -r --workspace-concurrency=1 run update`（ルートの `pnpm run update` が同等の場合はそちらでも可）
        - ※ `packages/shared` のように `update` スクリプトが無いパッケージがあってもエラーにしない（`pnpm -r` は未定義スクリプトをスキップする）。
     2. 続けて、ルートおよび `update` スクリプトを持たないパッケージ・推移的依存も含めて最新化するため、`pnpm update`（ルート）および `pnpm -r update` を実行する。
   - **特定パッケージのみ更新する場合**:
     - `scripts.update` が定義されている場合: `pnpm --filter <package_name> run update`（または対象ディレクトリで `pnpm run update`）
     - `scripts.update` が無い場合、またはセマンティックバージョニング範囲内の更新を行う場合: `pnpm --filter <package_name> update`
   - **ルートのみ更新する場合**:
     - ルートで `pnpm update`（必要に応じて `pnpm dlx npm-check-updates -u` + `pnpm install`）を実行する。
2. **`pnpm-workspace.yaml` と除外設定の調整**:
   - 各パッケージの `scripts.update` に含まれる意図的な除外設定（例: `frontend` の `-x typescript` による `~6.0.3` 固定。一方 `backend` は `typescript ^7.1.2` を使用しており方針が異なる点に注意）を尊重する。
   - `pnpm-lock.yaml` はルート単一管理のため、特定パッケージのみを更新した場合もワークスペース全体への影響（型・ビルド・テスト）を意識する。
   - 更新後、`pnpm -r outdated` を確認する:
     - `pnpm-workspace.yaml` の `overrides` に残った**古いピン留め**（例: `package.json` 側がより新しいのに `overrides` が古いバージョンを固定しているケース）が更新を妨げている場合は、依存元を `pnpm why <pkg>` で確認した上で古い override の削除・引き上げを行う。
     - 意図的な override（例: `get-nonce`、ESLint 10 向けプラグイン peer override、`hono@<5` 切り分け等）は互換性検証付きで維持する。
   - `minimumReleaseAge`（例: 1440 分）により直近リリースの必要なセキュリティ修正・更新がブロックされた場合は、リリース妥当性を確認した上で `minimumReleaseAgeExclude` にピン留め形式で追記するか、見送りを判断する。
3. **Go パッケージ（`packages/jetstream-consumer` 等 `go.mod` がある場合）**:
   - 対象に含まれる場合は、必要に応じて `go -C packages/<dir> list -m -u all` で更新を確認し、`go -C packages/<dir> get -u ./...` および `go -C packages/<dir> mod tidy` を実行する（更新不要・オフライン時は検証のみ実施）。
4. **Lexicon・SST 設定整合性（必要時）**:
   - `@atcute/*` 等の AT Protocol 関連パッケージを大きく更新した場合は、必要に応じて `gen-lex` の動作や生成物に問題がないか確認する。
   - `@opennextjs/aws` を更新した場合は、`packages/frontend/sst.config.ts` の `openNextVersion` 指定との整合も確認する。

---

### 3. `pnpm audit` と GitHub (`gh`) アラートの全件対応

#### 3-1. `pnpm audit` の解消
1. ルートで `pnpm audit` を実行し、モノレポ全体の脆弱性を確認する（詳細調査時は `pnpm audit --json`）。
2. 脆弱性が検出された場合、以下の順で組み合わせて**すべて解消**する:
   - `pnpm audit --fix=update` を優先して試行し、ロックファイル再解決だけで直せるものを解消する（不要な `overrides` 増加を防ぐ）。
   - 解決しないものは原因パッケージ・親パッケージの個別更新（`pnpm up <pkg>` / `pnpm --filter <scope> update <pkg>`）を試行する。
   - `pnpm why <pkg>` で依存経路を特定し、親更新で直らない推移的依存のみ `pnpm audit --fix`（`--fix=override`）または `pnpm-workspace.yaml` の `overrides` 手動調整で修正済みバージョン以上へ引き上げ、`pnpm install` を再実行する（既存のバージョン範囲分離、例: `hono@<5` 等は維持する）。
3. `pnpm audit` を再実行し、`No known vulnerabilities found` を確認する（上流パッチが存在しない開発専用・誤検知等で解消不能な場合のみ、詳細と影響範囲を明確に記録する）。

#### 3-2. 非推奨パッケージ（`deprecations`）と Peer Dependency（`peers check`）の解消
`pnpm install` 時に `deprecated` や `peer dependency has issues` の警告が出る場合、以下で検知・解消する。

1. **非推奨パッケージ対応（`pnpm audit deprecations`）**:
   - `pnpm audit deprecations`（詳細確認時は `pnpm audit deprecations --json`、影響区分確認時は `--prod` / `--dev`）を実行し、警告対象のパッケージとバージョンを確認する（検出時は終了コード 1）。
   - `pnpm why <pkg>` で依存元を特定し、以下の順で解消を試みる:
     1. 直接依存が原因なら、推奨代替または非推奨解消済みの新しい版へ更新する。
     2. 推移的依存が原因なら、親パッケージを更新して新しい依存へ切り替わるか試す（例: `node-domexception@1.0.0` のような古いポリフィルが親更新で外れるケース）。
     3. 親更新で解消せず安全に置換可能なもののみ、`pnpm-workspace.yaml` の `overrides` 調整を検討する（内部パス非互換等で安全に置き換えられない場合は、破壊的な override や削除を無理に行わず、`--prod`/`--dev` の影響区分と残留理由を完了報告に明記する）。
   - 対応後に `pnpm audit deprecations` を再実行し、`No deprecated packages found`（またはベースラインからの新規悪化なし＋残留理由の確定）を確認する。
2. **Peer Dependency 不整合対応（`pnpm peers check`）**:
   - `pnpm peers check`（詳細確認時は `pnpm peers check --json`）を実行し、未充足・競合している peer 依存を特定する（検出時は終了コード 1）。
   - 以下の順で原因を確認・解消する（同一パッケージの更新→不整合→戻しの往復は 1 サイクルまでとし、無限ループを避ける）:
     1. `pnpm-workspace.yaml` の古い `overrides` が更新を阻害して不整合を起こしていないか確認し、不要なピン留めを削除・引き上げする（例: `vite` の旧バージョン固定など）。またバージョン付き override セレクタ（例: `eslint-plugin-*@x.y.z>eslint`）がプラグイン側の更新で外れていないか確認する。
     2. 親パッケージと要求先パッケージのバージョンを、双方の互換範囲に収まるよう揃える（例: `frontend` の `typescript ~6.0.3` と `@typescript-eslint/*` の組み合わせ）。親側が未対応の先行メジャー更新で衝突する場合は、無理な `overrides` ではなく該当パッケージの更新を見送る。
     3. プラグイン側が新メジャー未宣言なだけで実行互換がある場合は、対象パッケージ限定の `overrides` と実動作検証スクリプト（例: `verify:eslint`）の両立を維持する。互換性のないバージョンを無理に override して警告だけを消してはならない。
   - `pnpm install` 後に `pnpm peers check` を再実行し、`No peer dependency issues found` を確認する。

#### 3-3. GitHub (`gh`) アラートの全件確認・対応
`gh api` を用い、デフォルトの 30 件上限で見落とさないよう**必ず `?state=open` と `--paginate` を併用**して全件を確認する。

1. **アラートと関連 PR の一括取得**:
   - **Dependabot alerts**:
     `gh api --paginate "repos/:owner/:repo/dependabot/alerts?state=open"`
   - **Code scanning (CodeQL) alerts**:
     `gh api --paginate "repos/:owner/:repo/code-scanning/alerts?state=open"`
   - **Secret scanning alerts**:
     `gh api --paginate "repos/:owner/:repo/secret-scanning/alerts?state=open"`
   - **オープンな Dependabot PR / セキュリティ PR**:
     `gh pr list --state open`
2. **種別ごとの対応**:
   - **Dependabot alerts**: 対象マニフェスト（`pnpm-lock.yaml`、`packages/*/package.json`、`packages/jetstream-consumer/go.mod`、`.github/workflows/*.yml` 等）と `first_patched_version` を確認し、パッケージ更新・`overrides`・`go get`・Actions バージョン更新等で修正済みバージョン以上へ更新する。
   - **Code scanning alerts**: 指摘ファイル・行・ルールを確認し、プロジェクト規約（既存 UI の維持、`any` 回避等）を守って修正する（現ブランチで既に解消済みの場合はその旨を確認）。
   - **Secret scanning alerts**: キーのローテーションや履歴改変は破壊的・環境依存のため自動実行せず、ただちに詳細をユーザーへ報告して対応を仰ぐ。
3. **再確認**:
   - ローカルで解消可能なすべてのアラートに対応したことを確認する（デフォルトブランチへの push / マージ後の再スキャンで GitHub 上のステータスがクローズされるものについては、ローカル修正済みである旨を明記する）。
   - 環境上 `gh` の認証やネットワークアクセスが利用できない場合は、「確認済み（0件）」と誤認させず**「未確認」と理由を明記**し、他のローカル確認を完遂する。

---

### 4. Lint・型チェック・ビルド・テスト・E2E の全件検証（正常終了まで対応）

更新およびアラート修正が完了したら、CI（`.github/workflows/ci.yml`）と同等の検証を**対象範囲および影響範囲（全体更新時はすべて）**に対して実行し、すべて正常終了させます。

#### 検証コマンド一覧（ルートから実行）
- **共通 / Shared**:
  - `pnpm peers check`
  - `pnpm --filter @skyblur/shared lint`（または全体: `pnpm lint`）
- **Backend (`packages/backend`)**:
  - `pnpm --filter skyblurapi lint`
  - `pnpm --filter skyblurapi typecheck`
  - `pnpm --filter skyblurapi test`
  - （CI 整合）`pnpm --filter skyblurapi exec wrangler deploy --env preview --minify --dry-run` および `--env production --minify --dry-run`
- **Frontend (`packages/frontend`)**:
  - `pnpm --filter skyblur verify:locales`
  - `pnpm --filter skyblur verify:eslint`（`pnpm-workspace.yaml` の ESLint プラグイン override 互換確認）
  - `pnpm --filter skyblur run lint --max-warnings 0`
  - `pnpm --filter skyblur test`
  - `NEXT_PUBLIC_BASE_URL=http://localhost:4501 NEXT_TELEMETRY_DISABLED=1 pnpm --filter skyblur build`（ローカル `.env` によるオリジン不整合を防ぐため CI と同じ環境変数を明示推奨）
  - **E2E テスト**（デフォルトで port `4501` を使用。`.env` がある環境では CI 同様に `NEXT_PUBLIC_BASE_URL=http://localhost:4501 NEXT_TELEMETRY_DISABLED=1` を付与）:
    - `pnpm --filter skyblur test:e2e`（WebKit + `e2e-screen-coverage.mjs`）
    - 全体更新時や必要に応じた追加検証（CI と同等）:
      - `pnpm --filter skyblur test:e2e:smoke`
      - `pnpm --filter skyblur test:e2e:mobile`（または全ブラウザ網羅時は `test:e2e:all`）
- **Go Consumer (`packages/jetstream-consumer`)**:
  - `go -C packages/jetstream-consumer vet ./...`
  - `go -C packages/jetstream-consumer test ./...`

#### 失敗時の柔軟な対処
- Lint・型・テスト・ビルドエラーが発生した場合、即座に諦めずエラー内容を確認し、API 変更への追従、`verify:eslint` を満たす `overrides` 調整、Playwright ブラウザ未導入時の `pnpm --filter skyblur exec playwright install webkit chromium` 等で解決してから再実行する。
- UI/デザインの変更や仕様判断を伴う修正が必要な場合のみ、変更前にユーザーへ確認する。

---

### 5. 完了報告
すべての処理が正常終了した後、以下を簡潔に報告します。
- 更新されたパッケージ・ファイルの一覧（`git diff --stat` や各マニフェストの変更点、見送った更新とその理由）
- `pnpm audit`・`pnpm audit deprecations`・`pnpm peers check` および `gh` 各アラート（Dependabot / Code Scanning / Secret Scanning / Open PR）の確認・対応結果
- 実行したすべての検証（lint / typecheck / build / unit test / E2E / go test 等）の結果と正常終了した範囲
