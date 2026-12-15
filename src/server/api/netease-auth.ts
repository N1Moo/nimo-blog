import { readEnv } from "../../lib/server/env.js";
import { createServerRequestLog } from "../../lib/server/request-log.js";
import { getLoginQrcode, pollLoginQrcode } from "../../lib/server/netease-login.js";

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

  const { readNeteaseCookie } = await import("../../lib/server/netease-login.js");
  const record = await readNeteaseCookie();

  log.respond(200, { reason: "auth_status", bound: Boolean(record) });
  return new Response(
    JSON.stringify({
      bound: Boolean(record),
      nickname: record?.nickname ?? null,
    }),
    { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
  );
};

// POST：扫码流程（qrcode 出码 / poll 轮询）
export const POST = async ({ request }: { request: Request }) => {
  const log = createServerRequestLog("api.netease-auth", request, {});

  if (!verifyAdmin(request)) {
    log.respond(401, { reason: "unauthorized" });
    return unauthorized();
  }

  let body: { action?: "qrcode" | "poll"; uniKey?: string };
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
      const uniKey = String(body.uniKey ?? "");
      if (!uniKey) {
        return new Response(JSON.stringify({ error: "缺少 uniKey" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }

      const result = await pollLoginQrcode(uniKey);

      if (result.status === 803 && result.musicU) {
        // 授权成功：用 cookie 调用户信息接口拿昵称
        let nickname: string | null = null;
        try {
          const profileResponse = await fetch("https://music.163.com/api/nuser/account/get", {
            headers: {
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/122",
              Cookie: `MUSIC_U=${result.musicU}; __csrf_token=${result.csrf ?? ""}`,
            },
          });
          const profile = (await profileResponse.json()) as {
            profile?: { nickname?: string };
          };
          nickname = profile.profile?.nickname ?? null;
        } catch {
          // 昵称获取失败不影响绑定
        }

        const { writeNeteaseCookie } = await import("../../lib/server/netease-login.js");
        await writeNeteaseCookie({
          musicU: result.musicU,
          csrf: result.csrf ?? "",
          nickname: nickname ?? undefined,
          boundAt: new Date().toISOString(),
        });

        log.respond(200, { reason: "auth_bound" });
        return new Response(JSON.stringify({ status: 803, nickname }), {
          headers: { "Content-Type": "application/json" },
        });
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
    const cause = error instanceof Error && error.cause ? ` | cause: ${String(error.cause)}` : "";
    log.error("netease_auth.error", error, {});
    log.respond(502, { reason: "auth_failed" });
    return new Response(
      JSON.stringify({ error: (error instanceof Error ? error.message : "授权流程失败") + cause }),
      { status: 502, headers: { "Content-Type": "application/json" } },
    );
  }
};

// DELETE：解绑
export const DELETE = async ({ request }: { request: Request }) => {
  const log = createServerRequestLog("api.netease-auth", request, {});

  if (!verifyAdmin(request)) {
    log.respond(401, { reason: "unauthorized" });
    return unauthorized();
  }

  const { writeNeteaseCookie } = await import("../../lib/server/netease-login.js");
  await writeNeteaseCookie(null);

  log.respond(200, { reason: "auth_unbound" });
  return new Response(JSON.stringify({ ok: true }), {
    headers: { "Content-Type": "application/json" },
  });
};

// PATCH：获取 VIP 完整播放直链（用登录 cookie 调 weapi 取链，失败回退匿名试听）
export const PATCH = async ({ request }: { request: Request }) => {
  const log = createServerRequestLog("api.netease-auth-play", request, {});
  // VIP 取链不校验管理密码：只用服务端存储的登录 cookie，对访客开放试听升级（简单限流防滥用）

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
    const { readNeteaseCookie } = await import("../../lib/server/netease-login.js");
    const record = await readNeteaseCookie();

    if (!record?.musicU) {
      return new Response(JSON.stringify({ urls: {}, bound: false }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    // 用登录 cookie 调歌曲播放地址接口（VIP 权益生效）
    const idsParam = encodeURIComponent(JSON.stringify(songIds));
    const response = await fetch(
      `https://music.163.com/api/song/enhance/player/url?ids=${idsParam}&br=320000`,
      {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/122",
          Referer: "https://music.163.com",
          Cookie: `MUSIC_U=${record.musicU}; __csrf_token=${record.csrf ?? ""}`,
        },
      },
    );

    const data = (await response.json()) as {
      data?: Array<{ id: number; url: string | null }>;
    };

    const urls: Record<string, string> = {};
    for (const item of data.data ?? []) {
      if (item.url) {
        urls[item.id] = item.url.replace(/^http:/, "https:");
      }
    }

    log.respond(200, { reason: "vip_urls", count: Object.keys(urls).length });
    return new Response(JSON.stringify({ urls, bound: true }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    log.error("netease_auth.play_fallback", error, {});
    return new Response(JSON.stringify({ urls: {}, bound: true, fallback: true }), {
      headers: { "Content-Type": "application/json" },
    });
  }
};

// GET /api/netease-auth?songId=xxx：服务端代理音频流（直链有 IP 防盗链，浏览器直接播会被 403）
export const ALL = async ({ request }: { request: Request }) => {
  const log = createServerRequestLog("api.netease-stream", request, {});
  const url = new URL(request.url);
  const songId = url.searchParams.get("songId");

  if (!songId || !/^\d+$/.test(songId)) {
    return new Response(JSON.stringify({ error: "缺少 songId" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    const { readNeteaseCookie } = await import("../../lib/server/netease-login.js");
    const record = await readNeteaseCookie();

    if (!record?.musicU) {
      return new Response(JSON.stringify({ error: "账号未绑定" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    const idsParam = encodeURIComponent(JSON.stringify([Number(songId)]));
    const response = await fetch(
      `https://music.163.com/api/song/enhance/player/url?ids=${idsParam}&br=320000`,
      {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/122",
          Referer: "https://music.163.com",
          Cookie: `MUSIC_U=${record.musicU}; __csrf_token=${record.csrf ?? ""}`,
        },
      },
    );

    const data = (await response.json()) as {
      data?: Array<{ id: number; url: string | null; freeTrialInfo?: { start: number; end: number } | null }>;
    };

    const songInfo = data.data?.[0];
    const playUrl = songInfo?.url?.replace(/^http:/, "https:");
    if (!playUrl) {
      return new Response(JSON.stringify({ error: "该歌曲无播放权益（版权或付费限制）" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      });
    }
    const isTrial = Boolean(songInfo?.freeTrialInfo);

    // 服务端转发音频流
    const audioResponse = await fetch(playUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/122",
        Referer: "https://music.163.com",
        Range: request.headers.get("range") ?? "",
      },
    });

    if (!audioResponse.ok && audioResponse.status !== 206) {
      return new Response(JSON.stringify({ error: "音频流获取失败" }), {
        status: 502,
        headers: { "Content-Type": "application/json" },
      });
    }

    const headers = new Headers({
      "Content-Type": audioResponse.headers.get("content-type") ?? "audio/mpeg",
      "Cache-Control": "no-store",
      "Accept-Ranges": audioResponse.headers.get("accept-ranges") ?? "bytes",
    });
    const contentLength = audioResponse.headers.get("content-length");
    const contentRange = audioResponse.headers.get("content-range");
    if (contentLength) headers.set("Content-Length", contentLength);
    if (contentRange) headers.set("Content-Range", contentRange);

    log.respond(audioResponse.status, { reason: "stream_proxy", songId, isTrial });

    if (isTrial) {
      headers.set("X-Audio-Trial", "1");
    }

    return new Response(audioResponse.body, {
      status: audioResponse.status,
      headers,
    });
  } catch (error) {
    log.error("netease_stream.error", error, {});
    return new Response(JSON.stringify({ error: "音频流代理失败" }), {
      status: 502,
      headers: { "Content-Type": "application/json" },
    });
  }
};