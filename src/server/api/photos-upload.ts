import { putPhotoObject, isPhotoKey, seriesFromKey, readPhotoMeta, writePhotoMeta, type PhotoMeta } from "../../lib/server/r2-photos.js";
import { readEnv } from "../../lib/server/env.js";
import { createServerRequestLog } from "../../lib/server/request-log.js";

const ADMIN_PASSWORD = (): string => readEnv("PHOTOS_ADMIN_PASSWORD");
const MAX_FILE_BYTES = 25 * 1024 * 1024;

// 服务端解析 EXIF，写入桶内元数据文件，前端列表接口直接返回，网格无需二次下载原图
const formatShutter = (value: number | undefined) => {
  if (!value || value <= 0) {
    return null;
  }
  if (value >= 1) {
    return `${value}s`;
  }
  return `1/${Math.round(1 / value)}s`;
};

const extractExifMeta = async (buffer: Uint8Array): Promise<PhotoMeta> => {
  try {
    const exifr = (await import("exifr")).default;
    const meta = await exifr.parse(buffer, {
      pick: ["Make", "Model", "LensModel", "FNumber", "ExposureTime", "ISO", "DateTimeOriginal", "FocalLength", "ExifImageWidth", "ExifImageHeight"],
    });

    if (!meta) {
      return {};
    }

    const make = typeof meta.Make === "string" ? meta.Make.trim() : "";
    const model = typeof meta.Model === "string" ? meta.Model.trim() : "";
    // 相机名去掉品牌前缀（如 "NIKON CORPORATION NIKON Z50_2" → "NIKON Z50_2"）
    let camera = [make, model]
      .filter((part, index, list) => part && list.indexOf(part) === index)
      .join(" ")
      .trim();
    if (model && camera.startsWith(model)) {
      camera = model;
    }

    const takenAt =
      meta.DateTimeOriginal instanceof Date && !Number.isNaN(meta.DateTimeOriginal.getTime())
        ? meta.DateTimeOriginal.toISOString()
        : undefined;

    const focal =
      typeof meta.FocalLength === "number" && meta.FocalLength > 0 ? `${Math.round(meta.FocalLength)}mm` : undefined;
    const width = typeof meta.ExifImageWidth === "number" && meta.ExifImageWidth > 0 ? meta.ExifImageWidth : undefined;
    const height =
      typeof meta.ExifImageHeight === "number" && meta.ExifImageHeight > 0 ? meta.ExifImageHeight : undefined;

    return {
      camera: camera || undefined,
      lens: typeof meta.LensModel === "string" && meta.LensModel.trim() ? meta.LensModel.trim() : undefined,
      aperture: typeof meta.FNumber === "number" ? `f/${meta.FNumber}` : undefined,
      shutter: formatShutter(typeof meta.ExposureTime === "number" ? meta.ExposureTime : undefined) ?? undefined,
      iso: typeof meta.ISO === "number" ? `ISO${meta.ISO}` : undefined,
      focalLength: focal,
      width,
      height,
      takenAt,
    };
  } catch {
    return {};
  }
};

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
    log.respond(401, { reason: "unauthorized_upload" });
    return unauthorized();
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    log.respond(400, { reason: "invalid_form_data" });
    return new Response(JSON.stringify({ error: "请求体不是有效的表单数据" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const series = sanitizeSegment(String(formData.get("series") ?? "未分组")) || "未分组";
  const files = formData.getAll("files").filter((item): item is File => item instanceof File);

  if (files.length === 0) {
    log.respond(400, { reason: "no_files" });
    return new Response(JSON.stringify({ error: "没有收到文件" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const uploaded: Array<{ key: string; publicUrl: string }> = [];
  const failed: Array<{ fileName: string; reason: string }> = [];

  // 标签：逗号/顿号/空白分隔，去重去空
  const tags = String(formData.get("tags") ?? "")
    .split(/[,，、\s]+/)
    .map((tag) => sanitizeSegment(tag))
    .filter((tag, index, list) => tag && list.indexOf(tag) === index);

  for (const file of files) {
    try {
      if (file.size > MAX_FILE_BYTES) {
        failed.push({ fileName: file.name, reason: `超过 ${MAX_FILE_BYTES / 1024 / 1024}MB 上限` });
        continue;
      }

      const safeName = sanitizeSegment(file.name);
      if (!safeName || !isPhotoKey(safeName)) {
        failed.push({ fileName: file.name, reason: "不是支持的图片格式" });
        continue;
      }

      const key = `${series}/${safeName}`;
      const buffer = new Uint8Array(await file.arrayBuffer());
      const publicUrl = await putPhotoObject(key, buffer, file.type || "application/octet-stream");
      uploaded.push({ key, publicUrl });

      // 解析 EXIF 并写入桶内元数据
      const exifMeta = await extractExifMeta(buffer);
      const metaEntry: PhotoMeta = { ...exifMeta, sizeBytes: file.size };
      if (tags.length > 0) {
        metaEntry.tags = tags;
      }
      if (Object.keys(metaEntry).length > 0) {
        const allMeta = await readPhotoMeta();
        allMeta[key] = { ...allMeta[key], ...metaEntry };
        await writePhotoMeta(allMeta);
      }
    } catch (error) {
      failed.push({
        fileName: file.name,
        reason: error instanceof Error ? error.message : "上传失败",
      });
    }
  }

  log.respond(200, { reason: "photos_upload_done", uploaded: uploaded.length, failed: failed.length });

  return new Response(JSON.stringify({ uploaded, failed }), {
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
    const { deletePhotoObject, readPhotoMeta, writePhotoMeta } = await import("../../lib/server/r2-photos.js");
    await deletePhotoObject(key);

    // 同步清理元数据记录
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
