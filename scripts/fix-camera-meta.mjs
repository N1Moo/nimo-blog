// 一次性脚本：清理 _metadata/photos.json 中相机名的品牌前缀
// 用法：node scripts/fix-camera-meta.mjs（需先设置 R2 环境变量）
import { S3Client, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";

const env = {
  R2_ACCOUNT_ID: process.env.R2_ACCOUNT_ID,
  R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID,
  R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY,
  R2_BUCKET: process.env.R2_BUCKET,
};

const client = new S3Client({
  region: "auto",
  endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
  },
});

const META_KEY = "_metadata/photos.json";

const response = await client.send(new GetObjectCommand({ Bucket: env.R2_BUCKET, Key: META_KEY }));
const meta = JSON.parse(await response.Body.transformToString());

for (const value of Object.values(meta)) {
  if (value.camera) {
    value.camera = value.camera
      .replace(/^NIKON CORPORATION\s+/i, "")
      .replace(/^CANON\s+/i, "")
      .replace(/^SONY\s+/i, "")
      .replace(/^FUJIFILM\s+/i, "")
      .replace(/^RICOH\s+/i, "")
      .replace(/^PANASONIC\s+/i, "")
      .trim();
  }
}

await client.send(
  new PutObjectCommand({
    Bucket: env.R2_BUCKET,
    Key: META_KEY,
    Body: JSON.stringify(meta, null, 2),
    ContentType: "application/json",
    CacheControl: "no-store",
  }),
);

console.log("done:", JSON.stringify(meta, null, 2));
