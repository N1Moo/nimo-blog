import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

const CAREER_START = "2024-10-01";
const CAREER_END = "2063-04-06";

const DAY_MS = 24 * 60 * 60 * 1000;

/* ---------------- 工龄进度条 ---------------- */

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
    const remainYears = Math.floor(remainDays / 365);
    const remainRestDays = remainDays - remainYears * 365;
    return { totalDays, elapsedDays, percent, remainDays, remainYears, remainRestDays };
  }, [now]);

  const startYear = CAREER_START.slice(0, 4);
  const endYear = CAREER_END.slice(0, 4);

  // 进度条上的年份刻度
  const ticks = useMemo(() => {
    const list: Array<{ year: string; percent: number }> = [];
    for (let year = Number(startYear); year <= Number(endYear); year += 5) {
      const tickTime = new Date(`${year}-01-01T00:00:00`).getTime();
      const percent = ((tickTime - new Date(`${CAREER_START}T00:00:00`).getTime()) / (stats.totalDays * DAY_MS)) * 100;
      if (percent >= 0 && percent <= 100) {
        list.push({ year: String(year), percent });
      }
    }
    return list;
  }, [stats.totalDays, startYear, endYear]);

  return (
    <div className="career-progress">
      <div className="career-progress-bar" role="progressbar" aria-valuenow={Number(stats.percent.toFixed(1))} aria-valuemin={0} aria-valuemax={100}>
        <div className="career-progress-fill" style={{ width: `${Math.max(0.8, stats.percent).toFixed(2)}%` }} />
        <span className="career-progress-marker" style={{ left: `${Math.max(0.8, stats.percent).toFixed(2)}%` }} />
        {ticks.map((tick) => (
          <span key={tick.year} className="career-progress-tick" style={{ left: `${tick.percent}%` }} />
        ))}
      </div>
      <div className="career-progress-tick-labels">
        {ticks.map((tick) => (
          <span key={tick.year} className="career-progress-tick-label" style={{ left: `${tick.percent}%` }}>
            {tick.year}
          </span>
        ))}
      </div>

      <div className="career-progress-stats">
        <div className="career-progress-stat">
          <p className="career-progress-stat-value">{stats.percent.toFixed(2)}%</p>
          <p className="career-progress-stat-label">生涯进度</p>
        </div>
        <div className="career-progress-stat">
          <p className="career-progress-stat-value">{stats.elapsedDays.toLocaleString("zh-CN")}</p>
          <p className="career-progress-stat-label">已工作天数</p>
        </div>
        <div className="career-progress-stat">
          <p className="career-progress-stat-value">{stats.remainYears} 年 {stats.remainRestDays} 天</p>
          <p className="career-progress-stat-label">距退休剩余</p>
        </div>
      </div>

      <p className="career-progress-detail">
        {startYear} 年 10 月入职 · {endYear} 年 4 月退休 · 全程 {stats.totalDays.toLocaleString("zh-CN")} 天
      </p>
    </div>
  );
};

/* ---------------- 年度听歌报告（含播放器） ---------------- */

