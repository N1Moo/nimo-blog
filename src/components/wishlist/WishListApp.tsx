import React, { useCallback, useEffect, useMemo, useState } from "react";
import "./wishlist.css";

type Bucket = "must" | "maybe";

interface Wish {
  id: string;
  title: string;
  note: string;
  bucket: Bucket;
  done: boolean;
  createdAt: number;
  doneAt: number | null;
}

const STORAGE_KEY = "nimo-wishlist-2027-v1";

// 2027 计划单草稿——可在页面上直接编辑/删除，也可改这段代码
const DEFAULT_WISHES: Array<Omit<Wish, "id" | "done" | "createdAt" | "doneAt">> = [
  // 必做
  { title: "搞定一次完整的技术面试复盘", note: "把简历和八股再打磨一轮", bucket: "must" },
  { title: "写满 12 篇博客", note: "每月至少一篇，哪个月断更就补", bucket: "must" },
  { title: "相册整理到 500 张以上", note: "把 2026 年拍的存货全部上架", bucket: "must" },
  { title: "读完 6 本书", note: "技术 3 本 + 闲书 3 本", bucket: "must" },
  { title: "体检一次", note: "打工人的自我修养", bucket: "must" },
  // 随缘做
  { title: "去一次新疆", note: "独库公路 / 伊犁，看缘分", bucket: "maybe" },
  { title: "学会一支舞", note: "随缘程度五颗星", bucket: "maybe" },
  { title: "做出一个开源小工具", note: "有人用就血赚", bucket: "maybe" },
  { title: "拍一组城市夜景扫街", note: "带上相机出门就行", bucket: "maybe" },
  { title: "存下一台新相机镜头的钱", note: "小金库已启动 🪙", bucket: "maybe" },
  { title: "去看一场演唱会", note: "谁的都行，开心就好", bucket: "maybe" },
];

const YEAR = 2027;

function makeId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function loadWishes(): Wish[] {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Wish[] | null;
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
  } catch {
    // 忽略损坏数据，回退到默认
  }
  return DEFAULT_WISHES.map((wish, index) => ({
    ...wish,
    id: makeId(),
    done: false,
    createdAt: Date.now() + index,
    doneAt: null,
  }));
}

/** 进度百分比：2027-01-01 → 2027-12-31 */
function useYearProgress() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const start = new Date(`${YEAR}-01-01T00:00:00`).getTime();
  const end = new Date(`${YEAR + 1}-01-01T00:00:00`).getTime();
  const percent = Math.max(0, Math.min(100, ((now - start) / (end - start)) * 100));
  const daysLeft = Math.max(0, Math.ceil((end - now) / 86_400_000));
  const started = now >= start;
  return { percent, daysLeft, started };
}

