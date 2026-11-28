// 一次性脚本：为存量照片补齐焦距、宽高、文件大小（早期上传时未解析这些字段）
// 用法：node scripts/backfill-meta.mjs（需先设置 R2 环境变量）
import { S3Client, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import exifr from "exifr";

const env = {
  accountId: process.env.R2_ACCOUNT_ID,
  accessKeyId: process.env.R2_ACCESS_KEY_ID,
  secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  bucket: process.env.R2_BUCKET,
  publicBase: process.env.R2_PUBLIC_BASE?.replace(/\/+$/, ""),
};

const client = new S3Client({
  region: "auto",
  endpoint: `https://${env.accountId}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: env.accessKeyId,
    secretAccessKey: env.secretAccessKey,
  },
});

const META_KEY = "_metadata/photos.json";

const response = await client.send(new GetObjectCommand({ Bucket: env.bucket, Key: META_KEY }));
const meta = JSON.parse(await response.Body.transformToString());

for (const [key, value] of Object.entries(meta)) {
  if (value.focalLength && value.width) {
    console.log("skip", key);
    continue;
  }

  const url = `${env.publicBase}/${key.split("/").map(encodeURIComponent).join("/")}`;
  const imageResponse = await fetch(url);
  const buffer = Buffer.from(await imageResponse.arrayBuffer());

  const exif = await exifr.parse(buffer, {
    pick: ["FocalLength", "ExifImageWidth", "ExifImageHeight"],
  });

  if (exif) {
    if (typeof exif.FocalLength === "number" && exif.FocalLength > 0) {
      value.focalLength = `${Math.round(exif.FocalLength)}mm`;
    }
    if (typeof exif.ExifImageWidth === "number") value.width = exif.ExifImageWidth;
    if (typeof exif.ExifImageHeight === "number") value.height = exif.ExifImageHeight;
  }
  if (!value.sizeBytes && buffer.length > 0) {
    value.sizeBytes = buffer.length;
  }

  console.log("updated", key, value.focalLength, value.width, value.height, value.sizeBytes);
}

await client.send(
  new PutObjectCommand({
    Bucket: env.bucket,
    Key: META_KEY,
    Body: JSON.stringify(meta, null, 2),
    ContentType: "application/json",
    CacheControl: "no-store",
  }),
);

console.log("done");
