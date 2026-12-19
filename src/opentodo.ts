// OpenTodo data: settings, fetching through the Home Screens proxy, and the
// pure list logic (Today, Upcoming, Inbox …).
//
// The list rules follow OpenTodo's own web app (web/src/lib/inbox.ts,
// views.ts, dayLists.ts, ordering.ts), as ported by the official Home
// Assistant integration, so a count on the wall matches the count in the app.

export const PLUGIN_ID = 'opentodo-tasks';

export const DEFAULT_POLL_SECONDS = 120;
export const MIN_POLL_SECONDS = 30;
export const CIPHERTEXT_PREFIX = 'enc:v1:';
const MAX_DEPTH = 64;

// ─── Types ───────────────────────────────────────────────────────────────────

export interface Due {
  date: string; // YYYY-MM-DD
  time?: string; // HH:MM
  tz?: string; // IANA zone, only with time
}

export interface Task {
  id: string;
  title: string;
  project_id: string | null;
  parent_id: string | null;
  priority: number; // 1 highest … 4 default
  due: Due | null;
  deadline: string | null;
  start: string | null; // "someday" | YYYY-MM-DD | null
  labels: string[];
  evening: boolean;
  position: number;
  completed_at: number | null;
  deleted_at: number | null;
  recurrence: string | null;
  assignee_id: string | null;
  blocked_by: string[];
}

export interface Project {
  id: string;
  name: string;
  color: string;
  parent_id: string | null;
  archived: boolean;
  deleted_at: number | null;
}

export interface Label {
  id: string;
  name: string;
  color: string;
  deleted_at: number | null;
}

export interface View {
  id: string;
  name: string;
  kind: string;
  deleted_at: number | null;
}

export type ListKind = 'today' | 'upcoming' | 'inbox' | 'all' | 'view';
export const LIST_KINDS: ListKind[] = ['today', 'upcoming', 'inbox', 'all', 'view'];

export type GroupBy = 'auto' | 'none' | 'day' | 'project';

// ─── Settings ────────────────────────────────────────────────────────────────

export interface PluginSettings {
  serverUrl: string; // '' when not set yet
  pollSeconds: number;
}

/** "nas:8080", "http://192.168.1.20:8080/", "https://todo.x.dk/api/v1" → base URL. */
export function normalizeServerUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let url = raw.trim();
  if (!url) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = `http://${url}`;
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    let path = u.pathname.replace(/\/+$/, '');
    if (path.endsWith('/api/v1')) path = path.slice(0, -'/api/v1'.length);
    return `${u.protocol}//${u.host}${path}`;
  } catch {
    return '';
  }
}

export function readSettings(raw: Record<string, unknown> | undefined | null): PluginSettings {
  const r = raw ?? {};
  const pollRaw = Number(r.pollSeconds);
  const poll = Number.isFinite(pollRaw) && pollRaw > 0 ? Math.max(MIN_POLL_SECONDS, pollRaw) : DEFAULT_POLL_SECONDS;
  return { serverUrl: normalizeServerUrl(r.serverUrl), pollSeconds: poll };
}

export function getSettings(): PluginSettings {
  let raw: Record<string, unknown> | undefined;
  try {
    raw = window.__HS_SDK__?.getPluginSettings?.(PLUGIN_ID);
  } catch {
    raw = undefined;
  }
  return readSettings(raw);
}

/** The hub's time zone (Settings → Location), else the browser's. */
export function hostTimeZone(): string {
  try {
    const tz = window.__HS_SDK__?.getHostSettings?.().timezone;
    if (tz) return tz;
  } catch {
    /* fall through */
  }
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

// ─── Normalizing API answers ─────────────────────────────────────────────────

const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
const strOrNull = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

function normDue(v: unknown): Due | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.date)) return null;
  const due: Due = { date: o.date };
  if (typeof o.time === 'string' && /^\d{2}:\d{2}/.test(o.time)) due.time = o.time.slice(0, 5);
  if (due.time && typeof o.tz === 'string' && o.tz) due.tz = o.tz;
  return due;
}

function listOf(json: unknown, name: string): Record<string, unknown>[] {
  if (!json || typeof json !== 'object') throw new Error(`expected an object with "${name}"`);
  const arr = (json as Record<string, unknown>)[name];
  if (!Array.isArray(arr)) throw new Error(`"${name}" is missing`);
  return arr.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && typeof (x as any).id === 'string');
}

