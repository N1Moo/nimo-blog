import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
import { readFileSync } from "node:fs";
for (const line of readFileSync("D:/blog/nimo-blog-main/.env", "utf8").split("\n")) { const i = line.indexOf("="); if (i > 0) process.env[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
const client = new S3Client({ region: "auto", endpoint: "https://" + process.env.R2_ACCOUNT_ID + ".r2.cloudflarestorage.com", credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY } });
const obj = await client.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET, Key: "_metadata/netease-cookie.json" }));
const record = JSON.parse(await obj.Body.transformToString());
const cookie = "MUSIC_U=" + record.musicU + "; __csrf_token=" + (record.csrf || "");
const pl = await (await fetch("https://music.163.com/api/playlist/detail?id=7098106847", { headers: { "User-Agent": "Mozilla/5.0 Chrome/122", Referer: "https://music.163.com", Cookie: cookie } })).json();
const songs = (pl.result?.tracks || []).slice(0, 6);
console.log("songs:", songs.map(s => s.name + "(" + s.id + ")").join(", "));
const ids = songs.map(s => s.id);
const r3 = await fetch("https://music.163.com/api/song/enhance/player/url?ids=" + encodeURIComponent(JSON.stringify(ids)) + "&br=320000", { headers: { "User-Agent": "Mozilla/5.0 Chrome/122", Referer: "https://music.163.com", Cookie: cookie } });
const j3 = await r3.json();
for (const d of j3.data || []) { console.log(d.id, "url:", d.url ? "yes" : "null", "trial:", JSON.stringify(d.freeTrialInfo || null)); }
