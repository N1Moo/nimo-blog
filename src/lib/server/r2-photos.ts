import { S3Client, ListObjectsV2Command, PutObjectCommand, DeleteObjectCommand, GetObjectCommand, CopyObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { readEnv } from "./env.js";

export type R2PhotoObject = {
  key: string;
  series: string;
  fileName: string;
  size: number;
  lastModified: string;
  publicUrl: string;
};

const R2_ACCOUNT_ID = (): string => readEnv("R2_ACCOUNT_ID");
const R2_ACCESS_KEY_ID = (): string => readEnv("R2_ACCESS_KEY_ID");
const R2_SECRET_ACCESS_KEY = (): string => readEnv("R2_SECRET_ACCESS_KEY");
const R2_BUCKET = (): string => readEnv("R2_BUCKET");
const R2_PUBLIC_BASE = (): string => readEnv("R2_PUBLIC_BASE").replace(/\/+$/, "");

export const isR2Configured = () =>
  Boolean(R2_ACCOUNT_ID() && R2_ACCESS_KEY_ID() && R2_SECRET_ACCESS_KEY() && R2_BUCKET() && R2_PUBLIC_BASE());

export const getClient = () =>
  new S3Client({
    region: "auto",
    endpoint: `https://${R2_ACCOUNT_ID()}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: R2_ACCESS_KEY_ID(),
      secretAccessKey: R2_SECRET_ACCESS_KEY(),
    },
  });

// 系列名 = 对象 key 的第一级文件夹；根目录文件归入未分组
export const seriesFromKey = (key: string) => {
  const firstSlash = key.indexOf("/");
  if (firstSlash <= 0) {
    return "未分组";
  }
  return key.slice(0, firstSlash);
};

export const publicUrlFor = (key: string) => `${R2_PUBLIC_BASE()}/${key.split("/").map(encodeURIComponent).join("/")}`;

const PHOTO_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif"];

export const isPhotoKey = (key: string) => {
  const lower = key.toLowerCase();
  return PHOTO_EXTENSIONS.some((ext) => lower.endsWith(ext));
};

export async function listAllPhotoObjects(): Promise<R2PhotoObject[]> {
  if (!isR2Configured()) {
    throw new Error("R2 未配置，请设置 R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / R2_BUCKET / R2_PUBLIC_BASE");
  }

  const client = getClient();
  const objects: R2PhotoObject[] = [];
  let continuationToken: string | undefined;

  do {
    const response = await client.send(
      new ListObjectsV2Command({
        Bucket: R2_BUCKET(),
        ContinuationToken: continuationToken,
      }),
    );

    for (const item of response.Contents ?? []) {
      const key = item.Key ?? "";
      if (!key || key.endsWith("/") || !isPhotoKey(key)) {
        continue;
      }

      objects.push({
        key,
        series: seriesFromKey(key),
        fileName: key.slice(key.lastIndexOf("/") + 1),
        size: item.Size ?? 0,
        lastModified: (item.LastModified ?? new Date()).toISOString(),
        publicUrl: publicUrlFor(key),
      });
    }

    continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined;
  } while (continuationToken);

  return objects;
}

export async function putPhotoObject(key: string, body: Uint8Array, contentType: string) {
  if (!isR2Configured()) {
    throw new Error("R2 未配置");
  }

  const client = getClient();
  await client.send(
    new PutObjectCommand({
      Bucket: R2_BUCKET(),
      Key: key,
      Body: body,
      ContentType: contentType,
      CacheControl: "public, max-age=31536000, immutable",
    }),
  );

  return publicUrlFor(key);
}

export async function deletePhotoObject(key: string) {
  if (!isR2Configured()) {
    throw new Error("R2 未配置");
  }

  const client = getClient();
  await client.send(
    new DeleteObjectCommand({
      Bucket: R2_BUCKET(),
      Key: key,
    }),
  );
}

// 浏览器直传凭证：绕过 Vercel 函数 4.5MB 请求体限制，照片从浏览器 PUT 直传 R2
export async function createPresignedUpload(key: string, contentType: string) {
  if (!isR2Configured()) {
    throw new Error("R2 未配置");
  }

  const client = getClient();
  const url = await getSignedUrl(
    client,
    new PutObjectCommand({
      Bucket: R2_BUCKET(),
      Key: key,
      ContentType: contentType,
      CacheControl: "public, max-age=31536000, immutable",
    }),
    { expiresIn: 600 },
  );

  return { url, fields: {} as Record<string, string> };
}

// 批量移动照片（重命名系列 = 把旧文件夹下所有对象复制到新前缀再删除旧对象）
// 返回实际迁移的 key 映射 oldKey -> newKey
export async function movePhotoObjects(
  items: Array<{ fromKey: string; toKey: string }>,
): Promise<Record<string, string>> {
  if (!isR2Configured()) {
    throw new Error("R2 未配置");
  }

  const client = getClient();
  const moved: Record<string, string> = {};

  for (const { fromKey, toKey } of items) {
    if (fromKey === toKey) {
      moved[fromKey] = toKey;
      continue;
    }

    await client.send(
      new CopyObjectCommand({
        Bucket: R2_BUCKET(),
        CopySource: `${R2_BUCKET()}/${fromKey.split("/").map(encodeURIComponent).join("/")}`,
        Key: toKey,
        MetadataDirective: "COPY",
        CacheControl: "public, max-age=31536000, immutable",
      }),
    );
    await client.send(new DeleteObjectCommand({ Bucket: R2_BUCKET(), Key: fromKey }));
    moved[fromKey] = toKey;
  }

  return moved;
}

// 元数据文件存放在桶内固定路径，随照片上传/删除同步维护
export type PhotoMeta = {
  camera?: string;
  lens?: string;
  aperture?: string;
  shutter?: string;
  iso?: string;
  focalLength?: string;
  width?: number;
  height?: number;
  sizeBytes?: number;
  takenAt?: string;
  title?: string;
  description?: string;
  featured?: boolean;
  tags?: string[];
};

const META_KEY = "_metadata/photos.json";

export async function readPhotoMeta(): Promise<Record<string, PhotoMeta>> {
  if (!isR2Configured()) {
    return {};
  }

  const client = getClient();
  try {
    const response = await client.send(
      new GetObjectCommand({
        Bucket: R2_BUCKET(),
        Key: META_KEY,
      }),
    );
    const text = await response.Body!.transformToString();
    return JSON.parse(text) as Record<string, PhotoMeta>;
  } catch {
    // 首次使用时文件不存在
    return {};
  }
}

export async function writePhotoMeta(meta: Record<string, PhotoMeta>) {
  if (!isR2Configured()) {
    throw new Error("R2 未配置");
  }

  const client = getClient();
  await client.send(
    new PutObjectCommand({
      Bucket: R2_BUCKET(),
      Key: META_KEY,
      Body: JSON.stringify(meta, null, 2),
      ContentType: "application/json",
      CacheControl: "no-store",
    }),
  );
}
