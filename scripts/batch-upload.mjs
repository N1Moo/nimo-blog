#!/usr/bin/env node
// 批量上传本地照片文件夹到 R2（经站点上传接口）
// 用法：
//   node scripts/batch-upload.mjs --dir "D:\照片" --password "管理密码" [--base https://nimo-blog.vercel.app] [--series-mapping]
// 目录结构约定：--dir 下每个子文件夹 = 一个系列；根目录直属文件归入 --default-series（默认「未分组」）
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, basename, extname } from "node:path";

const args = process.argv.slice(2);
const getArg = (name) => {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : undefined;
};

const dir = getArg("--dir");
const password = getArg("--password");
const base = (getArg("--base") || "https://nimo-blog.vercel.app").replace(/\/+$/, "");
const defaultSeries = getArg("--default-series") || "未分组";

if (!dir || !password) {
  console.error("用法: node scripts/batch-upload.mjs --dir <照片根目录> --password <管理密码> [--base <站点地址>] [--default-series <名称>]");
  process.exit(1);
}

const PHOTO_EXT = [".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif"];
const isPhoto = (name) => PHOTO_EXT.includes(extname(name).toLowerCase());

// 列出目录内容（文件/子文件夹）
const listDir = (path) => {
  try {
    return readdirSync(path, { withFileTypes: true });
  } catch {
    return [];
  }
};

// 收集任务：{ series, filePath }
const tasks = [];
const rootDirents = listDir(dir);
if (rootDirents.length === 0) {
  console.error("目录为空或不可读:", dir);
  process.exit(1);
}

for (const dirent of rootDirents) {
  const fullPath = join(dir, dirent.name);
  if (dirent.isDirectory()) {
    for (const sub of listDir(fullPath)) {
      if (sub.isFile() && isPhoto(sub.name)) {
        tasks.push({ series: dirent.name, filePath: join(fullPath, sub.name) });
      }
    }
  } else if (dirent.isFile() && isPhoto(dirent.name)) {
    tasks.push({ series: defaultSeries, filePath: fullPath });
  }
}

if (tasks.length === 0) {
  console.error("没有找到照片文件");
  process.exit(1);
}

console.log(`共 ${tasks.length} 张照片待上传\n`);

const sanitize = (value) => value.replace(/[\\/:*?"<>|#%]/g, "").replace(/\s+/g, "-").trim();

let ok = 0;
let fail = 0;
let index = 0;

for (const task of tasks) {
  index += 1;
  const fileName = basename(task.filePath);
  const label = `[${index}/${tasks.length}] ${task.series}/${fileName}`;

  try {
    // 1. 读文件与本地 EXIF（走 Node 端，直接传元数据给服务端登记）
    const fileBuffer = readFileSync(task.filePath);
    const contentType =
      extname(fileName).toLowerCase() === ".png" ? "image/png"
      : extname(fileName).toLowerCase() === ".webp" ? "image/webp"
      : "image/jpeg";

    // 2. 申请直传凭证
    const presignResponse = await fetch(`${base}/api/photos-upload`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-admin-password": password,
      },
      body: JSON.stringify({
        series: task.series,
        tags: [],
        files: [{ fileName, contentType, size: fileBuffer.length, meta: {} }],
      }),
    });

    const presignData = await presignResponse.json();
    if (!presignResponse.ok || !presignData.issued?.[0]) {
      throw new Error(presignData?.error || presignData?.failed?.[0]?.reason || `凭证申请失败 (${presignResponse.status})`);
    }

    const issued = presignData.issued[0];

    // 3. PUT 直传 R2
    const putResponse = await fetch(issued.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": contentType },
      body: fileBuffer,
    });

    if (!putResponse.ok) {
      throw new Error(`R2 直传失败 (${putResponse.status})`);
    }

    ok += 1;
    console.log(`✓ ${label}`);
  } catch (error) {
    fail += 1;
    console.log(`✗ ${label} — ${error.message}`);
  }
}

console.log(`\n完成：成功 ${ok}，失败 ${fail}`);
if (fail > 0) process.exit(1);