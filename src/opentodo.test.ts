import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  _resetCache,
  addDays,
  computeState,
  findView,
  getSnapshot,
  groupItems,
  inToday,
  isInbox,
  isOverdue,
  localDue,
  normalizeServerUrl,
  normalizeTasks,
  normalizeProjects,
  normalizeLabels,
  readSettings,
  registerView,
  selectTasks,
  todayIn,
  type ListOptions,
  type Snapshot,
  type Task,
} from './opentodo';

const TZ = 'Europe/Copenhagen';
// 17.12.2026 21:00 in Copenhagen (20:00 UTC).
const NOW = Date.parse('2026-12-17T20:00:00Z');
const TODAY = '2026-12-17';

function task(over: Partial<Task> & { id: string }): Task {
  return {
    title: over.id,
    project_id: null,
    parent_id: null,
    priority: 4,
    due: null,
    deadline: null,
    start: null,
    labels: [],
    evening: false,
    position: 0,
    completed_at: null,
    deleted_at: null,
    recurrence: null,
    assignee_id: null,
    blocked_by: [],
    ...over,
  };
}

const opts = (over: Partial<ListOptions> = {}): ListOptions => ({
  list: 'today',
  upcomingDays: 7,
  projects: [],
  includeSubprojects: true,
  labels: [],
  hideSubtasks: false,
  hideNoDate: false,
  ...over,
});

const snap = (tasks: Task[], extra: Partial<Snapshot> = {}): Snapshot => ({
  at: NOW,
  tasks,
  projects: [
    { id: 'home', name: 'Hjem', color: '', parent_id: null, archived: false, deleted_at: null },
    { id: 'garden', name: 'Have', color: '', parent_id: 'home', archived: false, deleted_at: null },
    { id: 'old', name: 'Gammelt', color: '', parent_id: null, archived: true, deleted_at: null },
  ],
  labels: [{ id: 'l1', name: 'Indkøb', color: '#f00', deleted_at: null }],
  ...extra,
});

describe('settings', () => {
  it('normalizes the server address', () => {
    expect(normalizeServerUrl('192.168.1.20:8080')).toBe('http://192.168.1.20:8080');
    expect(normalizeServerUrl(' https://todo.example.com/api/v1/ ')).toBe('https://todo.example.com');
    expect(normalizeServerUrl('http://nas:8080/')).toBe('http://nas:8080');
    expect(normalizeServerUrl('ftp://x')).toBe('');
    expect(normalizeServerUrl('')).toBe('');
    expect(normalizeServerUrl(undefined)).toBe('');
  });

  it('clamps the poll interval', () => {
    expect(readSettings({ pollSeconds: 5 }).pollSeconds).toBe(30);
    expect(readSettings({}).pollSeconds).toBe(120);
    expect(readSettings({ serverUrl: 'nas:8080' }).serverUrl).toBe('http://nas:8080');
  });
});

describe('dates', () => {
  it('knows today in the hub time zone', () => {
    expect(todayIn(TZ, NOW)).toBe(TODAY);
    expect(todayIn(TZ, Date.parse('2026-12-17T23:30:00Z'))).toBe('2026-12-18');
  });

  it('converts a zoned due time and leaves a floating one', () => {
    expect(localDue({ date: '2026-12-17', time: '09:00' }, TZ)).toEqual({ date: '2026-12-17', time: '09:00' });
    expect(localDue({ date: '2026-12-17', time: '23:30', tz: 'UTC' }, TZ)).toEqual({ date: '2026-12-18', time: '00:30' });
    expect(localDue({ date: '2026-07-01', time: '12:00', tz: 'America/New_York' }, TZ)).toEqual({ date: '2026-07-01', time: '18:00' });
  });

  it('adds days across months', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  });
});