export function normalizeTasks(json: unknown): Task[] {
  return listOf(json, 'tasks').map((t) => ({
    id: t.id as string,
    title: str(t.title),
    project_id: strOrNull(t.project_id),
    parent_id: strOrNull(t.parent_id),
    priority: typeof t.priority === 'number' && t.priority >= 1 && t.priority <= 4 ? t.priority : 4,
    due: normDue(t.due),
    deadline: typeof t.deadline === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.deadline) ? t.deadline : null,
    start: strOrNull(t.start),
    labels: Array.isArray(t.labels) ? t.labels.filter((x): x is string => typeof x === 'string') : [],
    evening: t.evening === true,
    position: typeof t.position === 'number' ? t.position : 0,
    completed_at: numOrNull(t.completed_at),
    deleted_at: numOrNull(t.deleted_at),
    recurrence: strOrNull(t.recurrence),
    assignee_id: strOrNull(t.assignee_id),
    blocked_by: Array.isArray(t.blocked_by) ? t.blocked_by.filter((x): x is string => typeof x === 'string') : [],
  }));
}

export function normalizeProjects(json: unknown): Project[] {
  return listOf(json, 'projects').map((p) => ({
    id: p.id as string,
    name: str(p.name),
    color: str(p.color),
    parent_id: strOrNull(p.parent_id),
    archived: p.archived === true,
    deleted_at: numOrNull(p.deleted_at),
  }));
}

export function normalizeLabels(json: unknown): Label[] {
  return listOf(json, 'labels').map((l) => ({
    id: l.id as string,
    name: str(l.name),
    color: str(l.color),
    deleted_at: numOrNull(l.deleted_at),
  }));
}

export function normalizeViews(json: unknown): View[] {
  return listOf(json, 'views').map((v) => ({
    id: v.id as string,
    name: str(v.name),
    kind: str(v.kind),
    deleted_at: numOrNull(v.deleted_at),
  }));
}

export function isCiphertext(v: unknown): boolean {
  return typeof v === 'string' && v.startsWith(CIPHERTEXT_PREFIX);
}

// ─── Dates ───────────────────────────────────────────────────────────────────

