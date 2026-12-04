import React, { useCallback, useEffect, useState } from "react";

type PhotoMeta = {
  camera?: string;
  title?: string;
  description?: string;
  featured?: boolean;
  tags?: string[];
  takenAt?: string;
};

type PhotoEntry = {
  key: string;
  series: string;
  fileName: string;
  publicUrl: string;
  meta: PhotoMeta | null;
};

type SeriesGroup = { series: string; count: number };

const inputClassName =
  "w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none transition focus:border-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:focus:border-neutral-300";

const PhotoManager: React.FC<{ password: string }> = ({ password }) => {
  const [photos, setPhotos] = useState<PhotoEntry[]>([]);
  const [series, setSeries] = useState<SeriesGroup[]>([]);
  const [filterSeries, setFilterSeries] = useState<string>("__all");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // 编辑状态
  const [renamingFrom, setRenamingFrom] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [tagDraft, setTagDraft] = useState("");
  const [editTags, setEditTags] = useState<string[]>([]);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editFeatured, setEditFeatured] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/photos-list", { cache: "no-store" });
      const data = await response.json();
      setSeries(data.series ?? []);
      setPhotos(data.photos ?? []);
    } catch {
      setError("加载照片列表失败");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const runAction = useCallback(
    async (action: () => Promise<void>, successMessage: string) => {
      setBusy(true);
      setError(null);
      setMessage(null);
      try {
        await action();
        setMessage(successMessage);
        await load();
      } catch (actionError) {
        setError(actionError instanceof Error ? actionError.message : "操作失败");
      } finally {
        setBusy(false);
      }
    },
    [load],
  );

  const renameSeries = useCallback(
    (from: string, to: string) =>
      runAction(async () => {
        const response = await fetch("/api/photos-upload", {
          method: "PATCH",
          headers: { "Content-Type": "application/json", "x-admin-password": password },
          body: JSON.stringify({ action: "rename-series", fromSeries: from, toSeries: to }),
        });
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(data?.error || "重命名失败");
        }
        setRenamingFrom(null);
      }, `系列已重命名：${from} → ${to}`),
    [password, runAction],
  );

  const savePhoto = useCallback(
    (key: string) =>
      runAction(async () => {
        const response = await fetch("/api/photos-upload", {
          method: "PATCH",
          headers: { "Content-Type": "application/json", "x-admin-password": password },
          body: JSON.stringify({ action: "update-photo", key, tags: editTags, title: editTitle, description: editDescription, featured: editFeatured }),
        });
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(data?.error || "更新失败");
        }
        setEditingKey(null);
      }, "照片信息已更新"),
    [password, editTags, editTitle, editDescription, editFeatured, runAction],
  );

  const deletePhoto = useCallback(
    (key: string, fileName: string) =>
      runAction(async () => {
        const response = await fetch("/api/photos-upload", {
          method: "DELETE",
          headers: { "Content-Type": "application/json", "x-admin-password": password },
          body: JSON.stringify({ key }),
        });
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(data?.error || "删除失败");
        }
      }, `已删除：${fileName}`),
    [password, runAction],
  );

  const startEdit = (photo: PhotoEntry) => {
    setEditingKey(photo.key);
    setEditTags(photo.meta?.tags ?? []);
    setEditTitle(photo.meta?.title ?? "");
    setEditDescription(photo.meta?.description ?? "");
    setEditFeatured(photo.meta?.featured === true);
    setTagDraft("");
  };

  const addEditTag = () => {
    const value = tagDraft.trim().replace(/[\\/:*?"<>|#%]/g, "");
    if (!value) {
      return;
    }
    setEditTags((current) => (current.includes(value) ? current : [...current, value]));
    setTagDraft("");
  };

  const filtered = filterSeries === "__all" ? photos : photos.filter((photo) => photo.series === filterSeries);

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-10">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-medium tracking-tight text-neutral-900 dark:text-neutral-50">照片管理</h1>
        <button
          type="button"
          onClick={load}
          disabled={busy}
          className="rounded-full border border-neutral-300 px-4 py-1.5 text-xs text-neutral-600 transition hover:border-neutral-900 hover:text-neutral-900 disabled:opacity-40 dark:border-neutral-700 dark:text-neutral-400 dark:hover:border-neutral-100 dark:hover:text-neutral-100"
        >
          刷新列表
        </button>
      </div>

      {message ? (
        <div className="mt-4 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700 dark:border-green-900 dark:bg-green-950/40 dark:text-green-300">
          {message}
        </div>
      ) : null}
      {error ? (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </div>
      ) : null}

      {/* 系列重命名 */}
      <section className="mt-8">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
          系列重命名
        </h2>
        <div className="mt-3 grid gap-2">
          {series.map((group) =>
            renamingFrom === group.series ? (
              <div key={group.series} className="flex items-center gap-2 rounded-lg border border-neutral-300 p-3 dark:border-neutral-700">
                <span className="text-sm text-neutral-500">{group.series}</span>
                <span className="text-neutral-300">→</span>
                <input
                  type="text"
                  value={renameValue}
                  onChange={(event) => setRenameValue(event.target.value)}
                  className="min-w-0 flex-1 rounded border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100"
                  placeholder="新系列名"
                  autoFocus
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => renameSeries(group.series, renameValue)}
                  className="rounded-full bg-[var(--site-ink)] px-4 py-1.5 text-xs font-medium text-[var(--site-bg)] disabled:opacity-40"
                >
                  确认
                </button>
                <button
                  type="button"
                  onClick={() => setRenamingFrom(null)}
                  className="rounded-full border border-neutral-300 px-4 py-1.5 text-xs dark:border-neutral-600"
                >
                  取消
                </button>
              </div>
            ) : (
              <div key={group.series} className="flex items-center justify-between gap-3 rounded-lg border border-neutral-200 px-4 py-2.5 dark:border-neutral-800">
                <span className="text-sm text-neutral-700 dark:text-neutral-300">
                  {group.series}
                  <span className="ml-2 text-xs tabular-nums text-neutral-400">{group.count} 张</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setRenamingFrom(group.series);
                    setRenameValue(group.series);
                  }}
                  className="text-xs text-neutral-500 transition hover:text-neutral-900 dark:hover:text-neutral-100"
                >
                  重命名
                </button>
              </div>
            ),
          )}
        </div>
      </section>

      {/* 照片列表 */}
      <section className="mt-10">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
            照片
          </h2>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setFilterSeries("__all")}
              className={`rounded-full px-3 py-1 text-xs transition ${
                filterSeries === "__all"
                  ? "bg-[var(--site-ink)] text-[var(--site-bg)] hover:opacity-85"
                  : "border border-neutral-200 text-neutral-500 dark:border-neutral-700 dark:text-neutral-400"
              }`}
            >
              全部
            </button>
            {series.map((group) => (
              <button
                key={group.series}
                type="button"
                onClick={() => setFilterSeries(group.series)}
                className={`rounded-full px-3 py-1 text-xs transition ${
                  filterSeries === group.series
                    ? "bg-[var(--site-ink)] text-[var(--site-bg)] hover:opacity-85"
                    : "border border-neutral-200 text-neutral-500 dark:border-neutral-700 dark:text-neutral-400"
                }`}
              >
                {group.series}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((photo) => (
            <div
              key={photo.key}
              className={`overflow-hidden rounded-xl border transition ${
                editingKey === photo.key
                  ? "border-[var(--site-ink)]"
                  : "border-neutral-200 dark:border-neutral-800"
              }`}
            >
              {/* 缩略图：点击可直接预览大图 */}
              <a
                href={photo.publicUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="block aspect-[3/2] overflow-hidden bg-neutral-100 dark:bg-neutral-900"
              >
                <img
                  src={photo.publicUrl}
                  alt={photo.fileName}
                  loading="lazy"
                  className="h-full w-full object-cover transition duration-500 hover:scale-[1.03]"
                />
              </a>

              {editingKey === photo.key ? (
                <div className="grid gap-3 p-4">
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(event) => setEditTitle(event.target.value)}
                    className={inputClassName}
                    placeholder="标题（默认显示文件名）"
                  />
                  <textarea
                    value={editDescription}
                    onChange={(event) => setEditDescription(event.target.value)}
                    className={`${inputClassName} min-h-[72px] resize-y`}
                    placeholder="照片描述（可选，显示在灯箱中，支持多行）"
                  />
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-300 px-3 py-2 dark:border-neutral-700">
                    {editTags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[var(--site-ink)] px-2.5 py-0.5 text-xs text-[var(--site-bg)]"
                      >
                        {tag}
                        <button
                          type="button"
                          onClick={() => setEditTags((current) => current.filter((item) => item !== tag))}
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
                          addEditTag();
                        }
                      }}
                      onBlur={addEditTag}
                      className="min-w-[100px] flex-1 border-0 bg-transparent text-sm outline-none dark:text-neutral-100"
                      placeholder="输入标签，回车添加"
                    />
                  </div>
                  <label className="flex cursor-pointer items-center gap-2.5 text-sm text-neutral-700 dark:text-neutral-300">
                    <input
                      type="checkbox"
                      checked={editFeatured}
                      onChange={(event) => setEditFeatured(event.target.checked)}
                      className="h-4 w-4 accent-[var(--site-ink)]"
                    />
                    设为精选作品（显示在相册页「精选」栏）
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => savePhoto(photo.key)}
                      className="rounded-full bg-[var(--site-ink)] px-5 py-1.5 text-xs font-medium text-[var(--site-bg)] disabled:opacity-40"
                    >
                      保存
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingKey(null)}
                      className="rounded-full border border-neutral-300 px-5 py-1.5 text-xs dark:border-neutral-600"
                    >
                      取消
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-4">
                  <p className="truncate text-sm font-medium text-neutral-800 dark:text-neutral-200">
                    {photo.meta?.title || photo.fileName.replace(/\.[^.]+$/, "")}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-neutral-400">
                    {photo.series} · {photo.meta?.camera || "无 EXIF"}
                  </p>
                  {(photo.meta?.tags?.length ?? 0) > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {photo.meta!.tags!.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full border border-neutral-200 px-2 py-0.5 text-[10px] text-neutral-500 dark:border-neutral-700 dark:text-neutral-400"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  <div className="mt-3 flex gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => startEdit(photo)}
                      className="text-neutral-500 transition hover:text-neutral-900 dark:hover:text-neutral-100"
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (confirm(`确定删除「${photo.fileName}」？此操作不可恢复。`)) {
                          deletePhoto(photo.key, photo.fileName);
                        }
                      }}
                      className="text-red-500 transition hover:text-red-700 disabled:opacity-40"
                    >
                      删除
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};

export default PhotoManager;