describe('membership', () => {
  it('Today has due-today, overdue, reached deadlines and started tasks', () => {
    expect(inToday(task({ id: 'a', due: { date: TODAY } }), TODAY, TZ)).toBe(true);
    expect(inToday(task({ id: 'b', due: { date: '2026-12-10' } }), TODAY, TZ)).toBe(true);
    expect(inToday(task({ id: 'c', deadline: TODAY }), TODAY, TZ)).toBe(true);
    expect(inToday(task({ id: 'd', start: '2026-12-01' }), TODAY, TZ)).toBe(true);
    expect(inToday(task({ id: 'e', due: { date: '2026-12-18' } }), TODAY, TZ)).toBe(false);
    expect(inToday(task({ id: 'f', start: 'someday' }), TODAY, TZ)).toBe(false);
    expect(inToday(task({ id: 'g', due: { date: TODAY }, completed_at: 1 }), TODAY, TZ)).toBe(false);
  });

  it('overdue does not count a passed deadline planned for today', () => {
    expect(isOverdue(task({ id: 'a', due: { date: '2026-12-16' } }), TODAY, TZ)).toBe(true);
    expect(isOverdue(task({ id: 'b', deadline: '2026-12-16', due: { date: TODAY } }), TODAY, TZ)).toBe(false);
    expect(isOverdue(task({ id: 'c', deadline: '2026-12-16' }), TODAY, TZ)).toBe(true);
  });

  it('Inbox: no project, no schedule, no placed parent', () => {
    const parent = task({ id: 'p', project_id: 'home' });
    const child = task({ id: 'c', parent_id: 'p' });
    const loose = task({ id: 'l' });
    const byId = new Map([parent, child, loose].map((t) => [t.id, t]));
    expect(isInbox(loose, byId)).toBe(true);
    expect(isInbox(child, byId)).toBe(false);
    expect(isInbox(parent, byId)).toBe(false);
  });
});

describe('selectTasks', () => {
  const tasks = [
    task({ id: 'late', due: { date: '2026-12-15' }, project_id: 'home' }),
    task({ id: 'nine', due: { date: TODAY, time: '09:00' }, priority: 2 }),
    task({ id: 'untimed-p1', due: { date: TODAY }, priority: 1 }),
    task({ id: 'untimed-p4', due: { date: TODAY }, priority: 4 }),
    task({ id: 'tomorrow', due: { date: '2026-12-18' }, project_id: 'garden', labels: ['l1'] }),
    task({ id: 'far', due: { date: '2027-01-30' } }),
    task({ id: 'archived', due: { date: TODAY }, project_id: 'old' }),
    task({ id: 'inbox' }),
    task({ id: 'done', due: { date: TODAY }, completed_at: 5 }),
    task({ id: 'someday', start: 'someday' }),
    task({ id: 'sub', parent_id: 'late', project_id: 'home', due: { date: TODAY } }),
  ];

  it('Today: overdue first, timed before untimed, then priority; archived left out', () => {
    const ids = selectTasks(snap(tasks), opts(), TZ, NOW).map((i) => i.task.id);
    expect(ids).toEqual(['late', 'nine', 'untimed-p1', 'sub', 'untimed-p4']);
  });

  it('Upcoming covers N days counting today', () => {
    const ids = selectTasks(snap(tasks), opts({ list: 'upcoming', upcomingDays: 2 }), TZ, NOW).map((i) => i.task.id);
    expect(ids).toContain('tomorrow');
    expect(ids).toContain('late');
    expect(ids).not.toContain('far');
  });

  it('Inbox and All', () => {
    expect(selectTasks(snap(tasks), opts({ list: 'inbox' }), TZ, NOW).map((i) => i.task.id)).toEqual(['inbox']);
    const all = selectTasks(snap(tasks), opts({ list: 'all' }), TZ, NOW).map((i) => i.task.id);
    expect(all).toContain('far');
    expect(all).toContain('inbox');
    expect(all).not.toContain('someday');
    expect(all).not.toContain('done');
    expect(all).not.toContain('archived');
  });

  it('filters by project (with sub-projects), label and subtasks', () => {
    const p = selectTasks(snap(tasks), opts({ list: 'all', projects: ['hjem'] }), TZ, NOW).map((i) => i.task.id);
    expect(p.sort()).toEqual(['late', 'sub', 'tomorrow']);
    const noChildren = selectTasks(snap(tasks), opts({ list: 'all', projects: ['hjem'], includeSubprojects: false }), TZ, NOW).map((i) => i.task.id);
    expect(noChildren.sort()).toEqual(['late', 'sub']);
    const l = selectTasks(snap(tasks), opts({ list: 'all', labels: ['indkøb'] }), TZ, NOW).map((i) => i.task.id);
    expect(l).toEqual(['tomorrow']);
    const noSub = selectTasks(snap(tasks), opts({ hideSubtasks: true }), TZ, NOW).map((i) => i.task.id);
    expect(noSub).not.toContain('sub');
  });

  it('a saved view keeps the server order and drops completed tasks', () => {
    const viewTasks = [task({ id: 'v2' }), task({ id: 'v1' }), task({ id: 'v0', completed_at: 1 })];
    const ids = selectTasks(snap(tasks), opts({ list: 'view', viewTasks }), TZ, NOW).map((i) => i.task.id);
    expect(ids).toEqual(['v2', 'v1']);
  });

  it('groups by day with overdue first', () => {
    const items = selectTasks(snap(tasks), opts({ list: 'upcoming', upcomingDays: 3 }), TZ, NOW);
    const groups = groupItems(items, 'auto', 'upcoming', snap(tasks).projects, TODAY);
    expect(groups.map((g) => g.key)).toEqual(['overdue', `d:${TODAY}`, 'd:2026-12-18']);
  });

  it('groups by project with the Inbox first', () => {
    const items = selectTasks(snap(tasks), opts({ list: 'all' }), TZ, NOW);
    const groups = groupItems(items, 'project', 'all', snap(tasks).projects, TODAY);
    expect(groups[0].projectId).toBe(null);
    expect(groups.map((g) => g.projectId)).toEqual([null, 'home', 'garden']);
  });
});

