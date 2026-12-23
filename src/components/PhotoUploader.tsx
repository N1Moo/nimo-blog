import React, { useCallback, useEffect, useRef, useState } from "react";
import exifr from "exifr";
import { QRCodeSVG } from "qrcode.react";

type UploadResult = {
  uploaded: Array<{ key: string; publicUrl: string }>;
  failed: Array<{ fileName: string; reason: string }>;
};

type PresignResponse = {
  issued: Array<{
    key: string;
    publicUrl: string;
    uploadUrl: string;
    fields: Record<string, string>;
  }>;
  failed: Array<{ fileName: string; reason: string }>;
};

const PHOTO_PATTERN = /\.(jpe?g|png|webp|avif|gif)$/i;

const formatShutter = (value: number | undefined) => {
  if (!value || value <= 0) {
    return undefined;
  }
  if (value >= 1) {
    return `${value}s`;
  }
  return `1/${Math.round(1 / value)}s`;
};

// 浏览器本地解析 EXIF（读本地文件，无需下载原图）
const extractExifLocal = async (file: File) => {
  try {
    const meta = await exifr.parse(await file.arrayBuffer(), {
      pick: ["Make", "Model", "LensModel", "FNumber", "ExposureTime", "ISO", "DateTimeOriginal", "FocalLength", "ExifImageWidth", "ExifImageHeight"],
    });

    if (!meta) {
      return {};
    }

    const make = typeof meta.Make === "string" ? meta.Make.trim() : "";
    const model = typeof meta.Model === "string" ? meta.Model.trim() : "";
    let camera = [make, model]
      .filter((part, index, list) => part && list.indexOf(part) === index)
      .join(" ")
      .trim();
    if (model && camera.startsWith(model)) {
      camera = model;
    }

    return {
      camera: camera || undefined,
      lens: typeof meta.LensModel === "string" && meta.LensModel.trim() ? meta.LensModel.trim() : undefined,
      aperture: typeof meta.FNumber === "number" ? `f/${meta.FNumber}` : undefined,
      shutter: formatShutter(typeof meta.ExposureTime === "number" ? meta.ExposureTime : undefined),
      iso: typeof meta.ISO === "number" ? `ISO${meta.ISO}` : undefined,
      focalLength:
        typeof meta.FocalLength === "number" && meta.FocalLength > 0
          ? `${Math.round(meta.FocalLength)}mm`
          : undefined,
      width: typeof meta.ExifImageWidth === "number" ? meta.ExifImageWidth : undefined,
      height: typeof meta.ExifImageHeight === "number" ? meta.ExifImageHeight : undefined,
      takenAt:
        meta.DateTimeOriginal instanceof Date && !Number.isNaN(meta.DateTimeOriginal.getTime())
          ? meta.DateTimeOriginal.toISOString()
          : undefined,
    };
  } catch {
    return {};
  }
};

