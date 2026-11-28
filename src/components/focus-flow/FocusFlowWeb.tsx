import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type FormEvent,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react";
import "./focus-flow-web.css";

type View = "today" | "inbox" | "upcoming" | "statistics" | "settings" | `project:${string}`;
type Priority = "none" | "low" | "medium" | "high";
type TimerPhase = "focus" | "short" | "long";

interface Project { id: string; name: string; color: string }
interface Task {
  id: string; title: string; description: string; completed: boolean; priority: Priority;
  dueDate: string; projectId: string; createdAt: number; completedAt: number | null; pomodoros: number;
}
interface StoredState { tasks: Task[]; projects: Project[]; durations: Record<TimerPhase, number> }
interface TaskDraft { title: string; description: string; priority: Priority; dueDate: string; projectId: string }
interface TimerModel {
  phase: TimerPhase; remaining: number; running: boolean; taskId: string;
  setTaskId: Dispatch<SetStateAction<string>>; setRunning: Dispatch<SetStateAction<boolean>>;
  setRemaining: Dispatch<SetStateAction<number>>; selectPhase: (phase: TimerPhase) => void; reset: () => void;
}

const STORAGE_KEY = "nimo-focusflow-web-v1";
const EMPTY_DRAFT: TaskDraft = { title: "", description: "", priority: "none", dueDate: "", projectId: "" };
const DEFAULT_DURATIONS: Record<TimerPhase, number> = { focus: 25, short: 5, long: 15 };
const PROJECT_COLORS = ["#ff5a5f", "#4f7cff", "#8b5cf6", "#20a66a", "#f59e0b"];

function dateKey(date = new Date()) {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

function tomorrowKey() {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  return dateKey(date);
}

function makeId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function loadState(): StoredState {
  if (typeof window === "undefined") return { tasks: [], projects: [], durations: DEFAULT_DURATIONS };
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<StoredState> | null;
    return {
      tasks: Array.isArray(parsed?.tasks) ? parsed.tasks : [],
      projects: Array.isArray(parsed?.projects) ? parsed.projects : [],
      durations: { ...DEFAULT_DURATIONS, ...(parsed?.durations ?? {}) },
    };
  } catch {
    return { tasks: [], projects: [], durations: DEFAULT_DURATIONS };
  }
}

function useStoredData() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [durations, setDurations] = useState<Record<TimerPhase, number>>(DEFAULT_DURATIONS);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    const stored = loadState();
    setTasks(stored.tasks);
    setProjects(stored.projects);
    setDurations(stored.durations);
    setHydrated(true);
  }, []);
  useEffect(() => {
    if (hydrated) localStorage.setItem(STORAGE_KEY, JSON.stringify({ tasks, projects, durations }));
  }, [tasks, projects, durations, hydrated]);
  return { tasks, setTasks, projects, setProjects, durations, setDurations, hydrated };
}

function usePomodoro(
  durations: Record<TimerPhase, number>,
  setTasks: Dispatch<SetStateAction<Task[]>>,
): TimerModel {
  const [phase, setPhase] = useState<TimerPhase>("focus");
  const [remaining, setRemaining] = useState(DEFAULT_DURATIONS.focus * 60);
  const [running, setRunning] = useState(false);
  const [taskId, setTaskId] = useState("");
  useEffect(() => {
    if (!running) return;
    const interval = window.setInterval(() => setRemaining((value) => {
      if (value > 1) return value - 1;
      setRunning(false);
      if (phase === "focus" && taskId) {
        setTasks((items) => items.map((task) => task.id === taskId ? { ...task, pomodoros: task.pomodoros + 1 } : task));
      }
      return 0;
    }), 1000);
    return () => window.clearInterval(interval);
  }, [running, phase, taskId, setTasks]);
  const selectPhase = (next: TimerPhase) => {
    setPhase(next);
    setRunning(false);
    setRemaining(durations[next] * 60);
  };
  const reset = () => {
    setRunning(false);
    setRemaining(durations[phase] * 60);
  };
  return { phase, remaining, running, taskId, setTaskId, setRunning, setRemaining, selectPhase, reset };
}

function useKeyboardShortcuts(
  openTask: () => void,
  closeFocusMode: () => void,
  searchRef: RefObject<HTMLInputElement | null>,
) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.key.toLowerCase() === "n") {
        event.preventDefault();
        openTask();
      }
      if (event.ctrlKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === "Escape") closeFocusMode();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openTask, closeFocusMode, searchRef]);
}

