import { readEnv } from "../../lib/server/env.js";
import { createServerRequestLog } from "../../lib/server/request-log.js";
import {
  isOpenApiConfigured,
  getLoginQrcode,
  pollLoginQrcode,
  readTokenRecord,
  writeTokenRecord,
  getOfficialPlayUrls,
} from "../../lib/server/netease-openapi.js";

const ADMIN_PASSWORD = (): string => readEnv("PHOTOS_ADMIN_PASSWORD");

const verifyAdmin = (request: Request) => {
  const header = request.headers.get("x-admin-password") ?? "";
  return Boolean(ADMIN_PASSWORD()) && header === ADMIN_PASSWORD();
};

const unauthorized = () =>
  new Response(JSON.stringify({ error: "密码错误" }), {
    status: 401,
    headers: { "Content-Type": "application/json" },
  });

// GET：查询当前绑定状态（管理员）
export const GET = async ({ request }: { request: Request }) => {
  const log = createServerRequestLog("api.netease-auth", request, {});

  if (!verifyAdmin(request)) {
    log.respond(401, { reason: "unauthorized" });
    return unauthorized();
  }

  if (!isOpenApiConfigured()) {
    log.respond(400, { reason: "openapi_not_configured" });
    return new Response(
      JSON.stringify({ error: "未配置 NETEASE_APP_ID / NETEASE_PRIVATE_KEY 环境变量" }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }

  const record = await readTokenRecord();

  log.respond(200, { reason: "auth_status", bound: Boolean(record) });
  return new Response(
    JSON.stringify({
      bound: Boolean(record),
      userId: record?.userId ?? null,
      nickname: record?.nickname ?? null,
      expiresAt: record?.expiresAt ?? null,
    }),
    { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
  );
};

// POST：扫码流程动作
export const POST = async ({ request }: { request: Request }) => {
  const log = createServerRequestLog("api.netease-auth", request, {});

  if (!verifyAdmin(request)) {
    log.respond(401, { reason: "unauthorized" });
    return unauthorized();
  }

  if (!isOpenApiConfigured()) {
    log.respond(400, { reason: "openapi_not_configured" });
    return new Response(
      JSON.stringify({ error: "未配置 NETEASE_APP_ID / NETEASE_PRIVATE_KEY 环境变量" }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }

  let body: { action?: "qrcode" | "poll" | "complete" };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    log.respond(400, { reason: "invalid_json" });
    return new Response(JSON.stringify({ error: "请求体无效" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    if (body.action === "qrcode") {
      const qrcode = await getLoginQrcode();
      log.respond(200, { reason: "qrcode_issued" });
      return new Response(JSON.stringify({ qrCodeUrl: qrcode.qrCodeUrl, uniKey: qrcode.uniKey }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (body.action === "poll") {
      const uniKey = String((body as { uniKey?: string }).uniKey ?? "");
      if (!uniKey) {
        return new Response(JSON.stringify({ error: "缺少 uniKey" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }

      const result = await pollLoginQrcode(uniKey);

      // 授权成功：取用户信息拿 userId/nickname 并落盘
      if (result.status === 803 && result.accessToken && result.refreshToken) {
        const { openApiCall } = await import("../../lib/server/netease-openapi.js");
        const profile = (await openApiCall("/openapi/music/basic/user/profile/get/v2", "{}", result.accessToken)) as {
          code?: number;
          data?: { id?: string | number; nickname?: string };
        };

        const record = {
          userId: String(profile.data?.id ?? ""),
          accessToken: result.accessToken,
          refreshToken: result.refreshToken,
          expiresAt: result.expireTime ?? Date.now() + 7 * 24 * 3600 * 1000,
          nickname: profile.data?.nickname,
        };

        await writeTokenRecord(record);
        log.respond(200, { reason: "auth_bound", userId: record.userId });

        return new Response(
          JSON.stringify({ status: 803, userId: record.userId, nickname: record.nickname }),
          { headers: { "Content-Type": "application/json" } },
        );
      }

      log.respond(200, { reason: "auth_poll", status: result.status });
      return new Response(JSON.stringify({ status: result.status }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    log.respond(400, { reason: "unknown_action" });
    return new Response(JSON.stringify({ error: "未知操作" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    log.error("netease_auth.error", error, {});
    log.respond(502, { reason: "auth_failed" });
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : "授权流程失败" }),
      { status: 502, headers: { "Content-Type": "application/json" } },
    );
  }
};

// DELETE：解绑账号
export const DELETE = async ({ request }: { request: Request }) => {
  const log = createServerRequestLog("api.netease-auth", request, {});

  if (!verifyAdmin(request)) {
    log.respond(401, { reason: "unauthorized" });
    return unauthorized();
  }

  await writeTokenRecord({ userId: "", accessToken: "", refreshToken: "", expiresAt: 0 });

  log.respond(200, { reason: "auth_unbound" });
  return new Response(JSON.stringify({ ok: true }), {
    headers: { "Content-Type": "application/json" },
  });
};

// PATCH：解析官方播放直链（供歌曲列表播放时调用）
export const PATCH = async ({ request }: { request: Request }) => {
  const log = createServerRequestLog("api.netease-auth-play", request, {});

  if (!verifyAdmin(request)) {
    log.respond(401, { reason: "unauthorized" });
    return unauthorized();
  }

  let body: { songIds?: number[] };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return new Response(JSON.stringify({ error: "请求体无效" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const songIds = Array.isArray(body.songIds) ? body.songIds.slice(0, 20) : [];
  if (songIds.length === 0) {
    return new Response(JSON.stringify({ error: "缺少歌曲 id" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    const record = await readTokenRecord();
    if (!record?.userId) {
      return new Response(JSON.stringify({ urls: {}, bound: false }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    // 开放平台使用加密歌曲 ID 体系，这里直接传原 ID 由平台处理；失败回退匿名试听
    const urls = await getOfficialPlayUrls(record.userId, songIds.join(","));
    log.respond(200, { reason: "official_urls", count: Object.keys(urls).length });

    return new Response(JSON.stringify({ urls, bound: true }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    // 官方链路失败不阻断播放：返回空 urls，前端回退匿名试听
    log.error("netease_auth.play_fallback", error, {});
    return new Response(JSON.stringify({ urls: {}, bound: true, fallback: true }), {
      headers: { "Content-Type": "application/json" },
    });
  }
};
