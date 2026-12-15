import { readEnv } from "./env.js";

// node:crypto 动态引入（仓库无 @types/node，顶层类型导入会报错）
type CreateSignFn = (algorithm: string) => {
  update(data: string, encoding: string): void;
  sign(pem: string, encoding: string): string;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type NodeCryptoModule = { createSign: CreateSignFn } & Record<string, any>;

const getCreateSign = async (): Promise<CreateSignFn> => {
  const moduleId = ["node", "crypto"].join(":");
  const nodeCrypto = (await import(/* @vite-ignore */ moduleId)) as unknown as NodeCryptoModule;
  return nodeCrypto.createSign;
};

// 网易云音乐开放平台：RSA_SHA256 请求签名
const OPENAPI_BASE = "https://openncm.music.163.com";

const APP_ID = (): string => readEnv("NETEASE_APP_ID");
const PRIVATE_KEY = (): string => readEnv("NETEASE_PRIVATE_KEY");

// device 参数：CLI 版应用要求 os/channel/brand 固定为 ncmcli（文档未写明，实测得出）
const buildDevice = (): string =>
  JSON.stringify({
    deviceType: "openapi",
    os: "ncmcli",
    appVer: "0.1.7",
    channel: "ncmcli",
    model: "web_cli",
    brand: "ncmcli",
    osVer: "10.0.22631",
    clientIp: "116.25.146.177",
    deviceId: "ncmcli_nimoblog001",
  });

export const isOpenApiConfigured = () => Boolean(APP_ID() && PRIVATE_KEY());

// sign = RSA_SHA256(私钥, 排序后的参数串)。按官方示例：对除 sign 外的参数按 key 字典序拼接 key=value&...&timestamp
const buildSignBase = (params: Record<string, string>) => {
  const keys = Object.keys(params)
    .filter((key) => key !== "sign")
    .sort();
  return keys.map((key) => `${key}=${params[key]}`).join("&");
};

// PEM 规范化：容忍 Vercel 环境变量粘贴时的常见问题
// （字面 \n 转义、CRLF、缺失 BEGIN/END 行、多余空白行、BOM）
const normalizePem = (raw: string): string => {
  let pem = raw
    .replace(/^\uFEFF/, "")
    .replace(/\\n/g, "\n")
    .replace(/\r\n?/g, "\n")
    .trim();

  // 缺头行时自动补齐（用户可能只粘贴了 base64 主体）
  if (!pem.includes("-----BEGIN")) {
    const body = pem.replace(/\s+/g, "");
    pem = `-----BEGIN PRIVATE KEY-----\n${body.replace(/(.{64})/g, "$1\n").trim()}\n-----END PRIVATE KEY-----`;
  }

  // 统一为 64 字符每行的标准 PEM
  const headerMatch = pem.match(/-----BEGIN ([A-Z ]+)-----/);
  const footerMatch = pem.match(/-----END ([A-Z ]+)-----/);
  if (headerMatch && footerMatch) {
    const header = pem.slice(pem.indexOf(headerMatch[0]) + headerMatch[0].length, pem.indexOf(footerMatch[0]));
    const body = header.replace(/\s+/g, "").replace(/(.{64})/g, "$1\n").trim();
    pem = `${headerMatch[0]}\n${body}\n${footerMatch[0]}`;
  }

  return pem;
};

const signParams = async (params: Record<string, string>) => {
  const base = buildSignBase(params);
  const createSign = await getCreateSign();
  const signer = createSign("RSA-SHA256");
  signer.update(base, "utf8");
  // 环境变量里 \n 转义成真实换行；PKCS#8 与 PKCS#1 头 Node 都能直接解析
  const pem = normalizePem(PRIVATE_KEY());
  return signer.sign(pem, "base64");
};

// 公共参数（不含签名）
export const buildCommonParams = (bizContent: string) => {
  const timestamp = Date.now().toString();
  const params: Record<string, string> = {
    appId: APP_ID(),
    signType: "RSA_SHA256",
    timestamp,
    bizContent,
    device: buildDevice(),
  };
  return { ...params };
};

// 调用开放平台接口（POST，参数放 form）
export const openApiCall = async (endpoint: string, bizContent: string, accessToken?: string) => {
  const common = buildCommonParams(bizContent);
  const commonWithSign = { ...common, sign: await signParams(common) };
  const form = new URLSearchParams();
  for (const [key, value] of Object.entries(commonWithSign)) {
    form.set(key, value);
  }
  if (accessToken) {
    form.set("accessToken", accessToken);
  }

  const response = await fetch(`${OPENAPI_BASE}${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: form.toString(),
  });

  const text = await response.text();
  let json: { code?: number; message?: string; data?: unknown };
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`开放平台响应解析失败: ${text.slice(0, 200)}`);
  }

  return json;
};

// ---------- 扫码登录流程 ----------

// 1. 获取登录二维码
export const getLoginQrcode = async () => {
  const json = (await openApiCall("/openapi/music/basic/user/oauth2/qrcodekey/get/v2", JSON.stringify({ type: 2, expiredKey: "300" }))) as {
    code?: number;
    data?: { qrCodeUrl?: string; uniKey?: string };
    message?: string;
  };

  if (json.code !== 200 || !json.data?.uniKey) {
    throw new Error(json.message || "获取二维码失败");
  }

  return { qrCodeUrl: json.data.qrCodeUrl ?? "", uniKey: json.data.uniKey };
};

// 2. 轮询二维码状态（801 等待 / 802 授权中 / 803 成功并返回 token）
export const pollLoginQrcode = async (uniKey: string) => {
  const json = (await openApiCall("/openapi/music/basic/oauth2/device/login/qrcode/get", JSON.stringify({ key: uniKey, clientId: APP_ID() }))) as {
    code?: number;
    data?: {
      status?: number;
      accessToken?: string;
      refreshToken?: string;
      expireTime?: number;
    };
    message?: string;
  };

  const status = json.data?.status ?? 800;
  return {
    status,
    accessToken: json.data?.accessToken ?? null,
    refreshToken: json.data?.refreshToken ?? null,
    expireTime: json.data?.expireTime ?? null,
  };
};

// 3. 刷新 accessToken
export const refreshAccessToken = async (refreshToken: string) => {
  const json = (await openApiCall("/openapi/music/basic/user/oauth2/token/refresh/v2", JSON.stringify({ clientId: APP_ID(), clientSecret: readEnv("NETEASE_APP_SECRET"), refreshToken }))) as {
    code?: number;
    data?: { accessToken?: string; refreshToken?: string; expiresTime?: number };
    message?: string;
  };

  if (json.code !== 200 || !json.data?.accessToken) {
    throw new Error(json.message || "刷新 token 失败");
  }

  return {
    accessToken: json.data.accessToken,
    refreshToken: json.data.refreshToken ?? refreshToken,
    expiresTime: json.data.expiresTime ?? 0,
  };
};

// 4. 获取歌曲播放地址（官方授权播放，userId 为授权登录后获得的用户 id）
export const getOfficialPlayUrls = async (userId: string, songIdList: string) => {
  const accessToken = await getValidAccessToken(userId);
  const json = (await openApiCall(
    "/openapi/music/authority/song/url",
    JSON.stringify({ userId, bizId: readEnv("NETEASE_BIZ_ID"), songIdList, level: "exhigh" }),
    accessToken,
  )) as {
    code?: number;
    data?: Record<string, { url?: string; br?: number; type?: string; code?: number }>;
    message?: string;
  };

  if (json.code !== 200) {
    throw new Error(json.message || `开放平台播放接口返回 ${json.code}`);
  }

  const urls: Record<string, string> = {};
  for (const [songKey, info] of Object.entries(json.data ?? {})) {
    if (info?.url) {
      urls[songKey] = info.url.replace(/^http:/, "https:");
    }
  }
  return urls;
};

// ---------- token 存取（存入 R2 元数据旁的私有文件） ----------

type TokenRecord = {
  userId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // 毫秒时间戳
  nickname?: string;
};

const TOKEN_KEY = "_metadata/netease-token.json";

const getTokenClient = async () => {
  const r2 = await import("./r2-photos.js");
  if (!r2.isR2Configured()) {
    throw new Error("R2 未配置，无法保存登录态");
  }
  return r2.getClient();
};

export const readTokenRecord = async (): Promise<TokenRecord | null> => {
  try {
    const { GetObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await getTokenClient();
    const response = await client.send(new GetObjectCommand({ Bucket: readEnv("R2_BUCKET"), Key: TOKEN_KEY }));
    const text = await response.Body!.transformToString();
    return JSON.parse(text) as TokenRecord;
  } catch {
    return null;
  }
};

export const writeTokenRecord = async (record: TokenRecord) => {
  const { PutObjectCommand } = await import("@aws-sdk/client-s3");
  const client = await getTokenClient();
  await client.send(
    new PutObjectCommand({
      Bucket: readEnv("R2_BUCKET"),
      Key: TOKEN_KEY,
      Body: JSON.stringify(record, null, 2),
      ContentType: "application/json",
      CacheControl: "no-store",
    }),
  );
};

// 拿可用 accessToken：过期自动用 refreshToken 续期并落盘
export const getValidAccessToken = async (userId: string): Promise<string> => {
  const record = await readTokenRecord();

  if (!record || record.userId !== userId) {
    throw new Error("账号未授权，请先在管理页完成扫码登录");
  }

  if (record.expiresAt > Date.now() + 60_000) {
    return record.accessToken;
  }

  const refreshed = await refreshAccessToken(record.refreshToken);
  const updated: TokenRecord = {
    ...record,
    accessToken: refreshed.accessToken,
    refreshToken: refreshed.refreshToken,
    expiresAt: refreshed.expiresTime || Date.now() + 7 * 24 * 3600 * 1000,
  };
  await writeTokenRecord(updated);
  return updated.accessToken;
};