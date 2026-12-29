/// <reference path="./.sst/platform/config.d.ts" />


export default $config({
  app(input) {
    return {
      name: "frontend",
      removal: input.stage === "production" ? "retain" : "remove",
      home: "aws",
    };
  },
  async run() {
    const stage = $app.stage;
    const baseUrl = stage === "production"
      ? "https://skyblur.uk"
      : stage === "preview"
        ? "https://preview.skyblur.uk"
        : "https://dev.skyblur.uk";

    const oauthStore = new sst.aws.Dynamo("OAuthStore", {
      fields: {
        pk: "string",
      },
      primaryIndex: { hashKey: "pk" },
      ttl: "expiresAt",
    });

    const dataEncryptionKey = new sst.Secret("DATA_ENCRYPTION_KEY");
    const oauthPrivateKey = new sst.Secret("OAUTH_PRIVATE_KEY_JWK");

    new sst.aws.Nextjs("Skyblur", {
      // SST's default OpenNext 3.9.14 predates Next.js 16.5 image optimization.
      openNextVersion: "4.3.1",
      link: [oauthStore, dataEncryptionKey, oauthPrivateKey],
      environment: {
        NEXT_PUBLIC_BASE_URL: baseUrl,
        NEXT_PUBLIC_ATPASSPORT_URL: process.env.NEXT_PUBLIC_ATPASSPORT_URL || "https://atpassport.net",
        OAUTH_STORE_TABLE_NAME: oauthStore.name,
        DATA_ENCRYPTION_KEY: dataEncryptionKey.value,
        OAUTH_PRIVATE_KEY_JWK: oauthPrivateKey.value,
      },
      domain: stage === "production"
        ? {
          name: "skyblur.uk",
          dns: false,
          cert: "arn:aws:acm:us-east-1:036820509199:certificate/76313a88-46d8-48b7-8def-f37776378dc1"
        }
        : stage === "preview"
          ? {
            name: "preview.skyblur.uk",
            dns: false,
            cert: "arn:aws:acm:us-east-1:036820509199:certificate/36d7dea2-2bdf-4fd8-b756-069d23b00a94"
          }
          : undefined,
      regions: ["ap-northeast-1"],
      transform: {
        server: {
          runtime: "nodejs24.x",
        },
      },
    });
  },
});
