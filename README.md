# Cloudflare Workers OIDC Bindings (`federated_credentials`) -> AWS Lambda サンプル

Cloudflare Workers の `federated_credentials` Binding（`cf` CLI + `cloudflare.config.ts`）を使って、静的な AWS アクセスキーを一切持たずに AWS Lambda（`AWS_IAM` 認証付き Function URL / Lambda Invoke API）を呼び出す検証用サンプルです。

## ディレクトリ構成

```text
.
├── aws/
│   ├── template.yaml   # OIDC Provider + IAM Role + Lambda + Function URL (AWS_IAM)
│   └── deploy.sh       # CloudFormation デプロイスクリプト
└── worker/
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts
    ├── cloudflare.config.ts
    └── src/index.ts    # /function-url, /invoke-api, /unauthenticated の3エンドポイント
```

## 前提

- `aws` CLI がインストールされ、対象 AWS アカウントに認証済みであること
- `pnpm`（または `npm`）が使えること
- `cf` CLI で Cloudflare アカウントにログイン済みであること（`pnpm exec cf auth login`）

---

## 手順

Cloudflare Workers の永続 ID（`<WORKER_ID>`）は **初回デプロイ時に採番される** ため、以下の順番で進めます。

1. Worker を仮デプロイして Account ID と `<WORKER_ID>` を取得する
2. AWS 側（OIDC Provider / IAM Role / Lambda）を CloudFormation でデプロイする
3. 発行された `WorkerRoleArn` と `LambdaFunctionUrl` を `cloudflare.config.ts` に反映して Worker を再デプロイする
4. 動作確認する

### Step 1: Worker の初回デプロイと Worker ID の確認

```bash
cd worker
pnpm install
pnpm exec cf auth login   # 未ログインの場合のみ
pnpm run deploy
pnpm exec cf workers get oidc-aws-lambda-demo
```

出力から **Cloudflare Account ID**（32文字の16進数）と **Worker ID** を確認します。

### Step 2: AWS 側（OIDC Provider + IAM Role + Lambda）のデプロイ

`aws/deploy.sh` を使って CloudFormation スタックをデプロイします（S3 バケットや SAM CLI は不要です）。

```bash
cd ../aws

CLOUDFLARE_ACCOUNT_ID="<32文字のCloudflare Account ID>" \
CLOUDFLARE_WORKER_ID="<Worker ID>" \
AWS_REGION="ap-northeast-1" \
./deploy.sh
```

> **既に同じ Cloudflare Account の `/federated` OIDC Provider を AWS アカウントへ登録済みの場合**
> `CREATE_OIDC_PROVIDER=false` を付けて実行すると既存の OIDC Provider を再利用します。
> ```bash
> CLOUDFLARE_ACCOUNT_ID="..." \
> CLOUDFLARE_WORKER_ID="..." \
> CREATE_OIDC_PROVIDER="false" \
> ./deploy.sh
> ```

デプロイが終わると、スタックの Outputs に以下が表示されます。

- `WorkerRoleArn`: `arn:aws:iam::<AWS_ACCOUNT_ID>:role/cf-oidc-demo-lambda-worker-role`
- `LambdaFunctionUrl`: `https://<id>.lambda-url.ap-northeast-1.on.aws/`
- `LambdaFunctionName`: `cf-oidc-demo-lambda`

### Step 3: `cloudflare.config.ts` を更新して Worker を再デプロイ

`worker/cloudflare.config.ts` を開き、以下を更新します。

1. `LAMBDA_FUNCTION_URL` に Step 2 の `LambdaFunctionUrl` を設定する（リージョンを変えた場合は `AWS_REGION` も合わせる）
2. `AWS: bindings.federatedCredential(...)` のコメントを外し、`roleArn` に `WorkerRoleArn`、`region` にデプロイ先リージョンを設定する

```ts
import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "oidc-aws-lambda-demo",
    entrypoint,
    compatibilityDate: "2026-12-16",
    env: {
      AWS_REGION: bindings.text("ap-northeast-1"),
      LAMBDA_FUNCTION_NAME: bindings.text("cf-oidc-demo-lambda"),
      LAMBDA_FUNCTION_URL: bindings.text("https://<id>.lambda-url.ap-northeast-1.on.aws/"),
      AWS: bindings.federatedCredential({
        provider: "aws",
        roleArn: "arn:aws:iam::<AWS_ACCOUNT_ID>:role/cf-oidc-demo-lambda-worker-role",
        region: "ap-northeast-1",
      }),
    },
  },
});
```

設定したら再デプロイします（`federated_credentials` はローカルの `cf dev` ではまだ動作しないため、デプロイ先で確認します）。

```bash
cd ../worker
pnpm run deploy
```

### Step 4: 動作確認

デプロイされた Worker の URL（例: `https://oidc-aws-lambda-demo.<subdomain>.workers.dev`）に対してリクエストを送ります。

```bash
WORKER_URL="https://oidc-aws-lambda-demo.<subdomain>.workers.dev"

# 1. 設定状況の確認
curl -s "${WORKER_URL}/" | jq

# 2. AWS_IAM 認証付き Lambda Function URL を Binding 経由で呼ぶ（成功し、iamAuthorizer に AssumedRole ARN が返る）
curl -s "${WORKER_URL}/function-url" | jq

# 3. Lambda Invoke API (lambda.<region>.amazonaws.com) を Binding 経由で呼ぶ（成功する）
curl -s "${WORKER_URL}/invoke-api" | jq

# 4. 通常の fetch() で Function URL を呼ぶ（AWS_IAM 認証が効いているので 403 Forbidden が返る）
curl -s "${WORKER_URL}/unauthenticated" | jq
```

`/function-url` のレスポンス内の `iamAuthorizer.userArn` に `arn:aws:sts::<AWS_ACCOUNT_ID>:assumed-role/cf-oidc-demo-lambda-worker-role/...` が入っていれば、静的キーなしで OIDC -> STS -> SigV4 署名経由の呼び出しが成功しています。

---

## 後片付け

```bash
# AWS スタックの削除
aws cloudformation delete-stack \
  --region ap-northeast-1 \
  --stack-name cf-oidc-lambda-demo

# Worker の削除
cd worker
pnpm exec cf workers delete oidc-aws-lambda-demo
```
