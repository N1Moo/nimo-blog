import React, { useEffect, useMemo, useState } from "react";

const CAREER_START = "2024-10-01";
const CAREER_END = "2063-04-06";

const DAY_MS = 24 * 60 * 60 * 1000;

const CareerProgress: React.FC = () => {
  const [now, setNow] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const stats = useMemo(() => {
    const start = new Date(`${CAREER_START}T00:00:00`).getTime();
    const end = new Date(`${CAREER_END}T00:00:00`).getTime();
    const totalDays = Math.round((end - start) / DAY_MS);
    const elapsedDays = Math.max(0, Math.round((now - start) / DAY_MS));
    const percent = Math.min(100, (elapsedDays / totalDays) * 100);
    const remainDays = Math.max(0, totalDays - elapsedDays);
    return { totalDays, elapsedDays, percent, remainDays };
  }, [now]);

  const startYear = CAREER_START.slice(0, 4);
  const endYear = CAREER_END.slice(0, 4);

  return (
    <div className="career-progress">
      <div className="career-progress-bar" role="progressbar" aria-valuenow={Number(stats.percent.toFixed(1))} aria-valuemin={0} aria-valuemax={100}>
        <div className="career-progress-fill" style={{ width: `${Math.max(0.5, stats.percent).toFixed(2)}%` }} />
      </div>
      <div className="career-progress-meta">
        <span className="career-progress-endpoint">{startYear} 入职</span>
        <span className="career-progress-percent">{stats.percent.toFixed(2)}%</span>
        <span className="career-progress-endpoint">{endYear} 退休</span>
      </div>
      <p className="career-progress-detail">
        已工作 <strong>{stats.elapsedDays.toLocaleString("zh-CN")}</strong> 天
        · 全程 <strong>{stats.totalDays.toLocaleString("zh-CN")}</strong> 天
        · 距退休还有 <strong>{stats.remainDays.toLocaleString("zh-CN")}</strong> 天
      </p>
    </div>
  );
};

type PlaylistSong = {
  id: number;
  name: string;
  artist: string;
  album: string;
  cover: string;
  durationMs: number;
};

type Playlist = {
  id: number;
  name: string;
  cover: string;
  trackCount: number;
  songs: PlaylistSong[];
};

type MusicResponse = {
  uid: string;
  playlists: Playlist[];
  error?: string;
  message?: string;
};

const formatDuration = (ms: number) => {
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

const MusicReport: React.FC = () => {
  const [data, setData] = useState<MusicResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activePlaylistId, setActivePlaylistId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const response = await fetch("/api/netease-music", { cache: "no-store" });
        const json = (await response.json().catch(() => null)) as MusicResponse | null;

        if (!response.ok || !json) {
          throw new Error(json?.error || "听歌数据加载失败");
        }

        if (cancelled) {
          return;
        }

        setData(json);
        setActivePlaylistId(json.playlists[0]?.id ?? null);
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : "听歌数据加载失败");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    load();

    return () => {
      cancelled = true;
    };
  }, []);

  const activePlaylist = data?.playlists.find((playlist) => playlist.id === activePlaylistId) ?? data?.playlists[0] ?? null;

  if (loading) {
    return <p className="music-report-status">正在从网易云音乐加载...</p>;
  }

  if (error) {
    return <p className="music-report-status">{error}（需在 Vercel 配置 NETEASE_UID 环境变量）</p>;
  }

  if (!data || data.playlists.length === 0) {
    return <p className="music-report-status">没有找到公开歌单（歌单需设为公开可见）。</p>;
  }

  return (
    <div className="music-report">
      <div className="music-report-tabs">
        {data.playlists.map((playlist) => (
          <button
            key={playlist.id}
            type="button"
            onClick={() => setActivePlaylistId(playlist.id)}
            className={`music-report-tab ${playlist.id === activePlaylistId ? "active" : ""}`}
          >
            {playlist.name}
            <span className="music-report-tab-count">{playlist.trackCount}</span>
          </button>
        ))}
      </div>

      {activePlaylist ? (
        <div className="music-report-body">
          <div className="music-report-head">
            <img src={activePlaylist.cover} alt={activePlaylist.name} className="music-report-cover" loading="lazy" />
            <div className="music-report-head-info">
              <p className="music-report-name">{activePlaylist.name}</p>
              <p className="music-report-count">{activePlaylist.trackCount} 首 · 最近更新</p>
            </div>
          </div>

          <ol className="music-report-songs">
            {activePlaylist.songs.map((song, index) => (
              <li key={song.id} className="music-report-song">
                <span className="music-report-song-index">{String(index + 1).padStart(2, "0")}</span>
                <div className="music-report-song-info">
                  <p className="music-report-song-name">{song.name}</p>
                  <p className="music-report-song-artist">
                    {song.artist}
                    {song.album ? ` · ${song.album}` : ""}
                  </p>
                </div>
                <span className="music-report-song-duration">{formatDuration(song.durationMs)}</span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </div>
  );
};

export { CareerProgress, MusicReport };
