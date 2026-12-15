// 独立探测脚本：验证网易云开放平台二维码接口签名调用是否可达
// 用法：node scripts/probe-netease-auth.mjs
import { createSign } from "node:crypto";

const APP_ID = process.env.NETEASE_APP_ID;
const PRIVATE_KEY = process.env.NETEASE_PRIVATE_KEY;

if (!APP_ID || !PRIVATE_KEY) {
  console.error("缺少 NETEASE_APP_ID / NETEASE_PRIVATE_KEY 环境变量");
  process.exit(1);
}

const timestamp = Date.now().toString();
const bizContent = JSON.stringify({ type: 2, expiredKey: "300" });

const device = JSON.stringify({
  appVer: "1.0.0",
  brand: "sublicense",
  channel: "sublicense",
  clientIp: "116.25.146.177",
  deviceId: "nimo-blog-" + APP_ID.slice(0, 8),
  deviceType: "1",
  model: "web",
  os: "openapi",
  osVer: "1.0",
});

const params = {
  appId: APP_ID,
  signType: "RSA_SHA256",
  timestamp,
  bizContent,
  device,
};

const keys = Object.keys(params).sort();
const signBase = keys.map((key) => `${key}=${params[key]}`).join("&");

const signer = createSign("RSA-SHA256");
signer.update(signBase, "utf8");
const pem = PRIVATE_KEY.replace(/\\n/g, "\n").trim();
const sign = signer.sign(pem, "base64");

const form = new URLSearchParams();
for (const [key, value] of Object.entries(params)) {
  form.set(key, value);
}
form.set("sign", sign);

console.log("signBase:", signBase.slice(0, 120) + "...");

try {
  const response = await fetch("https://openapi.music.163.com/openapi/music/basic/user/oauth2/qrcodekey/get/v2", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });

  const text = await response.text();
  console.log("HTTP", response.status);
  console.log("resp:", text.slice(0, 500));
} catch (error) {
  console.error("请求失败:", error.message);
}