describe('computeState', () => {
  it('publishes counts, next task and per-project counts', () => {
    const s = computeState(
      snap([
        task({ id: 'late', title: 'Betal regning', due: { date: '2026-12-15' }, project_id: 'home' }),
        task({ id: 't', due: { date: TODAY, time: '08:00' } }),
        task({ id: 'i' }),
        task({ id: 'enc', title: 'enc:v1:abc', due: { date: '2026-12-20' }, project_id: 'garden' }),
      ]),
      TZ,
      NOW,
    );
    expect(s.today_count).toBe('2');
    expect(s.overdue_count).toBe('1');
    expect(s.any_overdue).toBe('true');
    expect(s.inbox_count).toBe('1');
    expect(s.next_title).toBe('Betal regning');
    expect(s.next_due).toBe('2026-12-15');
    expect(s['project.home']).toBe('1');
    expect(s['project.garden']).toBe('1');
    expect(s['project.old']).toBeUndefined();
  });
});

describe('normalizing', () => {
  it('reads API shapes defensively', () => {
    const t = normalizeTasks({
      tasks: [
        { id: 'a', title: 'A', priority: 9, due: { date: '2026-12-17', time: '09:30:00', tz: 'Europe/Copenhagen' }, labels: ['x', 3], completed_at: null },
        { title: 'no id' },
        null,
      ],
    });
    expect(t).toHaveLength(1);
    expect(t[0].priority).toBe(4);
    expect(t[0].due).toEqual({ date: '2026-12-17', time: '09:30', tz: 'Europe/Copenhagen' });
    expect(t[0].labels).toEqual(['x']);
    expect(() => normalizeTasks({})).toThrow();
    expect(normalizeProjects({ projects: [{ id: 'p', name: 'P', archived: true }] })[0].archived).toBe(true);
    expect(normalizeLabels({ labels: [{ id: 'l', name: 'L' }] })[0].name).toBe('L');
  });

  it('finds a view by name or id', () => {
    const views = [
      { id: 'v1', name: 'Indkøb', kind: 'list', deleted_at: null },
      { id: 'v2', name: 'Gammel', kind: 'list', deleted_at: 5 },
    ];
    expect(findView(views, 'indkøb')?.id).toBe('v1');
    expect(findView(views, 'V1')?.id).toBe('v1');
    expect(findView(views, 'gammel')).toBe(null);
  });
});

// ─── Fetching through a fake Home Screens proxy ──────────────────────────────

type Call = { url: string; headers?: Record<string, string>; secretInjections?: unknown };

