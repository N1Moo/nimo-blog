import React, { useCallback, useEffect, useState } from "react";
import PhotoUploader from "./PhotoUploader";
import PhotoManager from "./PhotoManager";

// 密码会话缓存：标签页关闭即失效，不落 localStorage
const SESSION_KEY = "photos-admin-password";

const readSession = () => {
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage.getItem(SESSION_KEY) : null;
  } catch {
    return null;
  }
};

const writeSession = (value: string) => {
  try {
    sessionStorage.setItem(SESSION_KEY, value);
  } catch {
    // SSR 或隐私模式下的无痕限制，忽略
  }
};

const clearSession = () => {
  try {
    clearSession();
  } catch {
    // 同上
  }
};

const PhotoAdminTabs: React.FC = () => {
  const [tab, setTab] = useState<"upload" | "manage">("upload");
  const [password, setPassword] = useState<string>(() => readSession() ?? "");
  const [verified, setVerified] = useState<boolean>(() => Boolean(readSession()));
  const [passwordDraft, setPasswordDraft] = useState("");
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const verify = useCallback(async () => {
    setVerifyError(null);
    try {
      // 用一次 PATCH 无操作请求验证密码
      const probe = await fetch("/api/photos-upload", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-admin-password": passwordDraft },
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

      setPassword(passwordDraft);
      writeSession(passwordDraft);
      setVerified(true);
    } catch {
      setVerifyError("验证请求失败");
    }
  }, [passwordDraft]);

  const lock = useCallback(() => {
    clearSession();
    setPassword("");
    setPasswordDraft("");
    setVerified(false);
  }, []);

  // 挂载时静默复验一次缓存的密码（服务端密码可能已更换）
  useEffect(() => {
    const cached = readSession();
    if (!cached) {
      return;
    }

    fetch("/api/photos-upload", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "x-admin-password": cached },
      body: JSON.stringify({ action: "update-photo", key: "__probe__", tags: [] }),
    }).then((probe) => {
      if (probe.status === 401) {
        clearSession();
        setPassword("");
        setVerified(false);
      }
    });
  }, []);

  return (
    <div>
      <div className="mx-auto flex w-full max-w-2xl items-center gap-2 px-4 pt-8">
        <a
          href="/albums"
          title="返回相册"
          className="shrink-0 rounded-full border border-neutral-300 px-3 py-2 text-xs text-neutral-500 transition hover:border-neutral-900 hover:text-neutral-900 dark:border-neutral-700 dark:text-neutral-400 dark:hover:border-neutral-100 dark:hover:text-neutral-100"
        >
          ← 图墙
        </a>
        <button
          type="button"
          onClick={() => setTab("upload")}
          className={`flex-1 rounded-full py-2 text-sm font-medium transition ${
            tab === "upload"
              ? "bg-[var(--site-ink)] text-[var(--site-bg)] hover:opacity-85"
              : "border border-neutral-300 text-neutral-500 hover:text-neutral-900 dark:border-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-100"
          }`}
        >
          上传照片
        </button>
        <button
          type="button"
          onClick={() => setTab("manage")}
          className={`flex-1 rounded-full py-2 text-sm font-medium transition ${
            tab === "manage"
              ? "bg-[var(--site-ink)] text-[var(--site-bg)] hover:opacity-85"
              : "border border-neutral-300 text-neutral-500 hover:text-neutral-900 dark:border-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-100"
          }`}
        >
          管理照片
        </button>
        {verified ? (
          <button
            type="button"
            onClick={lock}
            title="锁定管理功能"
            className="shrink-0 rounded-full border border-neutral-300 px-3 py-2 text-xs text-neutral-500 transition hover:border-red-400 hover:text-red-500 dark:border-neutral-700 dark:text-neutral-400"
          >
            🔒
          </button>
        ) : null}
      </div>

      {!verified ? (
        <div className="mx-auto w-full max-w-md px-4 py-10">
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            输入管理密码解锁上传与管理功能。密码在本标签页内记住，关闭标签页后需重新输入。
          </p>
          <div className="mt-5 grid gap-3">
            <input
              type="password"
              value={passwordDraft}
              onChange={(event) => setPasswordDraft(event.target.value)}
              onKeyDown={(event) => event.key === "Enter" && verify()}
              className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none transition focus:border-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:focus:border-neutral-300"
              placeholder="管理密码"
              autoComplete="current-password"
              autoFocus
            />
            <button
              type="button"
              onClick={verify}
              className="rounded-full bg-[var(--site-ink)] px-6 py-2.5 text-sm font-semibold text-[var(--site-bg)] transition hover:opacity-85"
            >
              解锁
            </button>
            {verifyError ? <p className="text-sm text-red-600 dark:text-red-300">{verifyError}</p> : null}
          </div>
        </div>
      ) : tab === "upload" ? (
        <PhotoUploader password={password} />
      ) : (
        <PhotoManager password={password} />
      )}
    </div>
  );
};

export default PhotoAdminTabs;