const PhotoUploader: React.FC<{ password: string }> = ({ password }) => {
  const [series, setSeries] = useState("");
  const [neteaseBound, setNeteaseBound] = useState<boolean | null>(null);
  const [neteaseNickname, setNeteaseNickname] = useState<string | null>(null);
  const [qrCodeUrl, setQrCodeUrl] = useState<string | null>(null);
  const [qrStatus, setQrStatus] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [tagDraft, setTagDraft] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [files, setFiles] = useState<Array<{ file: File; series: string }>>([]);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const addTag = useCallback(() => {
    const value = tagDraft.trim().replace(/[\\/:*?"<>|#%]/g, "");
    if (!value) {
      return;
    }
    setTags((current) => (current.includes(value) ? current : [...current, value]));
    setTagDraft("");
  }, [tagDraft]);

  const removeTag = useCallback((tag: string) => {
    setTags((current) => current.filter((item) => item !== tag));
  }, []);

  // 网易云账号绑定：查状态 → 出二维码 → 轮询
  const loadNeteaseStatus = useCallback(async () => {
    try {
      const response = await fetch("/api/netease-auth", {
        headers: { "x-admin-password": password },
      });
      if (!response.ok) {
        setNeteaseBound(null);
        return;
      }
      const data = await response.json();
      setNeteaseBound(Boolean(data.bound));
      setNeteaseNickname(data.nickname ?? null);
    } catch {
      setNeteaseBound(null);
    }
  }, [password]);

  useEffect(() => {
    if (password) {
      loadNeteaseStatus();
    }
  }, [password, loadNeteaseStatus]);

  const startNeteaseLink = useCallback(async () => {
    setLinking(true);
    setQrStatus(null);
    try {
      const response = await fetch("/api/netease-auth", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-admin-password": password },
        body: JSON.stringify({ action: "qrcode" }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || "获取二维码失败");
      }
      setQrCodeUrl(data.qrCodeUrl);
      setQrStatus("等待扫码");

      // 轮询授权状态：首次 800 可能是网易云状态延迟，重试确认后才判过期
      let pollCount = 0;
      const pollTimer = window.setInterval(async () => {
        pollCount += 1;
        try {
          const pollResponse = await fetch("/api/netease-auth", {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-admin-password": password },
            body: JSON.stringify({ action: "poll", uniKey: data.uniKey }),
          });
          const pollData = await pollResponse.json();

          if (pollData.status === 803) {
            window.clearInterval(pollTimer);
            setQrCodeUrl(null);
            setQrStatus(null);
            setNeteaseBound(true);
            setNeteaseNickname(pollData.nickname ?? null);
            setLinking(false);
          } else if (pollData.status === 802) {
            setQrStatus("授权中...");
          } else if (pollData.error) {
            window.clearInterval(pollTimer);
            setQrCodeUrl(null);
            setQrStatus(pollData.error);
            setLinking(false);
          } else if ((pollData.status === 800 || pollData.status === 804) && pollCount >= 4) {
            window.clearInterval(pollTimer);
            setQrCodeUrl(null);
            setQrStatus("二维码已过期，请重试");
            setLinking(false);
          }
        } catch {
          // 网络抖动跳过本轮，不清除二维码
        }
      }, 3000);
    } catch (linkError) {
      setQrStatus(linkError instanceof Error ? linkError.message : "绑定失败");
      setLinking(false);
    }
  }, [password]);

  const unbindNetease = useCallback(async () => {
    await fetch("/api/netease-auth", {
      method: "DELETE",
      headers: { "x-admin-password": password },
    });
    setNeteaseBound(false);
    setNeteaseNickname(null);
  }, [password]);

  const addFiles = useCallback(
    (incoming: FileList | null, useRelativeSeries: boolean) => {
      if (!incoming) {
        return;
      }

      const accepted: Array<{ file: File; series: string }> = [];
      for (const file of Array.from(incoming)) {
        if (!PHOTO_PATTERN.test(file.name)) {
          continue;
        }

        // 文件夹选择时 webkitRelativePath = "根文件夹/子文件夹/文件名"；
        // 第一级子文件夹名作为系列名；单文件选择用当前输入的系列
        const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath ?? "";
        const segments = relative.split("/").filter(Boolean);
        const folderSeries =
          useRelativeSeries && segments.length >= 2 ? segments[segments.length - 2] : series.trim() || "未分组";
        accepted.push({ file, series: folderSeries });
      }

      setFiles((current) => [...current, ...accepted]);
    },
    [series],
  );

  const upload = useCallback(async () => {
    if (files.length === 0 || !password) {
      setError(files.length === 0 ? "请先选择照片" : "管理密码未解锁");
      return;
    }

    setUploading(true);
    setError(null);
    setResult(null);
    setProgress({ done: 0, total: files.length });

    try {
      // 1. 浏览器本地解析每张照片的 EXIF
      const fileMetas = await Promise.all(
        files.map(async (entry) => ({
          file: entry.file,
          series: entry.series,
          meta: await extractExifLocal(entry.file),
        })),
      );

      // 2. 按系列分组，逐组申请凭证并直传 R2
      const uploaded: UploadResult["uploaded"] = [];
      const failed: UploadResult["failed"] = [];
      let done = 0;

      const groups = new Map<string, typeof fileMetas>();
      for (const entry of fileMetas) {
        const key = entry.series || "未分组";
        if (!groups.has(key)) {
          groups.set(key, []);
        }
        groups.get(key)!.push(entry);
      }

      for (const [groupSeries, entries] of groups) {
        const presignResponse = await fetch("/api/photos-upload", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-admin-password": password,
          },
          body: JSON.stringify({
            series: groupSeries,
            tags,
            files: entries.map(({ file, meta }) => ({
              fileName: file.name,
              contentType: file.type || "application/octet-stream",
              size: file.size,
              meta,
            })),
          }),
        });

        const presignData = (await presignResponse.json().catch(() => null)) as
          | (PresignResponse & { error?: string })
          | null;

        if (!presignResponse.ok || !presignData) {
          for (const { file } of entries) {
            failed.push({ fileName: file.name, reason: presignData?.error || `凭证申请失败（${presignResponse.status}）` });
            done += 1;
          }
          setProgress({ done, total: fileMetas.length });
          continue;
        }

        failed.push(...presignData.failed);
        done += presignData.failed.length;

        for (const item of presignData.issued) {
          const entry = entries.find(({ file }) => {
            const safeName = file.name.replace(/[\\/:*?"<>|#%]/g, "").replace(/\s+/g, "-").trim();
            return `${groupSeries}/${safeName}` === item.key;
          });

          try {
            if (!entry) {
              throw new Error("本地文件匹配失败");
            }

            const putResponse = await fetch(item.uploadUrl, {
              method: "PUT",
              headers: {
                "Content-Type": entry.file.type || "application/octet-stream",
              },
              body: entry.file,
            });

            if (!putResponse.ok) {
              throw new Error(`R2 返回 ${putResponse.status}`);
            }

            uploaded.push({ key: item.key, publicUrl: item.publicUrl });
          } catch (uploadError) {
            failed.push({
              fileName: entry?.file.name ?? item.key,
              reason: uploadError instanceof Error ? uploadError.message : "直传失败",
            });
          } finally {
            done += 1;
            setProgress({ done, total: fileMetas.length });
          }
        }
      }

      setResult({ uploaded, failed });
      setFiles([]);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "上传失败");
    } finally {
      setUploading(false);
      setProgress(null);
    }
  }, [files, password, tags]);

  const totalSizeMB = files.reduce((sum, entry) => sum + entry.file.size, 0) / 1024 / 1024;

  const inputClassName =
    "w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none transition focus:border-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:focus:border-neutral-300";

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-10">
      <h1 className="text-2xl font-medium tracking-tight text-neutral-900 dark:text-neutral-50">
        照片上传
      </h1>
      <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">
        照片从浏览器直传 Cloudflare R2（不限制大小），EXIF 在本地解析。按「系列」文件夹分组，文件夹名即相册页左侧导航的系列名。
      </p>

      <div className="mt-8 grid gap-5">
        <label className="grid gap-1.5">
          <span className="text-sm font-medium text-neutral-700 dark:text-neutral-300">
            系列名（即 R2 文件夹名，可输入新名称创建）
          </span>
          <input
            type="text"
            value={series}
            onChange={(event) => setSeries(event.target.value)}
            className={inputClassName}
            placeholder="例如：香港 / 新疆 / 武汉"
          />
        </label>

        <div className="grid gap-1.5">
          <span className="text-sm font-medium text-neutral-700 dark:text-neutral-300">
            标签（可选，回车添加，支持多个）
          </span>
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-300 bg-white px-3 py-2 dark:border-neutral-700 dark:bg-neutral-900">
            {tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--site-ink)] px-2.5 py-0.5 text-xs font-medium text-[var(--site-bg)]"
              >
                {tag}
                <button
                  type="button"
                  onClick={() => removeTag(tag)}
                  className="text-white/70 transition hover:text-white dark:text-neutral-900/60 dark:hover:text-neutral-900"
                  aria-label={`删除标签 ${tag}`}
                >
                  ×
                </button>
              </span>
            ))}
            <input
              type="text"
              value={tagDraft}
              onChange={(event) => setTagDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  addTag();
                }
              }}
              onBlur={addTag}
              className="min-w-[120px] flex-1 border-0 bg-transparent text-sm text-neutral-900 outline-none placeholder:text-neutral-400 dark:text-neutral-100 dark:placeholder:text-neutral-500"
              placeholder={tags.length === 0 ? "例如：人像 / 樱花 / 夜景" : "继续添加..."}
            />
          </div>
        </div>

        <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-neutral-700 dark:text-neutral-300">网易云音乐账号</p>
              <p className="mt-0.5 truncate text-xs text-neutral-400 dark:text-neutral-500">
                {neteaseBound === null
                  ? "状态未知"
                  : neteaseBound
                    ? `已绑定${neteaseNickname ? `：${neteaseNickname}` : ""} · VIP 歌曲可完整播放`
                    : "未绑定 · 绑定后 VIP 歌曲可完整播放"}
              </p>
            </div>
            {neteaseBound ? (
              <button
                type="button"
                onClick={unbindNetease}
                className="shrink-0 text-xs text-red-500 transition hover:text-red-700"
              >
                解绑
              </button>
            ) : (
              <button
                type="button"
                onClick={startNeteaseLink}
                disabled={linking}
                className="shrink-0 rounded-full border border-neutral-300 px-3 py-1.5 text-xs text-neutral-600 transition hover:border-neutral-900 hover:text-neutral-900 disabled:opacity-40 dark:border-neutral-700 dark:text-neutral-400 dark:hover:border-neutral-100 dark:hover:text-neutral-100"
              >
                {linking ? "绑定中..." : "扫码绑定"}
              </button>
            )}
          </div>

          {qrCodeUrl ? (
            <div className="mt-3 grid justify-items-center gap-2">
              <div className="grid place-items-center rounded-lg bg-white p-3">
            <QRCodeSVG value={qrCodeUrl ?? ""} size={168} level="M" />
          </div>
          <a href={qrCodeUrl ?? "#"} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-500 hover:underline">
            手机上打开授权页
          </a>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">{qrStatus ?? "用网易云音乐 App 扫码授权"}</p>
            </div>
          ) : qrStatus ? (
            <p className="mt-2 text-xs text-amber-600 dark:text-amber-300">{qrStatus}</p>
          ) : null}
        </div>

        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            addFiles(event.dataTransfer.files, false);
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`cursor-pointer rounded-xl border-2 border-dashed p-10 text-center transition ${
            dragging
              ? "border-neutral-900 bg-neutral-50 dark:border-neutral-200 dark:bg-neutral-800"
              : "border-neutral-300 dark:border-neutral-700"
          }`}
        >
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            拖拽照片到这里，或点击选择文件
          </p>
          <p className="mt-1 text-xs text-neutral-400 dark:text-neutral-500">
            支持 jpg / png / webp / avif / gif，单张 ≤ 200MB
          </p>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*"
            className="hidden"
            onChange={(event) => {
              addFiles(event.target.files, false);
              event.target.value = "";
            }}
          />
        </div>

        <button
          type="button"
          onClick={() => folderInputRef.current?.click()}
          className="w-full cursor-pointer rounded-xl border border-neutral-300 px-4 py-3 text-sm text-neutral-600 transition hover:border-neutral-900 hover:text-neutral-900 dark:border-neutral-700 dark:text-neutral-400 dark:hover:border-neutral-100 dark:hover:text-neutral-100"
        >
          📁 选择整个文件夹批量上传
          <span className="mt-0.5 block text-xs text-neutral-400 dark:text-neutral-500">
            支持子文件夹：每个子文件夹自动成为一个系列（如 广州/、新疆/）
          </span>
        </button>
        <input
          ref={folderInputRef}
          type="file"
          multiple
          // @ts-expect-error webkitdirectory 为非标准属性
          webkitdirectory="true"
          accept="image/*"
          className="hidden"
          onChange={(event) => {
            addFiles(event.target.files, true);
            event.target.value = "";
          }}
        />

        {files.length > 0 ? (
          <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
            <p className="text-sm text-neutral-700 dark:text-neutral-300">
              已选 {files.length} 张，共 {totalSizeMB.toFixed(1)}MB
              {(() => {
                const groups = new Map<string, number>();
                for (const entry of files) {
                  groups.set(entry.series, (groups.get(entry.series) ?? 0) + 1);
                }
                return ` · ${groups.size} 个系列：${[...groups.entries()].map(([name, count]) => `${name}(${count})`).join("、")}`;
              })()}
            </p>
            <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-xs text-neutral-500 dark:text-neutral-400">
              {files.map((entry) => (
                <li
                  key={`${entry.file.name}-${entry.file.lastModified}-${entry.series}`}
                  className="flex justify-between gap-2"
                >
                  <span className="truncate">
                    <span className="text-neutral-400">[{entry.series}]</span> {entry.file.name}
                  </span>
                  <button
                    type="button"
                    className="shrink-0 text-red-500 hover:underline"
                    onClick={() => setFiles((current) => current.filter((item) => item !== entry))}
                  >
                    移除
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {progress ? (
          <div className="text-center text-xs text-neutral-500 dark:text-neutral-400">
            直传进度 {progress.done} / {progress.total}
          </div>
        ) : null}

        <button
          type="button"
          onClick={upload}
          disabled={uploading || files.length === 0}
          className="rounded-full bg-neutral-900 px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
        >
          {uploading ? `上传中（${progress?.done ?? 0}/${progress?.total ?? files.length}）` : "开始上传"}
        </button>

        {error ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
            {error}
          </div>
        ) : null}

        {result ? (
          <div className="rounded-lg border border-neutral-200 p-4 text-sm dark:border-neutral-800">
            <p className="font-medium text-green-700 dark:text-green-400">
              成功上传 {result.uploaded.length} 张
              {result.failed.length > 0 ? `，失败 ${result.failed.length} 张` : ""}
            </p>
            {result.failed.length > 0 ? (
              <ul className="mt-2 space-y-1 text-xs text-red-600 dark:text-red-300">
                {result.failed.map((item) => (
                  <li key={item.fileName}>
                    {item.fileName}：{item.reason}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
};

export default PhotoUploader;