const WishListApp: React.FC = () => {
  const [wishes, setWishes] = useState<Wish[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [draft, setDraft] = useState("");
  const [draftBucket, setDraftBucket] = useState<Bucket>("must");
  const [noteDraft, setNoteDraft] = useState("");
  const [noteDraft, setNoteDraft] = useState("");
  const [filter, setFilter] = useState<"all" | Bucket>("all");

  useEffect(() => {
    setWishes(loadWishes());
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (hydrated) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(wishes));
    }
  }, [wishes, hydrated]);

  const addWish = useCallback(() => {
    const title = draft.trim();
    if (!title) {
      return;
    }
    setWishes((current) => [
      { id: makeId(), title, note: noteDraft.trim(), bucket: draftBucket, done: false, createdAt: Date.now(), doneAt: null },
      ...current,
    ]);
    setDraft("");
    setNoteDraft("");
  }, [draft, noteDraft, draftBucket]);

  const toggleDone = useCallback((id: string) => {
    setWishes((current) =>
      current.map((wish) =>
        wish.id === id ? { ...wish, done: !wish.done, doneAt: wish.done ? null : Date.now() } : wish,
      ),
    );
  }, []);

  const removeWish = useCallback((id: string) => {
    setWishes((current) => current.filter((wish) => wish.id !== id));
  }, []);

  const moveBucket = useCallback((id: string, bucket: Bucket) => {
    setWishes((current) => current.map((wish) => (wish.id === id ? { ...wish, bucket } : wish)));
  }, []);

  const year = useYearProgress();

  const stats = useMemo(() => {
    const must = wishes.filter((wish) => wish.bucket === "must");
    const maybe = wishes.filter((wish) => wish.bucket === "maybe");
    return {
      mustTotal: must.length,
      mustDone: must.filter((wish) => wish.done).length,
      maybeTotal: maybe.length,
      maybeDone: maybe.filter((wish) => wish.done).length,
    };
  }, [wishes]);

  const visible = useMemo(
    () =>
      wishes
        .filter((wish) => filter === "all" || wish.bucket === filter)
        .sort((left, right) => Number(left.done) - Number(right.done) || left.createdAt - right.createdAt),
    [wishes, filter],
  );

  const renderCard = (wish: Wish, tone: "must" | "maybe") => (
    <li
      key={wish.id}
      className={`wl-card wl-card--${tone} ${wish.done ? "is-done" : ""}`}
    >
      <button
        type="button"
        className="wl-check"
        onClick={() => toggleDone(wish.id)}
        aria-label={wish.done ? "标记未完成" : "标记完成"}
      >
        {wish.done ? "✓" : ""}
      </button>
      <div className="wl-card-body">
        <p className="wl-card-title">{wish.title}</p>
        {wish.note ? <p className="wl-card-note">{wish.note}</p> : null}
      </div>
      <div className="wl-card-actions">
        <button
          type="button"
          className="wl-mini"
          title={wish.bucket === "must" ? "移到随缘做" : "升级为必做"}
          onClick={() => moveBucket(wish.id, wish.bucket === "must" ? "maybe" : "must")}
        >
          {wish.bucket === "must" ? "↘" : "↗"}
        </button>
        <button
          type="button"
          className="wl-mini wl-mini--danger"
          title="删除"
          onClick={() => removeWish(wish.id)}
        >
          ×
        </button>
      </div>
    </li>
  );

  return (
    <div className="wl-page">
      {/* 年份进度横幅 */}
      <header className="wl-hero">
        <p className="wl-hero-year">{YEAR}</p>
        <h1 className="wl-hero-title">计划单</h1>
        <div className="wl-progress">
          <div className="wl-progress-track">
            <div
              className="wl-progress-fill"
              style={{ width: year.started ? `${Math.max(0.5, year.percent).toFixed(1)}%` : "0%" }}
            />
          </div>
          <p className="wl-progress-meta">
            {year.started
              ? `${YEAR} 年已过去 ${year.percent.toFixed(1)}% · 剩余 ${year.daysLeft} 天`
              : `${YEAR} 年未开始 · 还有 ${year.daysLeft} 天`}
          </p>
        </div>
        <div className="wl-stats">
          <div className="wl-stat">
            <strong>{stats.mustDone}/{stats.mustTotal}</strong>
            <span>必做</span>
          </div>
          <div className="wl-stat">
            <strong>{stats.maybeDone}/{stats.maybeTotal}</strong>
            <span>随缘</span>
          </div>
        </div>
      </header>

      {/* 新建 */}
      <form
        className="wl-compose"
        onSubmit={(event) => {
          event.preventDefault();
          addWish();
        }}
      >
        <div className="wl-compose-buckets">
          <button
            type="button"
            className={`wl-bucket-chip ${draftBucket === "must" ? "active" : ""}`}
            onClick={() => setDraftBucket("must")}
          >
            🔥 必做
          </button>
          <button
            type="button"
            className={`wl-bucket-chip ${draftBucket === "maybe" ? "active" : ""}`}
            onClick={() => setDraftBucket("maybe")}
          >
            🎲 随缘做
          </button>
        </div>
        <div className="wl-compose-row">
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={
              draftBucket === "must" ? "2027 年必须做到的事…" : "做到最好，做不到也没关系…"
            }
            className="wl-compose-input"
          />
          <button type="submit" className="wl-compose-add" disabled={!draft.trim()}>
            添加
          </button>
        </div>
        <input
          value={noteDraft}
          onChange={(event) => setNoteDraft(event.target.value)}
          placeholder="备注（可选）：补充一句给自己盯梢的话"
          className="wl-compose-note"
        />
      </form>

      {/* 筛选 */}
      <div className="wl-filters">
        {(
          [
            { key: "all", label: "全部" },
            { key: "must", label: "🔥 必做" },
            { key: "maybe", label: "🎲 随缘做" },
          ] as Array<{ key: "all" | Bucket; label: string }>
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            className={`wl-filter ${filter === item.key ? "active" : ""}`}
            onClick={() => setFilter(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* 两组清单 */}
      <div className="wl-sections">
        {renderSection("must", "🔥 必做", "这些没得商量，年底要跟自己算账")}
        {renderSection("maybe", "🎲 随缘做", "锦上添花，做到了就是惊喜")}
      </div>

      <p className="wl-note">数据保存在当前浏览器 · 今年一定要多完成几件</p>
    </div>
  );

  function renderSection(bucket: Bucket, title: string, subtitle: string) {
    if (filter !== "all" && filter !== bucket) {
      return null;
    }
    const items = visible.filter((wish) => wish.bucket === bucket);
    const done = items.filter((wish) => wish.done).length;

    return (
      <section className="wl-section" key={bucket}>
        <div className="wl-section-head">
          <h2>{title}</h2>
          <span className="wl-section-count">
            {done}/{items.length}
          </span>
        </div>
        <p className="wl-section-sub">{subtitle}</p>
        {items.length === 0 ? (
          <p className="wl-empty">还没有条目，在上面添加一条吧。</p>
        ) : (
          <ul className="wl-cards">{items.map((wish) => renderCard(wish, bucket))}</ul>
        )}
      </section>
    );
  }
};

export default WishListApp;