export default function FocusFlowWeb() {
  const data = useStoredData();
  const timer = usePomodoro(data.durations, data.setTasks);
  const [view, setView] = useState<View>("today");
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<{ open: boolean; taskId: string | null }>({ open: false, taskId: null });
  const [draft, setDraft] = useState<TaskDraft>(EMPTY_DRAFT);
  const [focusMode, setFocusMode] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const visibleTasks = useVisibleTasks(data.tasks, view, query);
  const openTask = useCallback((task?: Task) => {
    const defaultDate = view === "today" ? dateKey() : view === "upcoming" ? tomorrowKey() : "";
    setDraft(task ? toDraft(task) : { ...EMPTY_DRAFT, dueDate: defaultDate, projectId: view.startsWith("project:") ? view.slice(8) : "" });
    setDialog({ open: true, taskId: task?.id ?? null });
  }, [view]);
  const closeFocusMode = useCallback(() => setFocusMode(false), []);
  useKeyboardShortcuts(openTask, closeFocusMode, searchRef);

  const saveTask = (event: FormEvent) => {
    event.preventDefault();
    if (!draft.title.trim()) return;
    data.setTasks((items) => dialog.taskId
      ? items.map((task) => task.id === dialog.taskId ? { ...task, ...draft, title: draft.title.trim() } : task)
      : [...items, createTask(draft)]);
    setDialog({ open: false, taskId: null });
  };
  const addProject = () => {
    const name = window.prompt("项目名称");
    if (!name?.trim()) return;
    const project = { id: makeId(), name: name.trim(), color: PROJECT_COLORS[data.projects.length % PROJECT_COLORS.length] };
    data.setProjects((items) => [...items, project]);
    setView(`project:${project.id}`);
  };
  const toggleTask = (id: string) => data.setTasks((items) => items.map((task) => task.id === id
    ? { ...task, completed: !task.completed, completedAt: task.completed ? null : Date.now() }
    : task));
  const changeDurations = (next: Record<TimerPhase, number>) => {
    data.setDurations(next);
    timer.setRemaining(next[timer.phase] * 60);
    timer.setRunning(false);
  };

  return <div className="focus-flow" data-hydrated={data.hydrated}>
    <Topbar query={query} searchRef={searchRef} onQuery={setQuery} onAdd={() => openTask()}/>
    <div className="ff-shell">
      <Sidebar view={view} tasks={data.tasks} projects={data.projects} onView={setView} onAddProject={addProject}/>
      <Workspace view={view} tasks={data.tasks} projects={data.projects} visibleTasks={visibleTasks} durations={data.durations} timer={timer} onView={setView} onAdd={() => openTask()} onEdit={openTask} onToggle={toggleTask} onDelete={(id) => data.setTasks((items) => items.filter((task) => task.id !== id))} onFocusMode={() => setFocusMode(true)} onDurations={changeDurations}/>
    </div>
    {dialog.open && <TaskDialog draft={draft} projects={data.projects} editing={Boolean(dialog.taskId)} onChange={setDraft} onClose={() => setDialog({ open: false, taskId: null })} onSubmit={saveTask}/>}
    {focusMode && <FocusMode tasks={data.tasks} timer={timer} onClose={closeFocusMode}/>}
  </div>;
}

function useVisibleTasks(tasks: Task[], view: View, query: string) {
  return useMemo(() => {
    const today = dateKey();
    let result = tasks.filter((task) => {
      if (view === "today") return task.dueDate !== "" && task.dueDate <= today;
      if (view === "inbox") return task.dueDate === "";
      if (view === "upcoming") return task.dueDate > today;
      return view.startsWith("project:") && task.projectId === view.slice(8);
    });
    if (query.trim()) {
      const needle = query.trim().toLowerCase();
      result = result.filter((task) => `${task.title} ${task.description}`.toLowerCase().includes(needle));
    }
    return result.sort((a, b) => Number(a.completed) - Number(b.completed)
      || (a.dueDate || "9999").localeCompare(b.dueDate || "9999") || b.createdAt - a.createdAt);
  }, [tasks, view, query]);
}

