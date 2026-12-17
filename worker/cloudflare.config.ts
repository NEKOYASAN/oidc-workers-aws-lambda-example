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
      // Step 2 の CloudFormation Output (LambdaFunctionUrl) を設定する
      LAMBDA_FUNCTION_URL: bindings.text(""),
      // Step 1 の初回デプロイで Worker ID を取得し、Step 2 の AWS デプロイ後に
      // 以下のコメントを外して roleArn と region を設定し、再デプロイしてください。
      // AWS: bindings.federatedCredential({
      //   provider: "aws",
      //   roleArn: "arn:aws:iam::<AWS_ACCOUNT_ID>:role/cf-oidc-demo-lambda-worker-role",
      //   region: "ap-northeast-1",
      // }),
    },
  },
});
