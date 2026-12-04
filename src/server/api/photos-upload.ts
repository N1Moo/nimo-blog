import { isPhotoKey, seriesFromKey, readPhotoMeta, writePhotoMeta, createPresignedUpload, movePhotoObjects, listAllPhotoObjects, type PhotoMeta } from "../../lib/server/r2-photos.js";
import { readEnv } from "../../lib/server/env.js";
import { createServerRequestLog } from "../../lib/server/request-log.js";

const ADMIN_PASSWORD = (): string => readEnv("PHOTOS_ADMIN_PASSWORD");

const sanitizeSegment = (value: string) =>
  value
    .replace(/[\\/:*?"<>|#%]/g, "")
    .replace(/\s+/g, "-")
    .trim();

const unauthorized = () =>
  new Response(JSON.stringify({ error: "密码错误" }), {
    status: 401,
    headers: { "Content-Type": "application/json" },
  });

const verifyPassword = (request: Request) => {
  const header = request.headers.get("x-admin-password") ?? "";
  const configured = ADMIN_PASSWORD();
  return Boolean(configured) && header === configured;
};

export const POST = async ({ request }: { request: Request }) => {
  const log = createServerRequestLog("api.photos-upload", request, {});

  if (!ADMIN_PASSWORD()) {
    log.respond(500, { reason: "admin_password_not_set" });
    return new Response(JSON.stringify({ error: "未设置 PHOTOS_ADMIN_PASSWORD 环境变量" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (!verifyPassword(request)) {
    log.respond(401, { reason: "unauthorized" });
    return unauthorized();
  }

  let body: {
    series?: string;
    tags?: string[];
    files?: Array<{
      fileName: string;
      contentType: string;
      size: number;
      meta: PhotoMeta;
    }>;
  };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    log.respond(400, { reason: "invalid_json" });
    return new Response(JSON.stringify({ error: "请求体不是有效 JSON" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const series = sanitizeSegment(String(body.series ?? "未分组")) || "未分组";
  const tags = Array.isArray(body.tags)
    ? body.tags.map((tag) => sanitizeSegment(String(tag))).filter((tag, index, list) => tag && list.indexOf(tag) === index)
    : [];
  const files = Array.isArray(body.files) ? body.files : [];

  if (files.length === 0) {
    log.respond(400, { reason: "no_files" });
    return new Response(JSON.stringify({ error: "没有收到文件信息" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const issued: Array<{
    key: string;
    publicUrl: string;
    uploadUrl: string;
    fields: Record<string, string>;
  }> = [];
  const failed: Array<{ fileName: string; reason: string }> = [];

  try {
    const allMeta = await readPhotoMeta();
    let metaDirty = false;

    for (const file of files) {
      try {
        const safeName = sanitizeSegment(file.fileName);
        if (!safeName || !isPhotoKey(safeName)) {
          failed.push({ fileName: file.fileName, reason: "不是支持的图片格式" });
          continue;
        }

        if (!file.size || file.size <= 0 || file.size > 200 * 1024 * 1024) {
          failed.push({ fileName: file.fileName, reason: "文件大小无效（上限 200MB）" });
          continue;
        }

        const key = `${series}/${safeName}`;
        const contentType = file.contentType || "application/octet-stream";
        const presigned = await createPresignedUpload(key, contentType);

        if (file.meta && Object.keys(file.meta).length > 0) {
          allMeta[key] = { ...allMeta[key], ...file.meta, sizeBytes: file.size };
          if (tags.length > 0) {
            allMeta[key].tags = tags;
          }
          metaDirty = true;
        } else if (tags.length > 0) {
          allMeta[key] = { ...allMeta[key], tags };
          metaDirty = true;
        }

        issued.push({
          key,
          publicUrl: `${readEnv("R2_PUBLIC_BASE")}/${key.split("/").map(encodeURIComponent).join("/")}`,
          uploadUrl: presigned.url,
          fields: presigned.fields,
        });
      } catch (error) {
        failed.push({
          fileName: file.fileName,
          reason: error instanceof Error ? error.message : "签发上传凭证失败",
        });
      }
    }

    if (metaDirty) {
      await writePhotoMeta(allMeta);
    }
  } catch (error) {
    log.error("photos_upload.presign_error", error, {});
    log.respond(500, { reason: "presign_failed" });
    return new Response(JSON.stringify({ error: "签发上传凭证失败" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  log.respond(200, { reason: "presign_done", issued: issued.length, failed: failed.length });

  return new Response(JSON.stringify({ issued, failed }), {
    headers: { "Content-Type": "application/json" },
  });
};

export const DELETE = async ({ request }: { request: Request }) => {
  const log = createServerRequestLog("api.photos-delete", request, {});

  if (!ADMIN_PASSWORD()) {
    log.respond(500, { reason: "admin_password_not_set" });
    return new Response(JSON.stringify({ error: "未设置 PHOTOS_ADMIN_PASSWORD 环境变量" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (!verifyPassword(request)) {
    log.respond(401, { reason: "unauthorized_delete" });
    return unauthorized();
  }

  let body: { key?: string };
  try {
    body = (await request.json()) as { key?: string };
  } catch {
    log.respond(400, { reason: "invalid_json" });
    return new Response(JSON.stringify({ error: "请求体不是有效 JSON" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const key = String(body.key ?? "");
  if (!key || key.includes("..") || !isPhotoKey(key) || seriesFromKey(key) === key) {
    log.respond(400, { reason: "invalid_key" });
    return new Response(JSON.stringify({ error: "无效的文件 key" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    const { deletePhotoObject } = await import("../../lib/server/r2-photos.js");
    await deletePhotoObject(key);

    const allMeta = await readPhotoMeta();
    if (key in allMeta) {
      delete allMeta[key];
      await writePhotoMeta(allMeta);
    }

    log.respond(200, { reason: "photo_deleted", key });
    return new Response(JSON.stringify({ ok: true }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    log.error("photos_delete.error", error, {});
    log.respond(500, { reason: "delete_failed" });
    return new Response(JSON.stringify({ error: "删除失败" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
};

// PATCH：管理操作 —— 重命名系列 / 批量更新标签 / 标题
export const PATCH = async ({ request }: { request: Request }) => {
  const log = createServerRequestLog("api.photos-manage", request, {});

  if (!ADMIN_PASSWORD()) {
    log.respond(500, { reason: "admin_password_not_set" });
    return new Response(JSON.stringify({ error: "未设置 PHOTOS_ADMIN_PASSWORD 环境变量" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (!verifyPassword(request)) {
    log.respond(401, { reason: "unauthorized_manage" });
    return unauthorized();
  }

  let body: {
    action?: "rename-series" | "update-photo";
    // rename-series
    fromSeries?: string;
    toSeries?: string;
    // update-photo
    key?: string;
    tags?: string[];
    title?: string;
    description?: string;
    featured?: boolean;
  };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    log.respond(400, { reason: "invalid_json" });
    return new Response(JSON.stringify({ error: "请求体不是有效 JSON" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  // —— 重命名系列：迁移对象前缀 + 同步更新元数据里的 key 与 series ——
  if (body.action === "rename-series") {
    const fromSeries = sanitizeSegment(String(body.fromSeries ?? ""));
    const toSeries = sanitizeSegment(String(body.toSeries ?? ""));

    if (!fromSeries || !toSeries || fromSeries === toSeries || fromSeries.includes("..") || toSeries.includes("..")) {
      log.respond(400, { reason: "invalid_series_name" });
      return new Response(JSON.stringify({ error: "系列名无效或相同" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    try {
      const objects = await listAllPhotoObjects();
      const affected = objects.filter((item) => item.series === fromSeries);

      if (affected.length === 0) {
        return new Response(JSON.stringify({ error: `系列「${fromSeries}」不存在` }), {
          status: 404,
          headers: { "Content-Type": "application/json" },
        });
      }

      const items = affected.map((item) => ({
        fromKey: item.key,
        toKey: `${toSeries}/${item.fileName}`,
      }));

      const moved = await movePhotoObjects(items);

      const allMeta = await readPhotoMeta();
      for (const [oldKey, newKey] of Object.entries(moved)) {
        if (oldKey in allMeta) {
          allMeta[newKey] = { ...allMeta[oldKey] };
          delete allMeta[oldKey];
        }
      }
      await writePhotoMeta(allMeta);

      log.respond(200, { reason: "series_renamed", from: fromSeries, to: toSeries, moved: moved.length });
      return new Response(JSON.stringify({ ok: true, moved: moved.length }), {
        headers: { "Content-Type": "application/json" },
      });
    } catch (error) {
      log.error("photos_manage.rename_error", error, {});
      log.respond(500, { reason: "rename_failed" });
      return new Response(JSON.stringify({ error: error instanceof Error ? error.message : "重命名失败" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }
  }

  // —— 更新单张照片的标签 / 标题 ——
  if (body.action === "update-photo") {
    const key = String(body.key ?? "");
    if (!key || key.includes("..") || !isPhotoKey(key)) {
      log.respond(400, { reason: "invalid_key" });
      return new Response(JSON.stringify({ error: "无效的文件 key" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    const tags = Array.isArray(body.tags)
      ? body.tags.map((tag) => sanitizeSegment(String(tag))).filter((tag, index, list) => tag && list.indexOf(tag) === index)
      : undefined;
    const title = body.title !== undefined ? sanitizeSegment(String(body.title)) : undefined;
    // 描述：保留换行，只清理控制字符，不做文件名级消毒
    const description =
      body.description !== undefined
        ? String(body.description).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim()
        : undefined;

    try {
      const allMeta = await readPhotoMeta();

      if (!(key in allMeta)) {
        allMeta[key] = {};
      }

      if (tags !== undefined) {
        allMeta[key].tags = tags.length > 0 ? tags : undefined;
      }
      if (title !== undefined) {
        allMeta[key].title = title || undefined;
      }
      if (description !== undefined) {
        allMeta[key].description = description || undefined;
      }
      if (body.featured !== undefined) {
        allMeta[key].featured = body.featured === true ? true : undefined;
      }

      await writePhotoMeta(allMeta);

      log.respond(200, { reason: "photo_updated", key });
      return new Response(
        JSON.stringify({
          ok: true,
          meta: allMeta[key],
          echo: {
            receivedTitle: title,
            receivedDescription: description,
            receivedTags: tags,
            receivedFeatured: body.featured,
          },
        }),
        {
          headers: { "Content-Type": "application/json" },
        },
      );
    } catch (error) {
      log.error("photos_manage.update_error", error, {});
      log.respond(500, { reason: "update_failed" });
      return new Response(JSON.stringify({ error: "更新失败" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }
  }

  log.respond(400, { reason: "unknown_action" });
  return new Response(JSON.stringify({ error: "未知操作" }), {
    status: 400,
    headers: { "Content-Type": "application/json" },
  });
};
