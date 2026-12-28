---
name: gemini
description: Skyblur の開発・検証・変更時に適用するプロジェクト共通ガイドライン。
---

# Skyblur 開発ガイドライン

## プロジェクト概要
Skyblur は Bluesky（AT Protocol）向けの伏字投稿・閲覧制限付き投稿サービスです。pnpm ワークスペースで管理するモノレポです。

## 技術スタックとディレクトリ構造
- `packages/frontend/` (`skyblur`): Next.js（App Router）、React、Mantine、Zustand、Vitest、Playwright。SST / AWS 上で稼働。
- `packages/backend/` (`skyblurapi`): Hono、Cloudflare Workers、Durable Objects、Vitest。XRPC API と投稿データの管理。
- `packages/shared/` (`@skyblur/shared`): フロントエンド・バックエンドで共有する TypeScript コード。
- `packages/jetstream-consumer/`: Go、Fly.io。Jetstream のイベントをバックエンドに同期するワーカー。
- `lexicon/`: AT Protocol のカスタムレキシコン定義。

詳細な構成はリポジトリルートの `README.md`、実行可能なコマンドは各 `package.json`、検証手順は `.github/workflows/ci.yml` を参照してください。

## 開発ルールと規約

### 1. パッケージ管理
- 必ず `pnpm` を使用してください。
- 依存関係の追加は、対象パッケージのディレクトリまたはルートの `rtk pnpm --filter <package> add` で行い、ルートの共通ロックファイルを更新してください。

### 2. コマンド実行ルール
- ターミナルでコマンド（`pnpm`, `git`, `wrangler` など）を実行する際は、常に [RTK スキル](../rtk/SKILL.md) の指示に従い、`rtk` をプレフィックスとして付与してください（例：`rtk pnpm install`）。
- **実行ディレクトリ**: ルートから全体を検証するか、`rtk pnpm --filter skyblur` / `rtk pnpm --filter skyblurapi` または対象パッケージのディレクトリで実行してください。
- **型チェック・ビルド**:
  - `rtk pnpm --filter skyblurapi run typecheck` (`tsc --noEmit`)。
  - `rtk pnpm --filter skyblur run build`（Next.js）。必ず権限付きで実行してください。
- **Lint**: ルートの `rtk pnpm lint` で Frontend の ESLint、Backend と共有パッケージの Oxlint を検証します。Frontend のプラグイン互換性は `rtk pnpm --filter skyblur verify:eslint` で確認します。
- **共通コード同期（DRY）**:
  - `packages/shared/` を共有モジュールの単一情報源とし、`@skyblur/shared` のワークスペース依存関係を通じて直接 import します。

### 3. AT Protocol / Lexicon
- `uk.skyblur.*` 名前空間のレキシコンを尊重してください。
- レキシコンの変更は `lexicon/` ディレクトリで行い、`rtk pnpm gen-lex` で型定義を再生成してください。

### 4. テスト方針
- TypeScript のユニットテストには Vitest、フロントエンドの E2E テストには Playwright を使用しています。
- 新機能やバグ修正の際は、既存のテスト配置に従って対応するテストを追加または更新してください。
- ユニットテスト: `rtk pnpm test`。
- フロントエンド E2E: `rtk pnpm --filter skyblur run test:e2e`、`rtk pnpm --filter skyblur run test:e2e:smoke`、`rtk pnpm --filter skyblur run test:e2e:mobile`。
- 翻訳・ESLint 互換性: `rtk pnpm --filter skyblur run verify:locales`、`rtk pnpm --filter skyblur run verify:eslint`。
- Go: `rtk go -C packages/jetstream-consumer vet ./...`、`rtk go -C packages/jetstream-consumer test ./...`。

### 5. 命名規則・スタイル
- 変数・関数名: `camelCase`
- クラス・コンポーネント名: `PascalCase`
- ファイル名: 基本的に内容に応じた `camelCase` または `PascalCase` (Reactコンポーネント)
- ユーザーへの応答やドキュメントは、特に指定がない場合は日本語で記述してください。

### 6. コミットログ
コミットはユーザーから明示的な指示があった場合のみ実行し、コミットメッセージは日本語で記載してください。push も明示的な指示が必要です。
- feat : 新機能
- fix : バグ修正
- lib : ライブラリの更新

