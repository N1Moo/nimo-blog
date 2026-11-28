// 一次性脚本：清理相机名中重复的品牌段（如 "Canon Canon EOS M50" → "Canon EOS M50"）
// 用法：node scripts/dedupe-camera-meta.mjs（需先设置 R2 环境变量）
import { S3Client, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";

const client = new S3Client({
  region: "auto",
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  },
});

const META_KEY = "_metadata/photos.json";

const response = await client.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET, Key: META_KEY }));
const meta = JSON.parse(await response.Body.transformToString());

for (const value of Object.values(meta)) {
  if (!value.camera) continue;
  const parts = value.camera.split(/\s+/);
  const unique = parts.filter((part, index) => parts.indexOf(part) === index);
  value.camera = unique.join(" ");
}

await client.send(
  new PutObjectCommand({
    Bucket: process.env.R2_BUCKET,
    Key: META_KEY,
    Body: JSON.stringify(meta, null, 2),
    ContentType: "application/json",
    CacheControl: "no-store",
  }),
);

console.log(JSON.stringify(meta, null, 2));
