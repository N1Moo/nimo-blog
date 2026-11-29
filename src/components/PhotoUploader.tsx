import React, { useCallback, useRef, useState } from "react";

type UploadResult = {
  uploaded: Array<{ key: string; publicUrl: string }>;
  failed: Array<{ fileName: string; reason: string }>;
};

const PHOTO_PATTERN = /\.(jpe?g|png|webp|avif|gif)$/i;

const PhotoUploader: React.FC = () => {
  const [password, setPassword] = useState("");
  const [series, setSeries] = useState("");
  const [tagDraft, setTagDraft] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  const addFiles = useCallback((incoming: FileList | null) => {
    if (!incoming) {
      return;
    }

    const accepted: File[] = [];
    for (const file of Array.from(incoming)) {
      if (PHOTO_PATTERN.test(file.name)) {
        accepted.push(file);
      }
    }

    setFiles((current) => [...current, ...accepted]);
  }, []);

  const upload = useCallback(async () => {
    if (files.length === 0 || !password.trim()) {
      setError(files.length === 0 ? "请先选择照片" : "请输入管理密码");
      return;
    }

    setUploading(true);
    setError(null);
    setResult(null);

    try {
      const formData = new FormData();
      formData.set("series", series.trim() || "未分组");
      formData.set("tags", tags.join(","));
      for (const file of files) {
        formData.append("files", file);
      }

      const response = await fetch("/api/photos-upload", {
        method: "POST",
        headers: { "x-admin-password": password },
        body: formData,
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(data?.error || `上传失败（${response.status}）`);
      }

      setResult(data as UploadResult);
      setFiles([]);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "上传失败");
    } finally {
      setUploading(false);
    }
  }, [files, password, series]);

  const totalSizeMB = files.reduce((sum, file) => sum + file.size, 0) / 1024 / 1024;

  const inputClassName =
    "w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none transition focus:border-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:focus:border-neutral-300";

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-10">
      <h1 className="text-2xl font-medium tracking-tight text-neutral-900 dark:text-neutral-50">
        照片上传
      </h1>
      <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">
        上传到 Cloudflare R2，按「系列」文件夹分组。文件夹名即相册页左侧导航的系列名。
      </p>

      <div className="mt-8 grid gap-5">
        <label className="grid gap-1.5">
          <span className="text-sm font-medium text-neutral-700 dark:text-neutral-300">管理密码</span>
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className={inputClassName}
            placeholder="PHOTOS_ADMIN_PASSWORD"
            autoComplete="current-password"
          />
        </label>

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
                className="inline-flex items-center gap-1.5 rounded-full bg-neutral-900 px-2.5 py-0.5 text-xs font-medium text-white dark:bg-neutral-100 dark:text-neutral-900"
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

        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            addFiles(event.dataTransfer.files);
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
            支持 jpg / png / webp / avif / gif，单张 ≤ 25MB
          </p>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*"
            className="hidden"
            onChange={(event) => {
              addFiles(event.target.files);
              event.target.value = "";
            }}
          />
        </div>

        {files.length > 0 ? (
          <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
            <p className="text-sm text-neutral-700 dark:text-neutral-300">
              已选 {files.length} 张，共 {totalSizeMB.toFixed(1)}MB
            </p>
            <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-xs text-neutral-500 dark:text-neutral-400">
              {files.map((file) => (
                <li key={`${file.name}-${file.lastModified}`} className="flex justify-between gap-2">
                  <span className="truncate">{file.name}</span>
                  <button
                    type="button"
                    className="shrink-0 text-red-500 hover:underline"
                    onClick={() => setFiles((current) => current.filter((item) => item !== file))}
                  >
                    移除
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <button
          type="button"
          onClick={upload}
          disabled={uploading || files.length === 0}
          className="rounded-full bg-neutral-900 px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
        >
          {uploading ? `上传中（${files.length} 张）...` : "开始上传"}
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
