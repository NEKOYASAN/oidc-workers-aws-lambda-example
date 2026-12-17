interface AwsCredentialBinding {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  handle?(request: unknown): Promise<unknown>;
}

interface Env {
  AWS?: AwsCredentialBinding;
  AWS_REGION: string;
  LAMBDA_FUNCTION_NAME: string;
  LAMBDA_FUNCTION_URL: string;
}

async function sha256Hex(payload: string): Promise<string> {
  const bytes = new TextEncoder().encode(payload);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // 1. AWS_IAM 認証付き Lambda Function URL を Federated Credentials Binding 経由で呼ぶ
    if (url.pathname === "/function-url") {
      if (!env.AWS) {
        return Response.json(
          {
            error: "AWS binding is not configured yet.",
            hint: "Uncomment AWS federatedCredential in cloudflare.config.ts and redeploy.",
          },
          { status: 500 },
        );
      }
      if (!env.LAMBDA_FUNCTION_URL) {
        return Response.json(
          {
            error: "LAMBDA_FUNCTION_URL var is empty.",
            hint: "Set LAMBDA_FUNCTION_URL in cloudflare.config.ts from CloudFormation outputs.",
          },
          { status: 500 },
        );
      }

      const target = new URL(env.LAMBDA_FUNCTION_URL);
      const payload = JSON.stringify({
        message: "Hello from Cloudflare Workers via OIDC federated_credentials!",
        calledAt: new Date().toISOString(),
        callerPath: url.pathname,
      });
      const res = await env.AWS.fetch(target, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-amz-content-sha256": await sha256Hex(payload),
        },
        body: payload,
      });

      const body = await res.text();
      return new Response(body, {
        status: res.status,
        headers: {
          "content-type": res.headers.get("content-type") ?? "application/json",
        },
      });
    }

    // 2. Lambda Invoke API (lambda.<region>.amazonaws.com) を Federated Credentials Binding 経由で呼ぶ
    if (url.pathname === "/invoke-api") {
      if (!env.AWS) {
        return Response.json(
          {
            error: "AWS binding is not configured yet.",
            hint: "Uncomment AWS federatedCredential in cloudflare.config.ts and redeploy.",
          },
          { status: 500 },
        );
      }

      const region = env.AWS_REGION || "ap-northeast-1";
      const fnName = encodeURIComponent(env.LAMBDA_FUNCTION_NAME || "cf-oidc-demo-lambda");
      const invokeUrl = `https://lambda.${region}.amazonaws.com/2015-03-31/functions/${fnName}/invocations`;
      const payload = JSON.stringify({
        message: "Hello via Lambda Invoke API!",
        calledAt: new Date().toISOString(),
      });

      const res = await env.AWS.fetch(invokeUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-amz-content-sha256": await sha256Hex(payload),
        },
        body: payload,
      });

      const body = await res.text();
      return new Response(body, {
        status: res.status,
        headers: {
          "content-type": res.headers.get("content-type") ?? "application/json",
        },
      });
    }

    // 3. 比較用: 通常の fetch で Lambda Function URL を叩く（AWS_IAM 認証なので 403 になるはず）
    if (url.pathname === "/unauthenticated") {
      if (!env.LAMBDA_FUNCTION_URL) {
        return Response.json(
          { error: "LAMBDA_FUNCTION_URL var is empty." },
          { status: 500 },
        );
      }

      const res = await fetch(env.LAMBDA_FUNCTION_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: "no-auth" }),
      });

      return Response.json(
        {
          note: "Called Lambda Function URL with plain fetch() (no SigV4). 403 is expected.",
          status: res.status,
          body: await res.text(),
        },
        { status: 200 },
      );
    }

    return Response.json({
      name: "oidc-aws-lambda-demo",
      configured: {
        hasAwsBinding: Boolean(env.AWS),
        awsRegion: env.AWS_REGION,
        lambdaFunctionName: env.LAMBDA_FUNCTION_NAME,
        hasLambdaFunctionUrl: Boolean(env.LAMBDA_FUNCTION_URL),
      },
      endpoints: [
        "GET /function-url     - Invoke AWS_IAM Lambda Function URL via env.AWS.fetch()",
        "GET /invoke-api       - Invoke Lambda Invoke API via env.AWS.fetch()",
        "GET /unauthenticated  - Call Lambda Function URL with plain fetch() (expect 403)",
      ],
    });
  },
} satisfies ExportedHandler<Env>;