function Topbar({ query, searchRef, onQuery, onAdd }: { query: string; searchRef: RefObject<HTMLInputElement | null>; onQuery: (value: string) => void; onAdd: () => void }) {
  return <header className="ff-topbar"><div className="ff-brand"><span className="ff-logo">◔</span><strong>FocusFlow</strong><small>WEB</small></div><label className="ff-search"><Icon name="search" size={15}/><input ref={searchRef} value={query} onChange={(event) => onQuery(event.target.value)} placeholder="搜索任务"/><kbd>Ctrl K</kbd></label><button className="ff-button secondary" onClick={onAdd}><Icon name="plus" size={15}/>新建任务</button></header>;
}

function Sidebar({ view, tasks, projects, onView, onAddProject }: { view: View; tasks: Task[]; projects: Project[]; onView: (view: View) => void; onAddProject: () => void }) {
  const today = dateKey();
  return <aside className="ff-sidebar"><nav aria-label="待办导航"><NavButton icon="sun" label="今天" active={view === "today"} count={tasks.filter((task) => !task.completed && task.dueDate !== "" && task.dueDate <= today).length} onClick={() => onView("today")}/><NavButton icon="inbox" label="收件箱" active={view === "inbox"} count={tasks.filter((task) => !task.completed && !task.dueDate).length} onClick={() => onView("inbox")}/><NavButton icon="calendar" label="即将到来" active={view === "upcoming"} onClick={() => onView("upcoming")}/></nav><div className="ff-sidebar-rule"/><div className="ff-project-heading"><span>项目</span><button onClick={onAddProject} aria-label="新建项目"><Icon name="plus" size={14}/></button></div><nav className="ff-projects">{projects.map((project) => <button key={project.id} className={view === `project:${project.id}` ? "active" : ""} onClick={() => onView(`project:${project.id}`)}><i style={{ background: project.color }}/><span>{project.name}</span></button>)}</nav><div className="ff-sidebar-rule"/><nav><NavButton icon="chart" label="统计" active={view === "statistics"} onClick={() => onView("statistics")}/><NavButton icon="settings" label="设置" active={view === "settings"} onClick={() => onView("settings")}/></nav><p className="ff-local-note">数据仅保存在当前浏览器</p></aside>;
}

function Workspace(props: { view: View; tasks: Task[]; projects: Project[]; visibleTasks: Task[]; durations: Record<TimerPhase, number>; timer: TimerModel; onView: (view: View) => void; onAdd: () => void; onEdit: (task: Task) => void; onToggle: (id: string) => void; onDelete: (id: string) => void; onFocusMode: () => void; onDurations: (value: Record<TimerPhase, number>) => void }) {
  const { view, tasks, projects, visibleTasks, durations, timer } = props;
  const title = view === "today" ? greeting() : view === "inbox" ? "收件箱" : view === "upcoming" ? "即将到来" : view === "statistics" ? "统计" : view === "settings" ? "设置" : projects.find((project) => `project:${project.id}` === view)?.name ?? "项目";
  const phaseSeconds = durations[timer.phase] * 60;
  const progress = phaseSeconds ? Math.max(0, Math.min(100, ((phaseSeconds - timer.remaining) / phaseSeconds) * 100)) : 0;
  return <main className="ff-main"><div className="ff-content"><div className="ff-page-title"><div><p>{view === "today" ? dateKey() : "FOCUSFLOW"}</p><h1>{title}</h1></div>{view !== "statistics" && view !== "settings" && <button className="ff-button secondary" onClick={props.onAdd}><Icon name="plus" size={15}/>添加</button>}</div>{view === "statistics" ? <Stats tasks={tasks} projects={projects}/> : view === "settings" ? <Settings durations={durations} onChange={props.onDurations}/> : <><TimerPanel timer={timer} progress={progress} tasks={tasks} onFocus={props.onFocusMode}/><TaskList tasks={visibleTasks} projects={projects} onToggle={props.onToggle} onEdit={props.onEdit} onFocus={(id) => { timer.setTaskId(id); props.onView("today"); }} onDelete={props.onDelete}/><p className="ff-shortcut"><kbd>Ctrl</kbd><span>+</span><kbd>N</kbd><span>快速添加任务</span></p></>}</div></main>;
}

