import { listAllPhotoObjects, readPhotoMeta, type PhotoMeta } from "../../lib/server/r2-photos.js";
import { createServerRequestLog } from "../../lib/server/request-log.js";

export type PhotoSeriesGroup = {
  series: string;
  count: number;
};

export type PhotoEntry = {
  key: string;
  series: string;
  fileName: string;
  publicUrl: string;
  lastModified: string;
  meta: PhotoMeta | null;
};

export type PhotosListResponse = {
  series: PhotoSeriesGroup[];
  photos: PhotoEntry[];
};

export const GET = async ({ request }: { request: Request }) => {
  const log = createServerRequestLog("api.photos-list", request, {});

  try {
    const objects = await listAllPhotoObjects();
    objects.sort((left, right) => left.key.localeCompare(right.key));

    const metaMap = await readPhotoMeta();

    const seriesMap = new Map<string, number>();
    for (const item of objects) {
      seriesMap.set(item.series, (seriesMap.get(item.series) ?? 0) + 1);
    }

    const series: PhotoSeriesGroup[] = [...seriesMap.entries()]
      .map(([name, count]) => ({ series: name, count }))
      .sort((left, right) => right.count - left.count);

    const payload: PhotosListResponse = {
      series,
      photos: objects.map(({ key, series: itemSeries, fileName, publicUrl, lastModified }) => ({
        key,
        series: itemSeries,
        fileName,
        publicUrl,
        lastModified,
        meta: metaMap[key] ?? null,
      })),
    };

    log.respond(200, { reason: "photos_list_success", items: objects.length, series: series.length });

    return new Response(JSON.stringify(payload), {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=30",
        "CDN-Cache-Control": "public, max-age=60",
      },
    });
  } catch (error) {
    log.error("photos_list.error", error, {});
    log.respond(500, { reason: "photos_list_failed" });

    return new Response(
      JSON.stringify({
        error: "获取照片列表失败",
        message: error instanceof Error ? error.message : "未知错误",
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store, max-age=0",
        },
      },
    );
  }
};
