import { readEnv } from "../../lib/server/env.js";
import { createServerRequestLog } from "../../lib/server/request-log.js";

// 网易云音乐公开接口代理：匿名拉取用户公开歌单，服务端缓存 1 小时
const MUSIC_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122 Safari/537.36";
const MUSIC_REFERER = "https://music.163.com";

const neteaseFetch = async (path: string) => {
  const response = await fetch(`https://music.163.com${path}`, {
    headers: {
      "User-Agent": MUSIC_UA,
      Referer: MUSIC_REFERER,
      Cookie: "os=pc; appver=2.10.13",
    },
  });

  if (!response.ok) {
    throw new Error(`网易云音乐接口返回 ${response.status}`);
  }

  return response.json();
};

type NetEasePlaylistBrief = {
  id: number;
  name: string;
  coverImgUrl: string;
  trackCount: number;
  createTime?: number;
  description?: string;
};

type PlaylistSong = {
  id: number;
  name: string;
  artists?: Array<{ name: string }>;
  album?: { name: string; picUrl?: string };
  duration?: number;
  fee?: number;
};

// 歌曲详情批量补拉（大歌单分页时用 trackIds 补 tracks）
const fetchSongDetails = async (songIds: number[]): Promise<PlaylistSong[]> => {
  if (songIds.length === 0) {
    return [];
  }

  try {
    const idsParam = encodeURIComponent(`[${songIds.join(",")}]`);
    const data = (await neteaseFetch(`/api/song/detail?ids=${idsParam}`)) as {
      songs?: Array<{
        id: number;
        name: string;
        artists?: Array<{ name: string }>;
        album?: { name: string; picUrl?: string };
        duration?: number;
        fee?: number;
      }>;
    };

    return (data.songs ?? []).map((song) => ({
      id: song.id,
      name: song.name,
      artists: song.artists,
      album: song.album,
      duration: song.duration,
      fee: song.fee,
    }));
  } catch {
    return [];
  }
};

// 批量解析歌曲播放直链（匿名接口；VIP/无版权歌曲 url 为 null）
const resolvePlayUrls = async (songIds: number[]): Promise<Record<number, string>> => {
  if (songIds.length === 0) {
    return {};
  }

  try {
    const idsParam = encodeURIComponent(`[${songIds.join(",")}]`);
    const response = await fetch(
      `https://music.163.com/api/song/enhance/player/url?ids=${idsParam}&br=128000`,
      {
        headers: {
          "User-Agent": MUSIC_UA,
          Referer: MUSIC_REFERER,
          Cookie: "os=pc; appver=2.10.13",
        },
      },
    );

    if (!response.ok) {
      return {};
    }

    const data = (await response.json()) as {
      data?: Array<{ id: number; url: string | null; code: number }>;
    };

    const urls: Record<number, string> = {};
    for (const item of data.data ?? []) {
      if (item.url) {
        urls[item.id] = item.url.replace(/^http:/, "https:");
      }
    }
    return urls;
  } catch {
    return {};
  }
};

export const GET = async ({ request }: { request: Request }) => {
  const log = createServerRequestLog("api.netease-music", request, {});

  const uid = readEnv("NETEASE_UID");
  const requestedUid = new URL(request.url).searchParams.get("uid") ?? uid;

  if (!requestedUid || !/^\d{1,20}$/.test(requestedUid)) {
    log.respond(400, { reason: "missing_uid" });
    return new Response(
      JSON.stringify({ error: "未配置 NETEASE_UID 环境变量（网易云音乐数字 UID）" }),
      {
        status: 400,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      },
    );
  }

  try {
    // 1. 用户全部公开歌单（官方按创建时间倒序，第一个通常是「xxx喜欢的音乐」）
    const listData = (await neteaseFetch(`/api/user/playlist?uid=${requestedUid}&limit=10&offset=0`)) as {
      playlist?: NetEasePlaylistBrief[];
    };
    const playlists = (listData.playlist ?? []).slice(0, 6);

    // 2. 并发拉取每个歌单的前 10 首歌
    //    「喜欢的音乐」等大歌单的 detail 接口只返回部分 tracks，需按 trackIds 二次补拉
    const detailed = await Promise.all(
      playlists.map(async (playlist) => {
        try {
          const detail = (await neteaseFetch(`/api/playlist/detail?id=${playlist.id}`)) as {
            result?: {
              tracks?: PlaylistSong[];
              trackIds?: Array<{ id: number }>;
            };
          };

          let rawTracks = detail.result?.tracks ?? [];

          // tracks 数量少于 trackIds 时（大歌单分页限制），按前 10 个 trackIds 用歌曲详情接口补拉
          const wantedIds = (detail.result?.trackIds ?? []).slice(0, 10).map((item) => item.id);
          if (rawTracks.length < Math.min(10, wantedIds.length)) {
            const haveIds = new Set(rawTracks.map((song) => song.id));
            const missingIds = wantedIds.filter((id) => !haveIds.has(id));
            if (missingIds.length > 0) {
              const filled = await fetchSongDetails(missingIds);
              rawTracks = [...rawTracks, ...filled].slice(0, 10);
            }
          }

          const orderedIds = wantedIds.length > 0 ? wantedIds : rawTracks.map((song) => song.id);
          const byId = new Map(rawTracks.map((song) => [song.id, song]));
          const ordered = orderedIds.map((id) => byId.get(id)).filter((song): song is PlaylistSong => Boolean(song)).slice(0, 10);

          const playUrls = await resolvePlayUrls(ordered.map((song) => song.id));

          const tracks = ordered.map((song) => ({
            id: song.id,
            name: song.name,
            artist: (song.artists ?? []).map((artist) => artist.name).join(" / "),
            album: song.album?.name ?? "",
            cover: song.album?.picUrl?.replace(/^http:/, "https:") ?? "",
            durationMs: song.duration ?? 0,
            playUrl: playUrls[song.id] ?? null,
          }));

          return {
            id: playlist.id,
            name: playlist.name,
            cover: playlist.coverImgUrl?.replace(/^http:/, "https:") ?? "",
            trackCount: playlist.trackCount ?? 0,
            songs: tracks,
          };
        } catch {
          return {
            id: playlist.id,
            name: playlist.name,
            cover: playlist.coverImgUrl?.replace(/^http:/, "https:") ?? "",
            trackCount: playlist.trackCount ?? 0,
            songs: [] as Array<unknown>,
          };
        }
      }),
    );

    log.respond(200, { reason: "netease_fetch_success", playlists: detailed.length });

    return new Response(
      JSON.stringify({
        uid: requestedUid,
        playlists: detailed,
      }),
      {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=600",
          "CDN-Cache-Control": "public, max-age=3600",
        },
      },
    );
  } catch (error) {
    log.error("netease_fetch.error", error, {});
    log.respond(502, { reason: "netease_fetch_failed" });
    return new Response(
      JSON.stringify({
        error: "获取网易云音乐数据失败",
        message: error instanceof Error ? error.message : "未知错误",
      }),
      {
        status: 502,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      },
    );
  }
};