## 特定のワークフロー
- **デプロイ・インフラ**: SST コマンドは実行せず、AWS や GitHub の変更はユーザーの明示的な許可がある場合に限ります。
- **OAuth**: `packages/frontend/src/logic/oauth/` など、BlueskyのOAuthフローの実装に注意を払ってください。

### AIワークフロー自己改善サブエージェント
このプロジェクトでは、AIエージェントの作業そのものを観測し、改善対象として扱います。単発の実装だけでなく、作業プロセスを継続的に改善してください。

通常の開発タスクを開始するときは、必ずワークフロー自己改善専任のサブエージェントを起動してください。サブエージェントが利用できない実行環境では、その理由をユーザーに明示し、主担当が同等の観測・Issue化・改善レビューを代替してください。

#### サブエージェントの責務
- 主担当の実装方針とは独立して、作業プロセスの無駄、失敗、手戻り、検証不足、コスト増を観測してください。
- 主担当が実装を進めている間に、改善 Issue 候補、追加で必要な検証、次回以降の Skill 改善案をまとめてください。
- 完了前に、実装結果だけでなく「今回のワークフローが改善可能か」をレビューし、主担当へ短い報告を返してください。
- 報告には「観測」「Issue候補」「改善提案」「今回保存すべき ICM 内容」を含めてください。

#### 1. 観測（Tracer）
- 作業開始前に ICM で関連する過去コンテキストを recall してください。
- サブエージェントは、実行時間、失敗したコマンド、再試行、テスト結果、ビルド結果、調査に時間がかかった箇所など、改善に使える事実を観測してください。
- 外部サービスや専用 Tracer が利用できる場合は、API呼び出し回数、サブエージェント数、コスト、待ち時間などを記録・可視化できる形にしてください。

#### 2. Issue化
- サブエージェントが、繰り返し発生する失敗、手戻り、曖昧な仕様、検証不足、コスト増、作業時間の肥大化を発見した場合は、改善 Issue として扱ってください。
- Issue には「観測された事実」「影響」「再発条件」「改善案」「完了条件」を含めてください。
- GitHub Issue を作成しない場合でも、ICM に保存できる粒度で記録してください。

#### 3. 調査・計画
- 改善に着手する前に、既存のルール、テスト、CI、デプロイ、スキル定義への影響を確認してください。
- 変更範囲を小さく保ち、既存の運用やユーザーの明示的な制約を壊さない計画にしてください。
- 実装計画には、検証方法とロールバックしやすい境界を含めてください。

#### 4. 実装
- ワークフロー改善は、必要に応じて `SKILL.md`、テスト、スクリプト、CI、ドキュメント、プロンプト運用に反映してください。
- Claude Code、Codex など特定の実行環境に依存しすぎず、他のエージェントへ移植しやすい記述にしてください。
- 既存の開発ルール（RTK、ICM、テスト方針、UI維持、Lexicon生成ルール）を優先してください。

#### 5. 検証
- 改善後は、対象ワークフローが実際に短く、確実に、再現しやすくなったかを確認してください。
- コード変更を伴う場合は、影響範囲に応じたテスト、型チェック、ビルドを実行してください。Next.js のビルドは必ず権限付きで実行してください。
- 主担当は、サブエージェントの報告を踏まえて、改善内容、検証結果、次回以降の注意点を ICM に保存してください。

### 7. UI/スタイルの変更制限
- 既存のUIコンポーネントを修正する際、**明示的な指示がない限り、見た目やレイアウトに関する属性（`radius`, `size`, `color`, `mt`, `variant` 等）や CSS/スタイリングを変更してはなりません。**
- 機能修正やロジック変更の際も、周囲の既存スタイルを厳格に維持してください。

## 優先事項
1. **既存UIの維持**: 指示がない限り、ボタンの形状や余白などの視覚的要素を一切変更しないこと。
2. **型の安全性**: TypeScriptの型定義を厳格に守り、`any` の使用を避けてください。
3. **パフォーマンス**: 特にフィードの取得や画像プロキシの処理において、効率的な実装を心がけてください。
4. **セキュリティ**: OAuthのクレデンシャルやセッション情報の扱いに細心の注意を払ってください。
