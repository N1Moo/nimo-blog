// 验证 MUSIC_U cookie 的登录态与 VIP 权益
import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
import { readFileSync } from "node:fs";

// 加载 .env
for (const line of readFileSync("D:/blog/nimo-blog-main/.env", "utf8").split("\n")) {
  const i = line.indexOf("=");
  if (i > 0) process.env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
}

const client = new S3Client({
  region: "auto",
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  },
});

const obj = await client.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET, Key: "_metadata/netease-cookie.json" }));
const record = JSON.parse(await obj.Body.transformToString());
const cookie = `MUSIC_U=${record.musicU}; __csrf_token=${record.csrf ?? ""}`;

const r2 = await fetch("https://music.163.com/api/nuser/account/get", {
  headers: { "User-Agent": "Mozilla/5.0 Chrome/122", Cookie: cookie },
});
const j2 = await r2.json();
console.log("login code:", j2.code, "| vipType:", j2.profile?.vipType, "| redVipLevel:", j2.profile?.redVipLevel);

// 对比测试一首歌单里客户端能听的歌（陈奕迅-克卜勒场景，取 CN 歌单第一首许嵩的 id 未知，用几个常见 id 试）
const testIds = [287398, 139162, 186016, 22636638];
const r3 = await fetch(
  "https://music.163.com/api/song/enhance/player/url?ids=" + encodeURIComponent(JSON.stringify(testIds)) + "&br=320000",
  { headers: { "User-Agent": "Mozilla/5.0 Chrome/122", Referer: "https://music.163.com", Cookie: cookie } },
);
const j3 = await r3.json();
for (const d of j3.data ?? []) {
  console.log("id:", d.id, "| url:", d.url ? "yes" : "null", "| trial:", JSON.stringify(d.freeTrialInfo), "| br:", d.br);
}