/** Wall-clock parts of an instant in a zone. */
function zonedParts(ms: number, tz: string): { date: string; time: string } {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const p: Record<string, string> = {};
  for (const part of fmt.formatToParts(new Date(ms))) p[part.type] = part.value;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

export function todayIn(tz: string, now: number = Date.now()): string {
  try {
    return zonedParts(now, tz).date;
  } catch {
    return zonedParts(now, 'UTC').date;
  }
}

/** Offset (ms) of `tz` from UTC at instant `ms`. */
function zoneOffset(ms: number, tz: string): number {
  const { date, time } = zonedParts(ms, tz);
  const asUtc = Date.parse(`${date}T${time}:00Z`);
  return asUtc - Math.floor(ms / 60000) * 60000;
}

/**
 * The due value as shown in zone `tz`: date and optional time. A floating
 * time stays as written; a zoned one (`due.tz`) is converted.
 */
export function localDue(due: Due | null, tz: string): { date: string; time?: string } | null {
  if (!due) return null;
  if (!due.time || !due.tz || due.tz === tz) return { date: due.date, time: due.time };
  try {
    const guess = Date.parse(`${due.date}T${due.time}:00Z`);
    const instant = guess - zoneOffset(guess, due.tz);
    const p = zonedParts(instant, tz);
    return { date: p.date, time: p.time };
  } catch {
    return { date: due.date, time: due.time };
  }
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// ─── Membership (as in the app) ──────────────────────────────────────────────

export const isOpen = (t: Task): boolean => !t.completed_at && !t.deleted_at;
const isSomeday = (t: Task): boolean => t.start === 'someday';
const isDeferred = (t: Task, today: string): boolean => !!t.start && t.start !== 'someday' && t.start > today;
const isStarted = (t: Task, today: string): boolean => !!t.start && t.start !== 'someday' && t.start <= today;
export const isActive = (t: Task, today: string): boolean => !isSomeday(t) && !isDeferred(t, today);
const isPlaced = (t: Task): boolean => t.project_id != null || !!t.due || !!t.start;

/** Today: open, and due today or earlier, a deadline reached, or a start date come. */
export function inToday(t: Task, today: string, tz: string): boolean {
  if (!isOpen(t)) return false;
  const due = localDue(t.due, tz)?.date ?? null;
  return (due != null && due <= today) || (t.deadline != null && t.deadline <= today) || isStarted(t, today);
}

/** Overdue: due before today, or a deadline passed and not planned for today. */
export function isOverdue(t: Task, today: string, tz: string): boolean {
  if (!isOpen(t)) return false;
  const due = localDue(t.due, tz)?.date ?? null;
  return (due != null && due < today) || (t.deadline != null && t.deadline < today && due !== today);
}

export function isInbox(t: Task, byId: Map<string, Task>): boolean {
  if (!isOpen(t) || isPlaced(t)) return false;
  let parent = t.parent_id;
  for (let depth = 0; parent && depth < MAX_DEPTH; depth++) {
    const p = byId.get(parent);
    if (!p) break;
    if (isPlaced(p)) return false;
    parent = p.parent_id;
  }
  return true;
}

/** The date a task sits on in Upcoming: its due date, else a deadline, else a start date. */
export function planDate(t: Task, tz: string): string | null {
  const due = localDue(t.due, tz)?.date;
  if (due) return due;
  if (t.deadline) return t.deadline;
  if (t.start && t.start !== 'someday') return t.start;
  return null;
}

// ─── Order ───────────────────────────────────────────────────────────────────

function dueKey(t: Task, tz: string): [number, string, string] {
  const d = localDue(t.due, tz);
  if (!d) return t.deadline ? [0, t.deadline, '99:99'] : [1, '', ''];
  return [0, d.date, d.time ?? '99:99'];
}

function cmp(a: (string | number)[], b: (string | number)[]): number {
  for (let i = 0; i < a.length; i++) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return 0;
}

/** Today's order: due (timed before untimed), then priority, then the manual order. */
export function byDueThenPriority(tz: string) {
  return (a: Task, b: Task): number =>
    cmp([...dueKey(a, tz), a.priority, a.position, a.id], [...dueKey(b, tz), b.priority, b.position, b.id]);
}

const byPosition = (a: Task, b: Task): number => cmp([a.position, a.id], [b.position, b.id]);

// ─── Selection for a module ──────────────────────────────────────────────────

/** Lines, commas or semicolons → trimmed, lowercased names. */
export function parseNameList(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => String(x).trim().toLowerCase()).filter(Boolean);
  if (typeof v !== 'string') return [];
  return v
    .split(/[\n,;]+/)
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
}

export interface Snapshot {
  at: number;
  tasks: Task[];
  projects: Project[];
  labels: Label[];
  /** Tasks of a saved view, keyed by the view's name or id as configured. */
  viewTasks?: Record<string, Task[]>;
  views?: View[];
}

export interface ListOptions {
  list: ListKind;
  upcomingDays: number;
  projects: string[]; // names (lowercase); empty = all
  includeSubprojects: boolean;
  labels: string[]; // names (lowercase); empty = all
  hideSubtasks: boolean;
  hideNoDate: boolean;
  viewTasks?: Task[] | null; // for list === 'view'
}

export interface ListItem {
  task: Task;
  overdue: boolean;
  date: string | null; // plan date in tz
  time: string | null;
}

/** Project ids matching the configured names, with their sub-projects when asked. */
export function projectIdsFor(names: string[], projects: Project[], withChildren: boolean): Set<string> | null {
  if (!names.length) return null;
  const wanted = new Set(names);
  const ids = new Set(projects.filter((p) => wanted.has(p.name.trim().toLowerCase()) || wanted.has(p.id.toLowerCase())).map((p) => p.id));
  if (withChildren) {
    let grew = true;
    while (grew) {
      grew = false;
      for (const p of projects) {
        if (p.parent_id && ids.has(p.parent_id) && !ids.has(p.id)) {
          ids.add(p.id);
          grew = true;
        }
      }
    }
  }
  return ids;
}

export function selectTasks(snap: Snapshot, opts: ListOptions, tz: string, now: number = Date.now()): ListItem[] {
  const today = todayIn(tz, now);
  const byId = new Map(snap.tasks.map((t) => [t.id, t]));
  const archived = new Set(snap.projects.filter((p) => p.archived || p.deleted_at).map((p) => p.id));
  const projectIds = projectIdsFor(opts.projects, snap.projects, opts.includeSubprojects);
  const labelIds = opts.labels.length
    ? new Set(snap.labels.filter((l) => opts.labels.includes(l.name.trim().toLowerCase()) || opts.labels.includes(l.id.toLowerCase())).map((l) => l.id))
    : null;

  let pool: Task[];
  if (opts.list === 'view') {
    // The server already applied the view's query and sort.
    pool = (opts.viewTasks ?? []).filter(isOpen);
  } else {
    pool = snap.tasks.filter((t) => isOpen(t) && !(t.project_id && archived.has(t.project_id)));
    switch (opts.list) {
      case 'today':
        pool = pool.filter((t) => inToday(t, today, tz));
        break;
      case 'upcoming': {
        const end = addDays(today, Math.max(0, opts.upcomingDays - 1));
        pool = pool.filter((t) => {
          if (!isActive(t, today) && !inToday(t, today, tz)) return false;
          const d = planDate(t, tz);
          return d != null && d <= end;
        });
        break;
      }
      case 'inbox':
        pool = pool.filter((t) => isInbox(t, byId));
        break;
      case 'all':
        pool = pool.filter((t) => isActive(t, today) || inToday(t, today, tz));
        break;
    }
  }

  if (projectIds) pool = pool.filter((t) => t.project_id != null && projectIds.has(t.project_id));
  if (labelIds) pool = pool.filter((t) => t.labels.some((id) => labelIds.has(id)));
  if (opts.hideSubtasks) pool = pool.filter((t) => !t.parent_id || !byId.has(t.parent_id));
  if (opts.hideNoDate) pool = pool.filter((t) => planDate(t, tz) != null);

  if (opts.list === 'inbox') pool = [...pool].sort(byPosition);
  else if (opts.list !== 'view') pool = [...pool].sort(byDueThenPriority(tz));

  return pool.map((task) => {
    const d = localDue(task.due, tz);
    return {
      task,
      overdue: isOverdue(task, today, tz),
      date: planDate(task, tz),
      time: d?.time ?? null,
    };
  });
}

export interface Group {
  key: string;
  kind: 'overdue' | 'day' | 'nodate' | 'project' | 'all';
  date?: string;
  projectId?: string | null;
  items: ListItem[];
}

export function groupItems(items: ListItem[], by: GroupBy, list: ListKind, projects: Project[], today: string): Group[] {
  const mode: GroupBy = by === 'auto' ? (list === 'upcoming' ? 'day' : list === 'today' ? 'day' : 'none') : by;
  if (mode === 'none') return items.length ? [{ key: 'all', kind: 'all', items }] : [];
  const groups = new Map<string, Group>();
  const push = (key: string, make: () => Group, item: ListItem) => {
    let g = groups.get(key);
    if (!g) {
      g = make();
      groups.set(key, g);
    }
    g.items.push(item);
  };
  for (const it of items) {
    if (mode === 'day') {
      if (it.overdue) push('overdue', () => ({ key: 'overdue', kind: 'overdue', items: [] }), it);
      else if (it.date && it.date >= today) push(`d:${it.date}`, () => ({ key: `d:${it.date}`, kind: 'day', date: it.date!, items: [] }), it);
      else if (it.date) push(`d:${today}`, () => ({ key: `d:${today}`, kind: 'day', date: today, items: [] }), it);
      else push('nodate', () => ({ key: 'nodate', kind: 'nodate', items: [] }), it);
    } else {
      const pid = it.task.project_id;
      push(`p:${pid ?? ''}`, () => ({ key: `p:${pid ?? ''}`, kind: 'project', projectId: pid, items: [] }), it);
    }
  }
  const out = [...groups.values()];
  if (mode === 'day') {
    const rank = (g: Group) => (g.kind === 'overdue' ? '0' : g.kind === 'day' ? `1${g.date}` : '2');
    out.sort((a, b) => (rank(a) < rank(b) ? -1 : rank(a) > rank(b) ? 1 : 0));
  } else {
    const pos = new Map(projects.map((p, i) => [p.id, i]));
    out.sort((a, b) => (a.projectId == null ? -1 : pos.get(a.projectId) ?? 1e9) - (b.projectId == null ? -1 : pos.get(b.projectId) ?? 1e9));
  }
  return out;
}

// ─── Shared state ────────────────────────────────────────────────────────────

export const STATIC_STATE_KEYS = [
  'today_count',
  'overdue_count',
  'any_overdue',
  'inbox_count',
  'next_title',
  'next_due',
  'status',
] as const;

export const projectStateKey = (id: string) => `project.${id}`;

export function computeState(snap: Snapshot, tz: string, now: number = Date.now()): Record<string, string> {
  const today = todayIn(tz, now);
  const byId = new Map(snap.tasks.map((t) => [t.id, t]));
  const archived = new Set(snap.projects.filter((p) => p.archived || p.deleted_at).map((p) => p.id));
  const live = snap.tasks.filter((t) => isOpen(t) && !(t.project_id && archived.has(t.project_id)));
  const todayList = live.filter((t) => inToday(t, today, tz)).sort(byDueThenPriority(tz));
  const overdue = todayList.filter((t) => isOverdue(t, today, tz));
  const inbox = live.filter((t) => isInbox(t, byId));

  // Next: the first task of Today, else the next dated task ahead.
  const ahead = live
    .filter((t) => isActive(t, today) && planDate(t, tz) != null)
    .sort(byDueThenPriority(tz));
  const next = todayList[0] ?? ahead[0];
  const nextDue = next ? localDue(next.due, tz) : null;

  const out: Record<string, string> = {
    today_count: String(todayList.length),
    overdue_count: String(overdue.length),
    any_overdue: overdue.length > 0 ? 'true' : 'false',
    inbox_count: String(inbox.length),
    next_title: next ? displayTitle(next.title) : '',
    next_due: nextDue ? (nextDue.time ? `${nextDue.date}T${nextDue.time}` : nextDue.date) : next?.deadline ?? '',
    status: 'ok',
  };
  for (const p of snap.projects) {
    if (p.archived || p.deleted_at) continue;
    out[projectStateKey(p.id)] = String(live.filter((t) => t.project_id === p.id && isActive(t, today)).length);
  }
  return out;
}

/** An end-to-end encrypted title can't be shown; the server never sees it. */
export function displayTitle(title: string): string {
  return isCiphertext(title) ? '🔒' : title;
}

// ─── Fetching (shared, deduplicated) ─────────────────────────────────────────

export type FetchErrorKind =
  | 'notConfigured'
  | 'missing'
  | 'auth'
  | 'scope'
  | 'notFound'
  | 'restricted'
  | 'encrypted'
  | 'rateLimit'
  | 'upstream'
  | 'proxy'
  | 'proxyFailed'
  | 'timeout'
  | 'tooLarge'
  | 'network'
  | 'format';

export class FetchError extends Error {
  constructor(message: string, public readonly kind: FetchErrorKind, public readonly status?: number) {
    super(message);
  }
}

interface ErrorBody {
  msg: string;
  /** OpenTodo's own error code when the answer came from OpenTodo. */
  code: string | null;
  /** Home Screens' proxy error string, when it came from the proxy. */
  proxyError: string | null;
  /** The proxy's `detail` (Node's error message on the hub), when it gave one. */
  detail: string | null;
}

async function readError(res: Response): Promise<ErrorBody> {
  let text = '';
  try {
    text = await res.text();
  } catch {
    /* ignore */
  }
  try {
    const j = JSON.parse(text) as Record<string, unknown>;
    if (j.error && typeof j.error === 'object') {
      const e = j.error as Record<string, unknown>;
      return { msg: str(e.message, `HTTP ${res.status}`), code: str(e.code) || 'error', proxyError: null, detail: null };
    }
    const msg = str(j.message) || str(j.error) || res.statusText || `HTTP ${res.status}`;
    return { msg, code: null, proxyError: typeof j.error === 'string' ? j.error : null, detail: str(j.detail) || null };
  } catch {
    return { msg: text.slice(0, 200) || res.statusText || `HTTP ${res.status}`, code: null, proxyError: null, detail: null };
  }
}

export async function apiGet(settings: PluginSettings, path: string, ttlMs: number): Promise<unknown> {
  if (!settings.serverUrl) throw new FetchError('server address not set', 'notConfigured');
  const sdk = window.__HS_SDK__;
  if (!sdk?.pluginFetch) throw new FetchError('Home Screens SDK not ready yet', 'network');

  let res: Response;
  try {
    res = await sdk.pluginFetch(PLUGIN_ID, {
      url: settings.serverUrl + path,
      method: 'GET',
      headers: { Accept: 'application/json' },
      secretInjections: { header: { Authorization: 'Bearer {{api_token}}' } },
      cacheTtlMs: Math.max(1000, ttlMs),
    });
  } catch (e) {
    throw new FetchError(e instanceof Error ? e.message : 'request failed', 'network');
  }

  if (!res.ok) {
    const { msg, code, proxyError, detail } = await readError(res);
    if (code) {
      // From OpenTodo itself.
      if (res.status === 401) throw new FetchError(msg, 'auth', 401);
      if (code === 'insufficient_scope') throw new FetchError(msg, 'scope', res.status);
      if (code === 'token_restricted') throw new FetchError(msg, 'restricted', res.status);
      if (code === 'encryption_enabled') throw new FetchError(msg, 'encrypted', res.status);
      if (res.status === 404) throw new FetchError(msg, 'notFound', 404);
      if (res.status === 429) throw new FetchError(msg, 'rateLimit', 429);
      throw new FetchError(msg, 'upstream', res.status);
    }
    if (res.status === 409 && proxyError === 'secret_missing') throw new FetchError(msg, 'missing', 409);
    if (res.status === 429) throw new FetchError(msg, 'rateLimit', 429);
    if (res.status === 502 && /too large/i.test(msg)) throw new FetchError(msg, 'tooLarge', 502);
    if (res.status === 500 && /plugin proxy request failed/i.test(msg)) {
      // The hub could not complete the request; `detail` says why.
      const why = detail ?? '';
      if (/timeout|timed out|aborted/i.test(why)) throw new FetchError(why, 'timeout', 500);
      throw new FetchError(why || msg, 'proxyFailed', 500);
    }
    if (res.status === 401) throw new FetchError(msg, 'auth', 401);
    throw new FetchError(msg, 'proxy', res.status);
  }

  try {
    return await res.json();
  } catch {
    throw new FetchError('response was not valid JSON', 'format');
  }
}

function parse<T>(fn: (j: unknown) => T, json: unknown): T {
  try {
    return fn(json);
  } catch (e) {
    throw new FetchError(e instanceof Error ? e.message : 'unexpected response', 'format');
  }
}

/** Finds a saved list view by id or name (case-insensitive). */
export function findView(views: View[], ref: string): View | null {
  const r = ref.trim().toLowerCase();
  if (!r) return null;
  const live = views.filter((v) => !v.deleted_at);
  return live.find((v) => v.id.toLowerCase() === r) ?? live.find((v) => v.name.trim().toLowerCase() === r) ?? null;
}

async function doFetch(settings: PluginSettings, viewRefs: string[]): Promise<Snapshot> {
  const ttl = settings.pollSeconds * 1000 - 500;
  const [tj, pj, lj] = await Promise.all([
    apiGet(settings, '/api/v1/tasks', ttl),
    apiGet(settings, '/api/v1/projects', ttl),
    apiGet(settings, '/api/v1/labels', ttl),
  ]);
  const snap: Snapshot = {
    at: Date.now(),
    tasks: parse(normalizeTasks, tj),
    projects: parse(normalizeProjects, pj),
    labels: parse(normalizeLabels, lj),
  };
  if (viewRefs.length) {
    snap.views = parse(normalizeViews, await apiGet(settings, '/api/v1/views', ttl));
    snap.viewTasks = {};
    for (const ref of viewRefs) {
      const v = findView(snap.views, ref);
      if (!v) continue;
      snap.viewTasks[ref] = parse(normalizeTasks, await apiGet(settings, `/api/v1/views/${encodeURIComponent(v.id)}/tasks`, ttl));
    }
  }
  return snap;
}

let last: Snapshot | null = null;
let lastKey = '';
let inflight: Promise<Snapshot> | null = null;
let inflightKey = '';

/** Saved views asked for by any module on the page. */
const wantedViews = new Set<string>();

export function registerView(ref: string): () => void {
  const r = ref.trim();
  if (!r) return () => {};
  wantedViews.add(r);
  return () => wantedViews.delete(r);
}

/** Exposed for tests. */
export function _resetCache(): void {
  last = null;
  lastKey = '';
  inflight = null;
  inflightKey = '';
  wantedViews.clear();
}

export function lastSnapshot(): Snapshot | null {
  return last;
}

/**
 * A snapshot no older than `maxAgeMs`, sharing one in-flight request between
 * every caller (display modules and the state provider).
 */
export async function getSnapshot(settings: PluginSettings, maxAgeMs: number): Promise<Snapshot> {
  const views = [...wantedViews].sort();
  const key = `${settings.serverUrl}|${views.join('\n')}`;
  if (last && lastKey === key && Date.now() - last.at < maxAgeMs) return last;
  if (inflight && inflightKey === key) return inflight;
  inflightKey = key;
  const p = doFetch(settings, views);
  inflight = p;
  try {
    const snap = await p;
    if (inflightKey === key) {
      last = snap;
      lastKey = key;
    }
    return snap;
  } finally {
    if (inflight === p) inflight = null;
  }
}