function TaskList({ tasks, projects, onToggle, onEdit, onFocus, onDelete }: { tasks: Task[]; projects: Project[]; onToggle: (id: string) => void; onEdit: (task: Task) => void; onFocus: (id: string) => void; onDelete: (id: string) => void }) {
  if (tasks.length === 0) return <div className="ff-empty"><span>✦</span><strong>这里很安静。</strong><p>添加一项任务，给今天一个清晰的开始。</p></div>;
  return <div className="ff-task-list">{tasks.map((task) => <div className={`ff-task ${task.completed ? "is-done" : ""}`} key={task.id}><button className="ff-check" onClick={() => onToggle(task.id)} aria-label={task.completed ? "恢复任务" : "完成任务"}>{task.completed ? "✓" : ""}</button><button className="ff-task-copy" onClick={() => onEdit(task)}><strong>{task.title}</strong><span>{task.dueDate || "无日期"}{task.projectId ? ` · ${projects.find((project) => project.id === task.projectId)?.name ?? ""}` : ""}{task.pomodoros ? ` · ${task.pomodoros} 个番茄` : ""}</span></button>{task.priority !== "none" && <i className={`ff-priority ${task.priority}`} aria-label={`${task.priority} priority`}/>}<button className="ff-icon-button ff-task-play" onClick={() => onFocus(task.id)} title="选择为专注任务"><Icon name="play" size={15}/></button><button className="ff-icon-button ff-task-delete" onClick={() => onDelete(task.id)} title="删除任务"><Icon name="trash" size={15}/></button></div>)}</div>;
}

function TimerPanel({ timer, progress, tasks, onFocus }: { timer: TimerModel; progress: number; tasks: Task[]; onFocus: () => void }) {
  return <section className="ff-timer"><div className="ff-timer-head"><div className="ff-phases">{(["focus", "short", "long"] as TimerPhase[]).map((phase) => <button key={phase} className={timer.phase === phase ? "active" : ""} onClick={() => timer.selectPhase(phase)}>{phase === "focus" ? "专注" : phase === "short" ? "短休息" : "长休息"}</button>)}</div><button className="ff-focus-link" onClick={onFocus}><Icon name="expand" size={14}/>专注模式</button></div><div className="ff-time"><small>{timer.phase === "focus" ? "FOCUS" : "BREAK"}</small><strong>{formatTime(timer.remaining)}</strong></div><div className="ff-progress"><i style={{ width: `${progress}%` }}/></div><select className="ff-task-picker" value={timer.taskId} onChange={(event) => timer.setTaskId(event.target.value)}><option value="">未选择任务</option>{tasks.filter((task) => !task.completed).map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}</select><div className="ff-timer-actions"><button className="ff-button primary" onClick={() => timer.setRunning((value) => !value)}><Icon name={timer.running ? "pause" : "play"}/>{timer.running ? "暂停" : "开始"}</button><button className="ff-icon-button bordered" onClick={timer.reset} title="重置"><Icon name="reset"/></button><button className="ff-icon-button bordered" onClick={() => timer.selectPhase(timer.phase === "focus" ? "short" : "focus")} title="跳过"><Icon name="skip"/></button></div></section>;
}

function TaskDialog({ draft, projects, editing, onChange, onClose, onSubmit }: { draft: TaskDraft; projects: Project[]; editing: boolean; onChange: (draft: TaskDraft) => void; onClose: () => void; onSubmit: (event: FormEvent) => void }) {
  return <div className="ff-dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}><form className="ff-dialog" onSubmit={onSubmit}><div><p>TASK</p><h2>{editing ? "编辑任务" : "新建任务"}</h2></div><label>标题<input autoFocus value={draft.title} onChange={(event) => onChange({ ...draft, title: event.target.value })} required/></label><label>备注<textarea value={draft.description} onChange={(event) => onChange({ ...draft, description: event.target.value })} rows={3}/></label><div className="ff-form-grid"><label>日期<input type="date" value={draft.dueDate} onChange={(event) => onChange({ ...draft, dueDate: event.target.value })}/></label><label>优先级<select value={draft.priority} onChange={(event) => onChange({ ...draft, priority: event.target.value as Priority })}><option value="none">无</option><option value="low">低</option><option value="medium">中</option><option value="high">高</option></select></label></div><label>项目<select value={draft.projectId} onChange={(event) => onChange({ ...draft, projectId: event.target.value })}><option value="">无项目</option>{projects.map((project) => <option value={project.id} key={project.id}>{project.name}</option>)}</select></label><div className="ff-dialog-actions"><button type="button" className="ff-button secondary" onClick={onClose}>取消</button><button className="ff-button primary">保存</button></div></form></div>;
}

