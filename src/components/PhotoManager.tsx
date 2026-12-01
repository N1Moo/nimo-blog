import React, { useCallback, useEffect, useState } from "react";

type PhotoMeta = {
  camera?: string;
  title?: string;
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

const PhotoManager: React.FC = () => {
  const [password, setPassword] = useState("");
  const [verified, setVerified] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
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
    if (verified) {
      load();
    }
  }, [verified, load]);

  const verify = useCallback(async () => {
    setVerifyError(null);
    try {
      // 用一次 PATCH 无操作请求验证密码
      const probe = await fetch("/api/photos-upload", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-admin-password": password },
        body: JSON.stringify({ action: "update-photo", key: "__probe__", tags: [] }),
      });
      if (probe.status === 401) {
        setVerifyError("密码错误");
        return;
      }
      if (probe.status === 500) {
        setVerifyError("服务端未配置 PHOTOS_ADMIN_PASSWORD");
        return;
      }
      setVerified(true);
    } catch {
      setVerifyError("验证请求失败");
    }
  }, [password]);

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
          body: JSON.stringify({ action: "update-photo", key, tags: editTags, title: editTitle }),
        });
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(data?.error || "更新失败");
        }
        setEditingKey(null);
      }, "照片信息已更新"),
    [password, editTags, editTitle, runAction],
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

  if (!verified) {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-16">
        <h1 className="text-xl font-medium text-neutral-900 dark:text-neutral-50">照片管理</h1>
        <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">
          输入管理密码以重命名系列、编辑标签、删除照片。
        </p>
        <div className="mt-6 grid gap-3">
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && verify()}
            className={inputClassName}
            placeholder="管理密码"
            autoComplete="current-password"
          />
          <button
            type="button"
            onClick={verify}
            className="rounded-full bg-neutral-900 px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-neutral-700 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
          >
            进入管理
          </button>
          {verifyError ? <p className="text-sm text-red-600 dark:text-red-300">{verifyError}</p> : null}
        </div>
      </div>
    );
  }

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
                  className="rounded-full bg-neutral-900 px-4 py-1.5 text-xs font-medium text-white disabled:opacity-40 dark:bg-neutral-100 dark:text-neutral-900"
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
                  ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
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
                    ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                    : "border border-neutral-200 text-neutral-500 dark:border-neutral-700 dark:text-neutral-400"
                }`}
              >
                {group.series}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid gap-3">
          {filtered.map((photo) => (
            <div key={photo.key} className="rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
              {editingKey === photo.key ? (
                <div className="grid gap-3">
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(event) => setEditTitle(event.target.value)}
                    className={inputClassName}
                    placeholder="标题（默认显示文件名）"
                  />
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-300 px-3 py-2 dark:border-neutral-700">
                    {editTags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1.5 rounded-full bg-neutral-900 px-2.5 py-0.5 text-xs text-white dark:bg-neutral-100 dark:text-neutral-900"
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
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => savePhoto(photo.key)}
                      className="rounded-full bg-neutral-900 px-5 py-1.5 text-xs font-medium text-white disabled:opacity-40 dark:bg-neutral-100 dark:text-neutral-900"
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
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-neutral-800 dark:text-neutral-200">
                      {photo.meta?.title || photo.fileName.replace(/\.[^.]+$/, "")}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-neutral-400">
                      {photo.series} · {photo.meta?.camera || "无 EXIF"}
                      {(photo.meta?.tags?.length ?? 0) > 0 ? ` · ${photo.meta!.tags!.join("、")}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-3 text-xs">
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
