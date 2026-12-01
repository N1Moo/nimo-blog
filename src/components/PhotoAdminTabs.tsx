import React, { useState } from "react";
import PhotoUploader from "./PhotoUploader";
import PhotoManager from "./PhotoManager";

const PhotoAdminTabs: React.FC = () => {
  const [tab, setTab] = useState<"upload" | "manage">("upload");

  return (
    <div>
      <div className="mx-auto flex w-full max-w-2xl gap-2 px-4 pt-8">
        <button
          type="button"
          onClick={() => setTab("upload")}
          className={`flex-1 rounded-full py-2 text-sm font-medium transition ${
            tab === "upload"
              ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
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
              ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
              : "border border-neutral-300 text-neutral-500 hover:text-neutral-900 dark:border-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-100"
          }`}
        >
          管理照片
        </button>
      </div>
      {tab === "upload" ? <PhotoUploader /> : <PhotoManager />}
    </div>
  );
};

export default PhotoAdminTabs;
