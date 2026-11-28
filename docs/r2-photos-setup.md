# R2 照片作品集配置指南

相册模块已切换为 Cloudflare R2 + 前端直读 EXIF 方案。以下是上线前的配置步骤。

## 1. 开通 Cloudflare R2

1. 注册/登录 [Cloudflare Dashboard](https://dash.cloudflare.com)
2. 左侧菜单 → **R2 Object Storage** → 首次使用点 **Purchase R2**（免费计划，无需付款，免费额度：10GB 存储 + 流量免费）
3. **Create bucket**，名字如 `nimo-photos`，区域随便选（建议 APAC）

## 2. 开启公开访问

桶 → **Settings** → **Public access** → 允许 **R2.dev subdomain**（或绑定自定义域名）。
记下公开访问地址，形如 `https://pub-xxxxxx.r2.dev`。

## 3. 创建 API Token

R2 页面 → **Account API Tokens** → **Create API Token**：
- Permission: **Object Read & Write**
- Specify bucket(s): 只勾你的桶
- 创建后记下 **Access Key ID**、**Secret Access Key**
- Account ID 在 R2 概览页右侧可见

## 4. 配置 Vercel 环境变量

项目 → Settings → Environment Variables，添加 6 个（Production + Preview 都勾）：

| 变量名 | 值 |
|---|---|
| `R2_ACCOUNT_ID` | Cloudflare Account ID |
| `R2_ACCESS_KEY_ID` | API Token 的 Access Key ID |
| `R2_SECRET_ACCESS_KEY` | API Token 的 Secret Access Key |
| `R2_BUCKET` | 桶名，如 `nimo-photos` |
| `R2_PUBLIC_BASE` | 公开访问地址，如 `https://pub-xxxxxx.r2.dev` |
| `PHOTOS_ADMIN_PASSWORD` | 自定义一个强密码（上传页鉴权用） |

本地开发：在项目根目录创建 `.env` 文件写入同样内容（`.env` 已在 .gitignore 中，不会提交）。

## 5. 使用

- **上传**：访问 `https://你的域名/admin/photos`，输入密码 + 系列名（如「香港」），拖入照片上传。照片会存为 `香港/文件名.jpg`，相册页左侧导航自动出现「香港」系列。
- **浏览**：`/albums` 页面左侧为系列导航（自动按文件夹分组），右侧 3:2 作品网格；点击照片打开灯箱，自动读取原图 EXIF 显示相机/镜头/光圈/快门/ISO/拍摄日期。
- **删除**：删除照片需要去 Cloudflare R2 控制台手动删（或用 API 的 DELETE 方法，暂未做管理界面）。

## 注意事项

- **EXIF 完整性**：直出 JPG/相机原片 EXIF 才齐全；微信传图、截图、修图软件导出可能剥离 EXIF（灯箱会显示「暂无 EXIF 信息」）。
- **防盗链**：R2.dev 公开地址有速率限制且不建议生产长期使用，流量大后建议在桶 Settings 绑定自定义域名。
- **免费额度**：10GB 存储、流量免费。按单张 5MB 算约可存 2000 张。
- **旧 Google Photos 链路**：`PhotoAlbumMasonry.tsx` 与 `/api/google-photos` 保留未删，`albums.astro` 已不再引用；确认新方案稳定后可移除。

## 涉及文件

- `src/lib/server/r2-photos.ts` — R2 客户端（列表/上传/删除）
- `src/lib/server/env.ts` — 环境变量读取
- `src/server/api/photos-list.ts` — GET `/api/photos-list`
- `src/server/api/photos-upload.ts` — POST/DELETE `/api/photos-upload`（密码保护）
- `src/components/PhotoGallery.tsx` — 相册页组件（侧边栏 + 网格 + EXIF 灯箱）
- `src/components/PhotoUploader.tsx` — 上传管理页组件
- `src/pages/albums.astro` — 相册页
- `src/pages/admin/photos.astro` — 上传管理页