function FocusMode({ tasks, timer, onClose }: { tasks: Task[]; timer: TimerModel; onClose: () => void }) {
  return <div className="ff-focus-mode"><button className="ff-focus-close" onClick={onClose}>退出专注 <kbd>Esc</kbd></button><span>{timer.phase === "focus" ? "专注" : "休息"}</span><strong>{formatTime(timer.remaining)}</strong><p>{tasks.find((task) => task.id === timer.taskId)?.title ?? "此刻只做一件事"}</p><button className="ff-button primary large" onClick={() => timer.setRunning((value) => !value)}><Icon name={timer.running ? "pause" : "play"}/>{timer.running ? "暂停" : "开始"}</button></div>;
}

function NavButton({ icon, label, active, count, onClick }: { icon: string; label: string; active: boolean; count?: number; onClick: () => void }) {
  return <button className={`ff-nav-button ${active ? "active" : ""}`} onClick={onClick}><Icon name={icon}/><span>{label}</span>{count ? <b>{count}</b> : null}</button>;
}

function Stats({ tasks, projects }: { tasks: Task[]; projects: Project[] }) {
  const done = tasks.filter((task) => task.completed).length;
  const pomodoros = tasks.reduce((sum, task) => sum + task.pomodoros, 0);
  return <div className="ff-stats"><div><span>已完成</span><strong>{done}</strong><small>项任务</small></div><div><span>专注次数</span><strong>{pomodoros}</strong><small>个番茄</small></div><div><span>完成率</span><strong>{tasks.length ? Math.round(done / tasks.length * 100) : 0}%</strong><small>全部任务</small></div><div><span>项目</span><strong>{projects.length}</strong><small>个进行中项目</small></div></div>;
}

function Settings({ durations, onChange }: { durations: Record<TimerPhase, number>; onChange: (value: Record<TimerPhase, number>) => void }) {
  return <section className="ff-settings"><div><h2>计时器</h2><p>设置每个阶段的分钟数。</p></div>{(["focus", "short", "long"] as TimerPhase[]).map((phase) => <label key={phase}><span>{phase === "focus" ? "专注" : phase === "short" ? "短休息" : "长休息"}</span><input type="number" min="1" max="120" value={durations[phase]} onChange={(event) => onChange({ ...durations, [phase]: Math.max(1, Number(event.target.value) || 1) })}/><i>分钟</i></label>)}<p className="ff-settings-note">任务与设置存放在浏览器 localStorage，清理浏览器数据时会一并删除。</p></section>;
}

function Icon({ name, size = 17 }: { name: string; size?: number }) {
  const paths: Record<string, ReactNode> = {
    sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.66 6.34l1.41-1.41"/></>,
    inbox: <><path d="M4 5h16l2 9h-5l-2 3H9l-2-3H2l2-9Z"/><path d="M9 10h6"/></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></>,
    chart: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></>,
    settings: <><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.83 2.83-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 .6 1.7 1.7 0 0 0-.4 1.1V21h-4v-.1A1.7 1.7 0 0 0 8.6 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.6-1H3v-4h.1A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.88l-.06-.06 2.83-2.83.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.6V3h4v.1A1.7 1.7 0 0 0 15 4.6a1.7 1.7 0 0 0 1.88-.34l.06-.06 2.83 2.83-.06.06A1.7 1.7 0 0 0 19.4 9a1.7 1.7 0 0 0 1.6 1h.1v4H21a1.7 1.7 0 0 0-1.6 1Z"/></>,
    plus: <path d="M12 5v14M5 12h14"/>, play: <path d="m8 5 11 7-11 7V5Z"/>,
    pause: <path d="M9 5v14M15 5v14"/>, reset: <><path d="M4 4v6h6"/><path d="M5.1 15a8 8 0 1 0 .9-8.5L4 10"/></>,
    skip: <><path d="m5 5 10 7L5 19V5Z"/><path d="M19 5v14"/></>,
    trash: <><path d="M4 7h16M9 7V4h6v3M7 7l1 14h8l1-14M10 11v6M14 11v6"/></>,
    search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
    expand: <path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function toDraft(task: Task): TaskDraft {
  return { title: task.title, description: task.description, priority: task.priority, dueDate: task.dueDate, projectId: task.projectId };
}

function createTask(draft: TaskDraft): Task {
  return { id: makeId(), ...draft, title: draft.title.trim(), completed: false, createdAt: Date.now(), completedAt: null, pomodoros: 0 };
}

function greeting() {
  const hour = new Date().getHours();
  return hour < 11 ? "早上好。" : hour < 18 ? "下午好。" : "晚上好。";
}

function formatTime(seconds: number) {
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}