function fakeSdk(routes: Record<string, () => Response>, calls: Call[]) {
  (globalThis as any).window = {
    __HS_SDK__: {
      pluginFetch: async (_id: string, o: Call) => {
        calls.push(o);
        const path = new URL(o.url).pathname;
        const r = routes[path];
        return r ? r() : new Response(JSON.stringify({ error: { code: 'not_found', message: 'unknown API route' } }), { status: 404 });
      },
    },
  };
}

const json = (body: unknown, status = 200) => () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('getSnapshot', () => {
  const settings = { serverUrl: 'http://192.168.1.20:8080', pollSeconds: 60 };
  const base = {
    '/api/v1/tasks': json({ tasks: [{ id: 't', title: 'T' }] }),
    '/api/v1/projects': json({ projects: [] }),
    '/api/v1/labels': json({ labels: [] }),
  };

  beforeEach(() => _resetCache());
  afterEach(() => delete (globalThis as any).window);

  it('sends the token as a Bearer placeholder to the configured host', async () => {
    const calls: Call[] = [];
    fakeSdk(base, calls);
    const s = await getSnapshot(settings, 1000);
    expect(s.tasks[0].title).toBe('T');
    expect(calls.map((c) => c.url).sort()).toEqual([
      'http://192.168.1.20:8080/api/v1/labels',
      'http://192.168.1.20:8080/api/v1/projects',
      'http://192.168.1.20:8080/api/v1/tasks',
    ]);
    expect(calls[0].secretInjections).toEqual({ header: { Authorization: 'Bearer {{api_token}}' } });
    // A second call within maxAge is served from memory.
    await getSnapshot(settings, 60000);
    expect(calls).toHaveLength(3);
  });

  it('fetches a saved view when a module asks for one', async () => {
    const calls: Call[] = [];
    fakeSdk(
      {
        ...base,
        '/api/v1/views': json({ views: [{ id: 'v9', name: 'Indkøb', kind: 'list' }] }),
        '/api/v1/views/v9/tasks': json({ tasks: [{ id: 'm', title: 'Mælk' }], warnings: [] }),
      },
      calls,
    );
    const off = registerView('Indkøb');
    const s = await getSnapshot(settings, 1000);
    expect(s.viewTasks?.['Indkøb']?.[0].title).toBe('Mælk');
    off();
  });

  it('maps errors from OpenTodo and from the proxy', async () => {
    fakeSdk({ ...base, '/api/v1/tasks': json({ error: { code: 'unauthorized', message: 'bad token' } }, 401) }, []);
    await expect(getSnapshot(settings, 1000)).rejects.toMatchObject({ kind: 'auth' });

    _resetCache();
    fakeSdk({ ...base, '/api/v1/tasks': json({ error: 'secret_missing', key: 'api_token', message: 'add it' }, 409) }, []);
    await expect(getSnapshot(settings, 1000)).rejects.toMatchObject({ kind: 'missing' });

    _resetCache();
    fakeSdk({ ...base, '/api/v1/tasks': json({ error: 'Plugin proxy request failed' }, 500) }, []);
    await expect(getSnapshot(settings, 1000)).rejects.toMatchObject({ kind: 'proxyFailed' });

    _resetCache();
    await expect(getSnapshot({ serverUrl: '', pollSeconds: 60 }, 1000)).rejects.toMatchObject({ kind: 'notConfigured' });
  });
});

describe('hub-side failures', () => {
  const settings = { serverUrl: 'http://192.168.4.6:3457', pollSeconds: 60 };
  beforeEach(() => _resetCache());
  afterEach(() => delete (globalThis as any).window);

  it('passes on why the hub could not reach the server, and spots a timeout', async () => {
    fakeSdk({ '/api/v1/tasks': json({ error: 'Plugin proxy request failed', detail: 'connect ECONNREFUSED 192.168.4.6:3457' }, 500) }, []);
    await expect(getSnapshot(settings, 1000)).rejects.toMatchObject({ kind: 'proxyFailed', message: 'connect ECONNREFUSED 192.168.4.6:3457' });
    _resetCache();
    fakeSdk({ '/api/v1/tasks': json({ error: 'Plugin proxy request failed', detail: 'The operation was aborted due to timeout' }, 500) }, []);
    await expect(getSnapshot(settings, 1000)).rejects.toMatchObject({ kind: 'timeout' });
  });
});
