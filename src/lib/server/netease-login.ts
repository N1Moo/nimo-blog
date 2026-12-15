// 网易云扫码登录（interface.music.163.com 裸表单接口，实测无需签名/开放平台凭证）
// 803 授权成功后 Set-Cookie 返回 MUSIC_U（完整登录态），VIP 歌曲可完整播放
const MUSIC_UA = "NeteaseMusicDesktop/3.0.18";
const LOGIN_BASE = "https://interface.music.163.com";

const formPost = async (path: string, body: URLSearchParams) => {
  const response = await fetch(`${LOGIN_BASE}${path}`, {
    method: "POST",
    headers: {
      "User-Agent": MUSIC_UA,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });

  if (!response.ok) {
    throw new Error(`网易云接口返回 ${response.status}`);
  }

  return response;
};

// 1. 出码
export const getLoginQrcode = async () => {
  const response = await formPost("/api/login/qrcode/unikey", new URLSearchParams({ type: "3" }));
  const json = (await response.json()) as { code?: number; unikey?: string };

  if (json.code !== 200 || !json.unikey) {
    throw new Error("获取二维码失败");
  }

  // 二维码内容为授权页链接，App 扫码后授权
  const qrCodeUrl = `https://music.163.com/login?codekey=${json.unikey}`;
  return { uniKey: json.unikey, qrCodeUrl };
};

// 2. 轮询状态：800 过期 / 801 等待 / 802 已扫待确认 / 803 成功（Set-Cookie 带 MUSIC_U）
export const pollLoginQrcode = async (uniKey: string) => {
  const response = await formPost(
    "/api/login/qrcode/client/login",
    new URLSearchParams({ key: uniKey, type: "3" }),
  );

  const json = (await response.json()) as {
    code?: number;
    message?: string;
  };

  const code = json.code ?? 800;
  const setCookie = response.headers.get("set-cookie") ?? "";

  return {
    status: code,
    setCookie,
    musicU: /MUSIC_U=([^;]+)/.exec(setCookie)?.[1] ?? null,
    csrf: /__csrf_token=([^;]+)/.exec(setCookie)?.[1] ?? null,
  };
};

// ---------- 登录态存取（存入 R2 私有文件） ----------

export type NeteaseCookieRecord = {
  musicU: string;
  csrf: string;
  nickname?: string;
  boundAt?: string;
};

const COOKIE_KEY = "_metadata/netease-cookie.json";

const getR2Client = async () => {
  const r2 = await import("./r2-photos.js");
  if (!r2.isR2Configured()) {
    throw new Error("R2 未配置");
  }
  return r2.getClient();
};

export const readNeteaseCookie = async (): Promise<NeteaseCookieRecord | null> => {
  try {
    const { GetObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await getR2Client();
    const response = await client.send(
      new GetObjectCommand({ Bucket: readEnv("R2_BUCKET"), Key: COOKIE_KEY }),
    );
    const text = await response.Body!.transformToString();
    const record = JSON.parse(text) as NeteaseCookieRecord;
    return record.musicU ? record : null;
  } catch {
    return null;
  }
};

export const writeNeteaseCookie = async (record: NeteaseCookieRecord | null) => {
  const { PutObjectCommand } = await import("@aws-sdk/client-s3");
  const client = await getR2Client();
  await client.send(
    new PutObjectCommand({
      Bucket: readEnv("R2_BUCKET"),
      Key: COOKIE_KEY,
      Body: record ? JSON.stringify(record, null, 2) : "{}",
      ContentType: "application/json",
      CacheControl: "no-store",
    }),
  );
};

// 读取网易云接口所需的环境变量
import { readEnv } from "./env.js";