type PlaylistSong = {
  id: number;
  name: string;
  artist: string;
  album: string;
  cover: string;
  durationMs: number;
  playUrl: string | null;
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

// 尝试用站长绑定的网易云账号升级为 VIP 完整播放直链；失败静默回退试听
const upgradePlayUrls = async (playlists: Playlist[]): Promise<Playlist[]> => {
  try {
    const allSongs = playlists.flatMap((playlist) => playlist.songs);
    const songIds = [...new Set(allSongs.map((song) => song.id))];
    if (songIds.length === 0) {
      return playlists;
    }

    const response = await fetch("/api/netease-auth", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ songIds }),
    });
    const data = await response.json().catch(() => null) as { urls?: Record<string, string> } | null;

    if (!data?.urls || Object.keys(data.urls).length === 0) {
      return playlists;
    }

    return playlists.map((playlist) => ({
      ...playlist,
      songs: playlist.songs.map((song) => ({
        ...song,
        playUrl: data.urls?.[String(song.id)] ?? song.playUrl,
      })),
    }));
  } catch {
    return playlists;
  }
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
  const [upgraded, setUpgraded] = useState(false);

  // 播放器状态
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingId, setPlayingId] = useState<number | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalTime, setTotalTime] = useState(0);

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
        setLoading(false);

        // 异步升级播放直链（不阻塞首屏）
        upgradePlayUrls(json.playlists).then((upgradedPlaylists) => {
          if (cancelled) {
            return;
          }
          setUpgraded(true);
          setData((current) => (current ? { ...current, playlists: upgradedPlaylists } : current));
        });
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : "听歌数据加载失败");
        }
      } finally {
        if (!cancelled && !upgraded) {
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

  const stopPlayback = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    setPlayingId(null);
    setCurrentTime(0);
    setTotalTime(0);
  }, []);

  const togglePlay = useCallback(
    (song: PlaylistSong) => {
      const audio = audioRef.current;
      if (!audio) {
        return;
      }

      if (playingId === song.id) {
        audio.pause();
        setPlayingId(null);
        return;
      }

      // 全部走服务端流代理（绕过直链 IP 防盗链）。无权益歌代理返回 403，捕获后展示提示
      const streamUrl = `/api/netease-auth?songId=${song.id}`;

      setPlayNotice(null);
      setIsTrialPlaying(false);

      // 先探测权益（流代理对无权益歌返回 403 JSON），再决定播放
      fetch(streamUrl, { method: "HEAD" })
        .then((probe) => {
          if (probe.status === 403) {
            return probe.json().then((j) => {
              setPlayNotice(j.error || "该歌曲无播放权益");
              setPlayingId(null);
            });
          }
          setIsTrialPlaying(probe.headers.get("x-audio-trial") === "1");
          audio.src = streamUrl;
          return audio.play().then(() => setPlayingId(song.id)).catch(() => setPlayingId(null));
        })
        .catch(() => setPlayNotice("播放请求失败，请稍后重试"));
    },
    [playingId],
  );

  const [playNotice, setPlayNotice] = useState<string | null>(null);
  const [isTrialPlaying, setIsTrialPlaying] = useState(false);

  // 音量控制（0-100）
  const [volume, setVolume] = useState(70);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = volume / 100;
    }
  }, [volume]);

  const switchPlaylist = useCallback(
    (playlistId: number) => {
      stopPlayback();
      setActivePlaylistId(playlistId);
    },
    [stopPlayback],
  );

  if (loading) {
    return <p className="music-report-status">正在从网易云音乐加载...</p>;
  }

  if (error) {
    return <p className="music-report-status">{error}</p>;
  }

  if (!data || data.playlists.length === 0) {
    return <p className="music-report-status">没有找到公开歌单（歌单需设为公开可见）。</p>;
  }

  return (
    <div className="music-report">
      {/* 播放器实例（隐藏，仅出声） */}
      <audio
        ref={audioRef}
        onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
        onLoadedMetadata={(event) => setTotalTime(event.currentTarget.duration || 0)}
        onEnded={() => setPlayingId(null)}
        onError={() => setPlayingId(null)}
      />

      <div className="music-report-tabs">
        {data.playlists.map((playlist) => (
          <button
            key={playlist.id}
            type="button"
            onClick={() => switchPlaylist(playlist.id)}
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
            {activePlaylist.songs.map((song, index) => {
              const isCurrent = playingId === song.id;
              // 所有歌都可点击尝试播放（走流代理，无权益时代理会报错并回退/提示）
              const isTrial = isCurrent && isTrialPlaying;

              return (
                <li
                  key={song.id}
                  className={`music-report-song ${isCurrent ? "current" : ""} playable`}
                >
                  <button
                    type="button"
                    className="music-report-song-play"
                    onClick={() => togglePlay(song)}
                    aria-label={isCurrent ? `暂停 ${song.name}` : `播放 ${song.name}`}
                  >
                    {isCurrent ? (
                      <svg viewBox="0 0 24 24" fill="currentColor" className="music-report-song-icon" aria-hidden="true">
                        <rect x="6" y="5" width="4" height="14" rx="1" />
                        <rect x="14" y="5" width="4" height="14" rx="1" />
                      </svg>
                    ) : (
                      <svg viewBox="0 0 24 24" fill="currentColor" className="music-report-song-icon" aria-hidden="true">
                        <path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14Z" />
                      </svg>
                    )}
                  </button>

                  <span className="music-report-song-index">{String(index + 1).padStart(2, "0")}</span>

                  <div className="music-report-song-info">
                    <p className="music-report-song-name">
                      {song.name}
                      {isTrial ? <span className="music-report-trial-badge">试听</span> : null}
                    </p>
                    <p className="music-report-song-artist">
                      {song.artist}
                      {song.album ? ` · ${song.album}` : ""}
                    </p>
                    {isCurrent ? (
                      <div className="music-report-song-progress">
                        <div
                          className="music-report-song-progress-fill"
                          style={{ width: totalTime > 0 ? `${(currentTime / totalTime) * 100}%` : "0%" }}
                        />
                      </div>
                    ) : null}
                  </div>

                  <span className="music-report-song-duration">
                    {isCurrent && totalTime > 0
                      ? `${formatDuration(currentTime * 1000)} / ${formatDuration(totalTime * 1000)}`
                      : formatDuration(song.durationMs)}
                  </span>
                </li>
              );
            })}
          </ol>

          <div className="music-report-volume">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="music-report-volume-icon" aria-hidden="true">
              <path d="M11 5 6 9H3v6h3l5 4V5Z" />
              <path d="M15.5 8.5a5 5 0 0 1 0 7" />
            </svg>
            <input
              type="range"
              min={0}
              max={100}
              value={volume}
              onChange={(event) => setVolume(Number(event.target.value))}
              className="music-report-volume-slider"
              aria-label="播放音量"
            />
            <span className="music-report-volume-value">{volume}%</span>
          </div>

          {playNotice ? (
            <p className="music-report-play-notice">{playNotice}</p>
          ) : null}

          <p className="music-report-note">
            无权益歌曲（版权/付费限制）播放时会自动提示 · 试听片段为 30-60 秒
          </p>
        </div>
      ) : null}
    </div>
  );
};

export { CareerProgress, MusicReport };
