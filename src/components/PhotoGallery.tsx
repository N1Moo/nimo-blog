import React, { useCallback, useMemo, useRef, useEffect, useState } from "react";

interface PhotoMeta {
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
}

interface PhotoRecord {
  key: string;
  series: string;
  fileName: string;
  publicUrl: string;
  lastModified: string;
  meta: PhotoMeta | null;
}

interface SeriesGroup {
  series: string;
  count: number;
}

const formatDateTime = (value: string | undefined) => {
  if (!value) {
    return "未知";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "未知";
  }

  const pad = (num: number) => String(num).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const formatDimensions = (meta: PhotoMeta | null) => {
  if (!meta?.width || !meta?.height) {
    return null;
  }
  return `${meta.width} × ${meta.height}`;
};

const formatSize = (sizeBytes: number | undefined) => {
  if (!sizeBytes || sizeBytes <= 0) {
    return null;
  }
  return `${(sizeBytes / 1024 / 1024).toFixed(1)} MB`;
};

// 参数图标：来自用户提供的图标集（viewBox 0 0 1024 1024，fill 型）
const ExifIcon: React.FC<{ icon: "aperture" | "shutter" | "focus" | "iso" }> = ({ icon }) => {
  const paths: Record<typeof icon, string> = {
    aperture:
      "M282.524257 470.5026L549.300031 1.355017q-18.468884-1.355017-37.290072-1.355017c-157.723995 0-298.781279 71.314552-392.697516 183.46932zM430.61408 292.832753h544.229083C903.867365 143.198211 762.471327 33.468923 593.50069 6.449882zM360.559694 690.448982L269.123138 529.676199l-10.203279-17.615223 0.081301-0.135502L92.293401 218.699766a512.887536 512.887536 0 0 0-60.325362 471.749216zM663.609277 333.551018l101.24688 178.049252 0.230353 0.135502-0.081301 0.135501 166.789059 293.30701a512.873986 512.873986 0 0 0 60.244062-471.627265zM741.549862 553.117995l-266.938376 469.526988q18.550185 1.355017 37.452674 1.355017c157.805296 0 298.943881-71.395853 392.860118-183.659023zM593.392289 731.180797H49.163206C120.139004 880.761139 261.521492 990.517527 430.546329 1017.617869z",
    shutter:
      "M533.333333 499.2l119.466667 68.266667c8.533333 4.266667 12.8 17.066667 8.533333 29.866666s-17.066667 12.8-29.866666 8.533334l-128-72.533334c-8.533333-4.266667-12.8-8.533333-12.8-17.066666V320c0-12.8 8.533333-21.333333 21.333333-21.333333s21.333333 8.533333 21.333333 21.333333v179.2z m170.666667 209.066667c8.533333-8.533333 21.333333-8.533333 29.866667 0 8.533333 8.533333 8.533333 21.333333 0 29.866666-59.733333 59.733333-140.8 89.6-221.866667 89.6-174.933333 0-320-145.066667-320-320S337.066667 192 512 192s320 145.066667 320 320c0 29.866667-4.266667 64-12.8 89.6-4.266667 12.8-17.066667 17.066667-25.6 12.8-12.8-4.266667-17.066667-17.066667-12.8-25.6 8.533333-25.6 12.8-51.2 12.8-81.066667 0-153.6-123.733333-277.333333-277.333333-277.333333s-281.6 128-281.6 281.6 123.733333 277.333333 277.333333 277.333333c72.533333 0 140.8-29.866667 192-81.066666z",
    focus:
      "M483.555556 483.555556V342.016a28.444444 28.444444 0 1 1 56.888888 0V483.555556h141.539556a28.444444 28.444444 0 1 1 0 56.888888H540.444444v141.539556a28.444444 28.444444 0 0 1-56.888888 0V540.444444H342.016a28.444444 28.444444 0 1 1 0-56.888888H483.555556z m199.111111-398.222223a28.444444 28.444444 0 1 1 0-56.888889h170.666666A142.222222 142.222222 0 0 1 995.555556 170.666667v170.666666a28.444444 28.444444 0 1 1-56.888889 0V170.666667A85.333333 85.333333 0 0 0 853.333333 85.333333h-170.666666zM938.666667 682.666667a28.444444 28.444444 0 1 1 56.888889 0v170.666666a142.222222 142.222222 0 0 1-142.222223 142.222223h-170.666666a28.444444 28.444444 0 0 1 0-56.888889h170.666666a85.333333 85.333333 0 0 0 85.333334-85.333334v-170.666666zM341.333333 938.666667a28.444444 28.444444 0 1 1 0 56.888889H170.666667A142.222222 142.222222 0 0 1 28.444444 853.333333v-170.666666a28.444444 28.444444 0 1 1 56.888889 0v170.666666A85.333333 85.333333 0 0 0 170.666667 938.666667h170.666666zM85.333333 341.333333a28.444444 28.444444 0 1 1-56.888889 0V170.666667A142.222222 142.222222 0 0 1 170.666667 28.444444h170.666666a28.444444 28.444444 0 1 1 0 56.888889H170.666667A85.333333 85.333333 0 0 0 85.333333 170.666667v170.666666z",
    iso: "M204.46765 804.251464 119.754463 804.251464 119.754463 237.811049 204.46765 237.811049 204.46765 804.251464z M545.451775 752.520426c0 34.4994-17.159388 51.767163-51.405913 51.767163L323.571862 804.287589c-34.029775 0-51.044662-17.267763-51.044662-51.767163l0-134.999224 84.677062 0 0 115.455585 103.534326 0 0-111.120581-169.751499-160.684118c-12.282509-11.849009-18.459889-26.913145-18.459889-45.264658L272.5272 289.939462c0-34.752275 17.014887-52.128413 51.044662-52.128413l170.474 0c34.246525 0 51.405913 17.159388 51.405913 51.405913l0 126.690468-84.713187 0L460.738587 309.085726 357.204262 309.085726l0 102.450575 169.751499 159.997742c12.318634 11.560008 18.459889 26.913145 18.459889 45.951034L545.415649 752.520426z M898.321033 752.520426c0 34.4994-17.123263 51.767163-51.405913 51.767163l-183.876385 0c-33.524025 0-50.322162-17.267763-50.322162-51.767163L612.716574 289.939462c0-34.752275 16.762012-52.128413 50.322162-52.128413l183.876385 0c34.28265 0 51.405913 17.376138 51.405913 52.128413L898.321033 752.520426zM813.607846 731.531786 813.607846 310.530727l-116.178085 0L697.429761 731.531786 813.607846 731.531786z",
  };

  return (
    <svg viewBox="0 0 1024 1024" className="h-5 w-5 text-neutral-700 dark:text-neutral-300" aria-hidden="true">
      <path d={paths[icon]} fill="currentColor" />
    </svg>
  );
};

const PhotoGallery: React.FC = () => {
  const [series, setSeries] = useState<SeriesGroup[]>([]);
  const [photos, setPhotos] = useState<PhotoRecord[]>([]);
  // 从 URL 查询参数初始化系列（足迹地图跳转 /albums?series=四川）
  const [activeSeries, setActiveSeries] = useState<string>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get("series") ?? "__all";
    } catch {
      return "__all";
    }
  });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [loadedIds, setLoadedIds] = useState<Record<string, true>>({});
  const scrollLockStateRef = useRef<{ scrollX: number; scrollY: number } | null>(null);

  // 浏览维度：series（系列）| time（按拍摄年月分组）
  const [browseMode, setBrowseMode] = useState<"series" | "time">("series");
  // 时间维度下的当前分组 key：__all | "2025" | "2025-12"
  const [activeTimeGroup, setActiveTimeGroup] = useState<string>("__all");

  const [activeTag, setActiveTag] = useState<string | null>(null);
  const filteredPhotos = useMemo(
    () =>
      activeSeries === "__all" || activeSeries === "__featured"
        ? photos
        : photos.filter((photo) => photo.series === activeSeries),
    [photos, activeSeries],
  );

  const tagFilteredPhotos = useMemo(
    () =>
      activeTag
        ? filteredPhotos.filter((photo) => photo.meta?.tags?.includes(activeTag))
        : filteredPhotos,
    [filteredPhotos, activeTag],
  );

  const featuredCount = useMemo(
    () => photos.filter((photo) => photo.meta?.featured === true).length,
    [photos],
  );

  const isFeaturedView = activeSeries === "__featured";

  // 时间维度：按拍摄日期生成年 → 月两级分组（格式 "2025" / "2025-12"）
  const timeGroups = useMemo(() => {
    const years = new Map<string, Set<string>>();
    for (const photo of photos) {
      const taken = photo.meta?.takenAt;
      if (!taken) {
        continue;
      }
      const date = new Date(taken);
      if (Number.isNaN(date.getTime())) {
        continue;
      }
      const year = String(date.getFullYear());
      const month = `${year}-${String(date.getMonth() + 1).padStart(2, "0")}`;
      if (!years.has(year)) {
        years.set(year, new Set());
      }
      years.get(year)!.add(month);
    }
    return [...years.entries()]
      .map(([year, months]) => ({ year, months: [...months].sort().reverse() }))
      .sort((left, right) => Number(right.year) - Number(left.year));
  }, [photos]);

  const isTimeMode = browseMode === "time";

  const timeFilteredPhotos = useMemo(() => {
    if (!isTimeMode || activeTimeGroup === "__all") {
      return tagFilteredPhotos;
    }
    return tagFilteredPhotos.filter((photo) => {
      const taken = photo.meta?.takenAt;
      if (!taken) {
        return false;
      }
      const date = new Date(taken);
      if (Number.isNaN(date.getTime())) {
        return false;
      }
      const month = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
      return activeTimeGroup === month || activeTimeGroup === String(date.getFullYear());
    });
  }, [tagFilteredPhotos, isTimeMode, activeTimeGroup]);

  const visiblePhotos = useMemo(() => {
    const base = isFeaturedView
      ? tagFilteredPhotos.filter((photo) => photo.meta?.featured === true)
      : timeFilteredPhotos;
    return base;
  }, [isFeaturedView, tagFilteredPhotos, timeFilteredPhotos]);

  const selectedPhoto = selectedIndex !== null ? visiblePhotos[selectedIndex] : null;

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      setIsLoading(true);
      setError(null);

      try {
        const response = await fetch("/api/photos-list", { cache: "no-store" });
        const data = await response.json().catch(() => null);

        if (!cancelled && !response.ok) {
          throw new Error(data?.message || data?.error || "照片列表加载失败");
        }

        if (cancelled) {
          return;
        }

        setSeries(data.series ?? []);
        setPhotos(data.photos ?? []);

        // URL 传来的系列可能是省份前缀（足迹地图跳转），纠正为完整系列名
        setActiveSeries((current) => {
          if (current === "__all" || current === "__featured") {
            return current;
          }
          const groups = (data.series ?? []) as SeriesGroup[];
          const exact = groups.some((group) => group.series === current);
          if (exact) {
            return current;
          }
          const prefixMatch = groups.find((group) => group.series.startsWith(current));
          return prefixMatch?.series ?? current;
        });
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : "照片列表加载失败");
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    load();

    return () => {
      cancelled = true;
    };
  }, []);

  const closePreview = useCallback(() => setSelectedIndex(null), []);

  const showPrev = useCallback(() => {
    setSelectedIndex((current) => (current === null || current <= 0 ? current : current - 1));
  }, []);

  const showNext = useCallback(() => {
    setSelectedIndex((current) =>
      current === null || current >= visiblePhotos.length - 1 ? current : current + 1,
    );
  }, [visiblePhotos.length]);

  useEffect(() => {
    if (selectedIndex === null) {
      return;
    }

    scrollLockStateRef.current = { scrollX: window.scrollX, scrollY: window.scrollY };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closePreview();
      } else if (event.key === "ArrowLeft") {
        showPrev();
      } else if (event.key === "ArrowRight") {
        showNext();
      }
    };

    window.addEventListener("keydown", onKeyDown);

    return () => {
      const lockState = scrollLockStateRef.current;
      if (lockState) {
        window.scrollTo(lockState.scrollX, lockState.scrollY);
        scrollLockStateRef.current = null;
      }
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [selectedIndex, closePreview, showNext, showPrev]);

  const markLoaded = (key: string) => {
    setLoadedIds((current) => (current[key] ? current : { ...current, [key]: true }));
  };

  const displayTitle = (photo: PhotoRecord) => photo.meta?.title?.trim() || photo.fileName.replace(/\.[^.]+$/, "");

  // 汇总所有标签（按出现次数排序）
  const allTags = useMemo(() => {
    const counter = new Map<string, number>();
    for (const photo of photos) {
      for (const tag of photo.meta?.tags ?? []) {
        counter.set(tag, (counter.get(tag) ?? 0) + 1);
      }
    }
    return [...counter.entries()]
      .map(([tag, count]) => ({ tag, count }))
      .sort((left, right) => right.count - left.count);
  }, [photos]);

  const selectSeries = (seriesKey: string) => {
    setActiveSeries(seriesKey);
    setActiveTag(null);
    setSelectedIndex(null);
  };

  const selectTag = (tag: string) => {
    setActiveTag((current) => (current === tag ? null : tag));
    setSelectedIndex(null);
  };

  // 顶栏标题逻辑：标签筛选 → #标签；精选 → 精选作品；时间分组 → 年/月；否则系列名
  const headingText = activeTag
    ? `#${activeTag}`
    : isFeaturedView
      ? "精选作品"
      : isTimeMode && activeTimeGroup !== "__all"
        ? activeTimeGroup.includes("-")
          ? `${activeTimeGroup.slice(0, 4)} 年 ${Number(activeTimeGroup.slice(5))} 月`
          : `${activeTimeGroup} 年`
        : activeSeries === "__all"
          ? "全部作品"
          : activeSeries;

  const sidebarButtonClass = (active: boolean) =>
    `group relative flex w-full items-center justify-between gap-4 pb-3 text-left transition-all duration-300 ${
      active
        ? "font-semibold text-neutral-900 dark:text-neutral-50"
        : "font-medium text-neutral-400 hover:translate-x-1 hover:text-neutral-900 dark:text-neutral-500 dark:hover:text-neutral-50"
    }`;
  const sidebarUnderlineClass = (active: boolean) =>
    `absolute bottom-0 left-0 h-[1.5px] bg-neutral-900 transition-all duration-300 dark:bg-neutral-100 ${
      active ? "w-full" : "w-0 group-hover:w-1/3"
    }`;

  const iconButtonClass =
    "flex h-11 w-11 items-center justify-center rounded-full border border-neutral-300 bg-white/90 text-neutral-900 shadow-lg backdrop-blur-md transition hover:scale-[1.03] hover:bg-white dark:border-white/10 dark:bg-neutral-950/85 dark:text-neutral-50";

  return (
    <div className="flex w-full flex-col lg:flex-row lg:gap-16">
      {/* 左侧导航：精选 / 全部系列 */}
      <aside className="lg:sticky lg:top-24 lg:h-fit lg:w-60 lg:shrink-0">
        <nav aria-label="精选作品">
          <button
            type="button"
            onClick={() => selectSeries("__featured")}
            className={sidebarButtonClass(isFeaturedView)}
          >
            <span className="text-[15px]">精选作品</span>
            <span className="shrink-0 text-xs tabular-nums text-neutral-300 dark:text-neutral-600">
              {featuredCount}
            </span>
            <span className={sidebarUnderlineClass(isFeaturedView)} />
          </button>
        </nav>

        <nav aria-label="全部系列" className="mt-3">
          <button
            type="button"
            onClick={() => selectSeries("__all")}
            className={sidebarButtonClass(activeSeries === "__all")}
          >
            <span className="text-[14px]">全部系列</span>
            <span className="shrink-0 text-[11px] tabular-nums text-neutral-300 dark:text-neutral-600">
              {photos.length}
            </span>
            <span className={sidebarUnderlineClass(activeSeries === "__all")} />
          </button>
        </nav>

        <nav aria-label="系列列表" className="mt-6 flex flex-col items-start gap-4">
          {series.map((group) => (
            <button
              key={group.series}
              type="button"
              onClick={() => selectSeries(group.series)}
              className={`group relative flex w-full items-start justify-between gap-3 text-left transition-all duration-300 ${
                activeSeries === group.series
                  ? "translate-x-1 text-neutral-900 dark:text-neutral-50"
                  : "translate-x-0 text-neutral-400 hover:translate-x-1 hover:text-neutral-900 dark:text-neutral-500 dark:hover:text-neutral-50"
              }`}
            >
              <span className="min-w-0 flex-1 truncate text-sm leading-snug">{group.series}</span>
              <span className="shrink-0 pt-[1px] text-xs tabular-nums text-neutral-300 dark:text-neutral-600">
                {group.count}
              </span>
              <span className={sidebarUnderlineClass(activeSeries === group.series)} />
            </button>
          ))}
        </nav>

        {/* 浏览维度切换 + 时间分组 */}
        {timeGroups.length > 0 ? (
          <nav aria-label="按时间浏览" className="mt-10">
            <p className="mb-3 text-[11px] uppercase tracking-[0.2em] text-neutral-300 dark:text-neutral-600">
              拍摄时间
            </p>
            <button
              type="button"
              onClick={() => {
                setBrowseMode(isTimeMode ? "series" : "time");
                setActiveTimeGroup("__all");
              }}
              className={`mb-2 rounded-full border px-3 py-1 text-xs transition-all duration-300 ${
                isTimeMode
                  ? "border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-900"
                  : "border-neutral-200 text-neutral-500 hover:-translate-y-0.5 hover:border-neutral-900 hover:text-neutral-900 dark:border-neutral-700 dark:text-neutral-400 dark:hover:border-neutral-100 dark:hover:text-neutral-100"
              }`}
            >
              按时间浏览
            </button>
            {isTimeMode ? (
              <div className="mt-2 flex flex-col items-start gap-1.5">
                <button
                  type="button"
                  onClick={() => setActiveTimeGroup("__all")}
                  className={`text-xs transition-colors duration-300 ${
                    activeTimeGroup === "__all"
                      ? "font-semibold text-neutral-900 dark:text-neutral-50"
                      : "text-neutral-400 hover:text-neutral-900 dark:text-neutral-500 dark:hover:text-neutral-50"
                  }`}
                >
                  全部时间
                </button>
                {timeGroups.map(({ year, months }) => (
                  <div key={year} className="w-full">
                    <button
                      type="button"
                      onClick={() => setActiveTimeGroup(year)}
                      className={`text-xs transition-colors duration-300 ${
                        activeTimeGroup === year
                          ? "font-semibold text-neutral-900 dark:text-neutral-50"
                          : "text-neutral-400 hover:text-neutral-900 dark:text-neutral-500 dark:hover:text-neutral-50"
                      }`}
                    >
                      {year} 年
                    </button>
                    {activeTimeGroup === year || months.some((m) => m === activeTimeGroup) ? (
                      <div className="ml-3 mt-1 flex flex-col items-start gap-1 border-l border-neutral-200 pl-3 dark:border-neutral-700">
                        {months.map((month) => (
                          <button
                            key={month}
                            type="button"
                            onClick={() => setActiveTimeGroup(month)}
                            className={`text-[11px] transition-colors duration-300 ${
                              activeTimeGroup === month
                                ? "font-semibold text-neutral-900 dark:text-neutral-50"
                                : "text-neutral-400 hover:text-neutral-900 dark:text-neutral-500 dark:hover:text-neutral-50"
                            }`}
                          >
                            {Number(month.slice(5))} 月
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}
          </nav>
        ) : null}

        {allTags.length > 0 ? (
          <nav aria-label="标签" className="mt-10">
            <p className="mb-3 text-[11px] uppercase tracking-[0.2em] text-neutral-300 dark:text-neutral-600">
              标签
            </p>
            <div className="flex flex-wrap gap-2">
              {allTags.map(({ tag, count }) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => selectTag(tag)}
                  className={`rounded-full border px-3 py-1 text-xs transition-all duration-300 ${
                    activeTag === tag
                      ? "border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-900"
                      : "border-neutral-200 text-neutral-500 hover:-translate-y-0.5 hover:border-neutral-900 hover:text-neutral-900 dark:border-neutral-700 dark:text-neutral-400 dark:hover:border-neutral-100 dark:hover:text-neutral-100"
                  }`}
                >
                  {tag}
                  <span className="ml-1 text-[10px] tabular-nums opacity-60">{count}</span>
                </button>
              ))}
            </div>
          </nav>
        ) : null}
      </aside>

      {/* 右侧作品网格 */}
      <div className="min-w-0 flex-1">
        <div className="mb-6 flex items-baseline justify-between gap-3 border-b border-neutral-200 pb-4 transition-colors duration-500 dark:border-neutral-800 sm:mb-10 sm:pb-5">
          <h1 className="text-xl font-medium tracking-tight text-neutral-900 transition-colors duration-500 dark:text-neutral-50 sm:text-2xl md:text-3xl">
            {headingText}
          </h1>
          <p className="text-xs text-neutral-400 dark:text-neutral-500">{visiblePhotos.length} 张作品</p>
          <a
            href="/admin/photos"
            className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-full border border-neutral-300 px-3.5 py-1.5 text-xs font-medium text-neutral-600 transition-all duration-300 hover:-translate-y-0.5 hover:border-neutral-900 hover:text-neutral-900 dark:border-neutral-700 dark:text-neutral-400 dark:hover:border-neutral-100 dark:hover:text-neutral-100"
          >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            上传
          </a>
        </div>

        {error ? (
          <div className="rounded-2xl border border-red-100 bg-red-50/80 p-6 text-center text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-200">
            <p className="font-semibold">照片列表加载失败</p>
            <p className="mt-2 text-sm">{error}</p>
            <p className="mt-2 text-xs text-red-500 dark:text-red-300">
              请确认已在 Vercel 配置 R2 环境变量后重新部署。
            </p>
          </div>
        ) : null}

        {isLoading && !error ? (
          <div className="py-16 text-center text-sm text-neutral-500 dark:text-neutral-400">
            正在加载作品列表...
          </div>
        ) : null}

        {!isLoading && !error && visiblePhotos.length === 0 ? (
          <div className="py-16 text-center text-sm text-neutral-500 dark:text-neutral-400">
            {photos.length === 0
              ? "还没有作品。前往 /admin/photos 上传照片即可开始。"
              : "这个系列暂无作品。"}
          </div>
        ) : null}

        {!isLoading && visiblePhotos.length > 0 ? (
          <div
            aria-live="polite"
            className="grid grid-cols-1 gap-7 sm:gap-8 md:grid-cols-2 xl:grid-cols-3"
          >
            {visiblePhotos.map((photo, photoIndex) => {
              const order = photoIndex + 1;
              const exifLine = [
                photo.meta?.camera,
                photo.meta?.aperture,
                photo.meta?.shutter,
                photo.meta?.iso,
              ]
                .filter(Boolean)
                .join(" · ");

              return (
                <article key={photo.key} className="min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedIndex(photoIndex)}
                    className="group block w-full text-left"
                    aria-label={`查看作品 ${order}`}
                  >
                    <div
                      className="relative w-full overflow-hidden bg-neutral-100 dark:bg-neutral-900"
                      style={{ aspectRatio: "3 / 2" }}
                    >
                      {!loadedIds[photo.key] ? (
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 animate-pulse bg-neutral-100 opacity-100 dark:bg-neutral-900"
                        />
                      ) : null}

                      <img
                        src={photo.publicUrl}
                        alt={photo.fileName}
                        loading="lazy"
                        decoding="async"
                        onLoad={() => markLoaded(photo.key)}
                        className={`absolute inset-0 h-full w-full object-cover object-center transition-[opacity,transform] duration-500 ease-out group-hover:scale-[1.03] ${
                          loadedIds[photo.key] ? "opacity-100" : "opacity-0"
                        }`}
                      />
                    </div>

                    <div className="mt-3 text-center">
                      <h2 className="text-xs font-medium text-neutral-800 transition-colors duration-500 dark:text-neutral-200 sm:text-sm">
                        {displayTitle(photo)}
                      </h2>
                      {exifLine ? (
                        <p className="mt-1 text-xs text-neutral-400 dark:text-neutral-500">📷 {exifLine}</p>
                      ) : null}
                      {(photo.meta?.tags?.length ?? 0) > 0 ? (
                        <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
                          {photo.meta!.tags!.map((tag) => (
                            <span
                              key={tag}
                              className="rounded-full border border-neutral-200 px-2 py-0.5 text-[10px] text-neutral-500 transition-colors duration-300 group-hover:border-neutral-400 group-hover:text-neutral-700 dark:border-neutral-700 dark:text-neutral-400 dark:group-hover:border-neutral-500 dark:group-hover:text-neutral-200"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </button>
                </article>
              );
            })}
          </div>
        ) : null}
      </div>

      {/* 灯箱 */}
      {selectedPhoto ? (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-white/95 p-4 dark:bg-black/90"
          onClick={closePreview}
          style={{ overscrollBehavior: "contain", touchAction: "none" }}
        >
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              closePreview();
            }}
            className={`absolute right-4 top-4 z-[110] sm:right-6 sm:top-6 ${iconButtonClass}`}
            aria-label="关闭预览"
          >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.35" strokeLinecap="round" className="h-5 w-5" aria-hidden="true">
              <path d="M6 6 18 18" />
              <path d="M18 6 6 18" />
            </svg>
          </button>

          {selectedIndex !== null && selectedIndex > 0 ? (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                showPrev();
              }}
              className={`absolute left-3 top-1/2 -translate-y-1/2 sm:left-5 lg:left-8 ${iconButtonClass}`}
              aria-label="上一张"
            >
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.35" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>
          ) : null}

          {selectedIndex !== null && selectedIndex < visiblePhotos.length - 1 ? (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                showNext();
              }}
              className={`absolute right-3 top-1/2 -translate-y-1/2 sm:right-5 lg:right-8 ${iconButtonClass}`}
              aria-label="下一张"
            >
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.35" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
                <path d="m9 6 6 6-6 6" />
              </svg>
            </button>
          ) : null}

          {/* 大图居中（给右侧面板留出空间） */}
          <div
            className="relative mx-auto flex h-[92vh] w-full max-w-[1600px] items-center justify-center lg:pr-[380px]"
            onClick={(event) => event.stopPropagation()}
          >
            <img
              key={selectedPhoto.key}
              src={selectedPhoto.publicUrl}
              alt={selectedPhoto.fileName}
              className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
            />
          </div>

          {/* 右侧信息面板：固定贴屏幕右缘，与图片解耦 */}
          <aside
            className="absolute right-0 top-0 z-20 flex h-full w-full flex-col overflow-y-auto bg-white p-7 text-neutral-900 lg:w-[380px] dark:bg-neutral-900 dark:text-neutral-100"
            onClick={(event) => event.stopPropagation()}
          >
              <h2 className="text-lg font-semibold leading-snug">{displayTitle(selectedPhoto)}</h2>

              {selectedPhoto.meta?.description ? (
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
                  {selectedPhoto.meta.description}
                </p>
              ) : null}

              {selectedPhoto.meta ? (
                <>
                  <p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">
                    {selectedPhoto.series}
                  </p>

                  {(selectedPhoto.meta.tags?.length ?? 0) > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {selectedPhoto.meta.tags!.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-[11px] text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  ) : null}

                  <p className="mt-6 text-center text-[22px] font-bold leading-tight">
                    {selectedPhoto.meta.camera || "未知相机"}
                  </p>
                  {selectedPhoto.meta.lens ? (
                    <p className="mt-1 text-center text-[13px] text-neutral-500 dark:text-neutral-400">
                      {selectedPhoto.meta.lens}
                    </p>
                  ) : null}

                  <div className="mt-5 grid grid-cols-4 border-y border-neutral-200 py-5 text-center dark:border-neutral-700">
                    {[
                      { label: selectedPhoto.meta.aperture, icon: "aperture" as const },
                      { label: selectedPhoto.meta.shutter, icon: "shutter" as const },
                      { label: selectedPhoto.meta.focalLength, icon: "focus" as const },
                      { label: selectedPhoto.meta.iso, icon: "iso" as const },
                    ]
                      .filter((item) => item.label)
                      .map((item) => (
                        <div key={item.label} className="flex flex-col items-center gap-2">
                          <ExifIcon icon={item.icon} />
                          <span className="text-xs font-medium">{item.label}</span>
                        </div>
                      ))}
                  </div>

                  <div className="mt-5 space-y-2.5 text-sm">
                    <div className="flex items-center justify-between gap-4">
                      <span className="shrink-0 text-neutral-500 dark:text-neutral-400">拍摄时间</span>
                      <span className="text-right tabular-nums">{formatDateTime(selectedPhoto.meta.takenAt)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="shrink-0 text-neutral-500 dark:text-neutral-400">图片信息</span>
                      <span className="text-right tabular-nums">
                        {[formatDimensions(selectedPhoto.meta), selectedPhoto.meta.sizeBytes ? "JPEG" : null, formatSize(selectedPhoto.meta.sizeBytes)]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                  </div>
                </>
              ) : (
                <p className="mt-4 text-sm text-neutral-500 dark:text-neutral-400">
                  暂无 EXIF 信息（这张照片上传时未解析到参数）
                </p>
              )}
          </aside>
        </div>
      ) : null}
    </div>
  );
};

export default PhotoGallery;
