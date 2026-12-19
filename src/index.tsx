import React from 'react';
import type {
  PluginComponentProps,
  StateProviderProps,
  SearchStateKeys,
  StateKeyDescriptor,
} from './hs-plugin';
import { hostFrameStyle } from './host-style';
import { tr, formatDay, formatShortDate, formatClock, type StringKey } from './i18n';
import {
  PLUGIN_ID,
  FetchError,
  LIST_KINDS,
  STATIC_STATE_KEYS,
  type GroupBy,
  type ListKind,
  type ListItem,
  type Project,
  type Label,
  type Snapshot,
  computeState,
  displayTitle,
  findView,
  getSettings,
  getSnapshot,
  groupItems,
  hostTimeZone,
  isCiphertext,
  lastSnapshot,
  parseNameList,
  projectStateKey,
  readSettings,
  registerView,
  selectTasks,
  todayIn,
} from './opentodo';

// ─── Colors ──────────────────────────────────────────────────────────────────

const COLOR = {
  overdue: '#ef4444',
  warn: '#f59e0b',
  ok: '#22c55e',
  muted: '#9ca3af',
};

/** Priority 1 red, 2 orange, 3 blue, 4 (default) none. */
const PRIORITY_COLOR: Record<number, string | undefined> = { 1: '#ef4444', 2: '#f59e0b', 3: '#3b82f6' };

// ─── Polling hook ────────────────────────────────────────────────────────────

interface LiveData {
  snap: Snapshot | null;
  error: FetchError | null;
  now: number;
}

function useLiveTasks(viewRef: string | null): LiveData {
  const { serverUrl, pollSeconds } = getSettings();
  const [state, setState] = React.useState<Pick<LiveData, 'snap' | 'error'>>({ snap: lastSnapshot(), error: null });
  const [now, setNow] = React.useState(Date.now());

  React.useEffect(() => {
    const unregister = viewRef ? registerView(viewRef) : () => {};
    let cancelled = false;
    const s = { serverUrl, pollSeconds };
    async function poll() {
      try {
        const snap = await getSnapshot(s, pollSeconds * 1000 - 250);
        if (!cancelled) setState({ snap, error: null });
      } catch (e) {
        if (cancelled) return;
        const err = e instanceof FetchError ? e : new FetchError(String(e), 'network');
        setState((prev) => ({ ...prev, error: err }));
      }
      if (!cancelled) setNow(Date.now());
    }
    poll();
    const id = setInterval(poll, pollSeconds * 1000);
    return () => {
      cancelled = true;
      clearInterval(id);
      unregister();
    };
  }, [serverUrl, pollSeconds, viewRef]);

  // Roll "today" over at midnight even if nothing else changes.
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);

  return { ...state, now };
}

export function errorText(err: FetchError): string {
  const m = err.message;
  const map: Record<string, StringKey> = {
    notConfigured: 'errNotConfigured',
    missing: 'errMissing',
    auth: 'errAuth',
    scope: 'errScope',
    restricted: 'errRestricted',
    encrypted: 'errEncrypted',
    notFound: 'errNotFound',
    rateLimit: 'errRateLimit',
    upstream: 'errUpstream',
    proxy: 'errProxy',
    proxyFailed: 'errProxyFailed',
    timeout: 'errTimeout',
    tooLarge: 'errTooLarge',
    format: 'errFormat',
  };
  return tr(map[err.kind] ?? 'errNetwork', { m });
}

// ─── Config helpers ──────────────────────────────────────────────────────────

const asBool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);
function asNum(v: unknown, d: number, min: number, max: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : d;
}
const asList = (v: unknown): ListKind => (LIST_KINDS.includes(v as ListKind) ? (v as ListKind) : 'today');
const asGroup = (v: unknown): GroupBy => (['auto', 'none', 'day', 'project'].includes(v as string) ? (v as GroupBy) : 'auto');

const TITLE_KEY: Record<ListKind, StringKey> = {
  today: 'titleToday',
  upcoming: 'titleUpcoming',
  inbox: 'titleInbox',
  all: 'titleAll',
  view: 'titleView',
};
const EMPTY_KEY: Record<ListKind, StringKey> = {
  today: 'emptyToday',
  upcoming: 'emptyUpcoming',
  inbox: 'emptyInbox',
  all: 'emptyAll',
  view: 'emptyView',
};

// ─── Display component ───────────────────────────────────────────────────────

export default function OpenTodoTasks({ config, style }: PluginComponentProps) {
  const list = asList(config.list);
  const viewRef = list === 'view' && typeof config.viewName === 'string' && config.viewName.trim() ? config.viewName.trim() : null;
  const live = useLiveTasks(viewRef);
  const tz = hostTimeZone();
  const today = todayIn(tz, live.now);

  const showTitle = asBool(config.showTitle, true);
  const showCount = asBool(config.showCount, true);
  const showProject = asBool(config.showProject, true);
  const showLabels = asBool(config.showLabels, false);
  const showUpdated = asBool(config.showUpdated, false);
  const compact = asBool(config.compact, false);
  const maxItems = asNum(config.maxItems, 12, 1, 100);
  const upcomingDays = asNum(config.upcomingDays, 7, 1, 60);
  const groupBy = asGroup(config.groupBy);

  const customTitle = typeof config.title === 'string' ? config.title.trim() : '';
  const view = viewRef && live.snap?.views ? findView(live.snap.views, viewRef) : null;
  const title = customTitle || (list === 'view' && view ? view.name : tr(TITLE_KEY[list]));

  const items = React.useMemo<ListItem[] | null>(() => {
    if (!live.snap) return null;
    return selectTasks(
      live.snap,
      {
        list,
        upcomingDays,
        projects: parseNameList(config.projects),
        includeSubprojects: asBool(config.includeSubprojects, true),
        labels: parseNameList(config.labels),
        hideSubtasks: asBool(config.hideSubtasks, false),
        hideNoDate: asBool(config.hideNoDate, false),
        viewTasks: viewRef ? live.snap.viewTasks?.[viewRef] ?? null : null,
      },
      tz,
      live.now,
    );
  }, [live.snap, live.now, list, upcomingDays, config.projects, config.includeSubprojects, config.labels, config.hideSubtasks, config.hideNoDate, viewRef, tz]);

  const projects = React.useMemo(() => new Map((live.snap?.projects ?? []).map((p) => [p.id, p])), [live.snap]);
  const labels = React.useMemo(() => new Map((live.snap?.labels ?? []).map((l) => [l.id, l])), [live.snap]);

  const shown = items ? items.slice(0, maxItems) : [];
  const hidden = items ? items.length - shown.length : 0;
  const groups = groupItems(shown, groupBy, list, live.snap?.projects ?? [], today);
  const overdueCount = items ? items.filter((i) => i.overdue).length : 0;
  const anyEncrypted = shown.some((i) => isCiphertext(i.task.title));

  let note: string | null = null;
  if (live.error) note = errorText(live.error);
  else if (list === 'view' && !viewRef) note = tr('viewMissing');
  else if (list === 'view' && live.snap?.views && !view) note = tr('viewNotFound', { v: viewRef ?? '' });
  else if (anyEncrypted) note = tr('encryptedHint');

  return (
    <div
      style={{
        ...hostFrameStyle(style),
        display: 'flex',
        flexDirection: 'column',
        gap: compact ? '0.3em' : '0.5em',
        width: '100%',
        height: '100%',
        boxSizing: 'border-box',
        overflow: 'hidden',
      }}
    >
      {(showTitle || showCount) && (
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.6em' }}>
          {showTitle && (
            <div style={{ flex: '1 1 auto', fontSize: compact ? '1.05em' : '1.3em', fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {title}
            </div>
          )}
          {showCount && items && (
            <div style={{ fontSize: '0.8em', whiteSpace: 'nowrap', marginLeft: 'auto' }}>
              {overdueCount > 0 && <span style={{ color: COLOR.overdue, fontWeight: 600, marginRight: '0.6em' }}>{tr('countOverdue', { n: overdueCount })}</span>}
              <span style={{ opacity: 0.6 }}>{tr('countOpen', { n: items.length })}</span>
            </div>
          )}
        </div>
      )}

      {note && <div style={{ fontSize: '0.75em', color: COLOR.warn, lineHeight: 1.3 }}>{note}</div>}

      {!items && !live.error && <div style={{ opacity: 0.6 }}>{tr('loading')}</div>}

      {items && items.length === 0 && !note && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5em', opacity: 0.75, padding: '0.4em 0' }}>
          <CheckIcon color={COLOR.ok} />
          <span>{tr(EMPTY_KEY[list])}</span>
        </div>
      )}

      {groups.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? '0.25em' : '0.55em', overflow: 'hidden', opacity: live.error ? 0.55 : 1 }}>
          {groups.map((g) => (
            <div key={g.key} style={{ display: 'flex', flexDirection: 'column', gap: compact ? '0.05em' : '0.2em' }}>
              {g.kind !== 'all' && (
                <div
                  style={{
                    fontSize: '0.72em',
                    fontWeight: 650,
                    letterSpacing: '0.04em',
                    textTransform: 'uppercase',
                    color: g.kind === 'overdue' ? COLOR.overdue : undefined,
                    opacity: g.kind === 'overdue' ? 1 : 0.6,
                  }}
                >
                  {groupLabel(g, projects, today)}
                </div>
              )}
              {g.items.map((it) => (
                <TaskRow
                  key={it.task.id}
                  it={it}
                  today={today}
                  project={showProject && g.kind !== 'project' ? projectName(it.task.project_id, projects) : null}
                  labels={showLabels ? it.task.labels.map((id) => labels.get(id)).filter((l): l is Label => !!l && !l.deleted_at) : []}
                  showDate={g.kind !== 'day'}
                  compact={compact}
                />
              ))}
            </div>
          ))}
        </div>
      )}

      {(hidden > 0 || (showUpdated && live.snap)) && (
        <div style={{ display: 'flex', fontSize: '0.72em', opacity: 0.55, marginTop: 'auto' }}>
          {hidden > 0 && <span>{tr('more', { n: hidden })}</span>}
          {showUpdated && live.snap && <span style={{ marginLeft: 'auto' }}>{tr('updated', { t: formatClock(live.snap.at) })}</span>}
        </div>
      )}
    </div>
  );
}

function projectName(id: string | null, projects: Map<string, Project>): string | null {
  if (!id) return null;
  const p = projects.get(id);
  return p ? displayTitle(p.name) : null;
}

function groupLabel(g: ReturnType<typeof groupItems>[number], projects: Map<string, Project>, today: string): string {
  switch (g.kind) {
    case 'overdue':
      return tr('overdue');
    case 'day':
      return formatDay(g.date!, today);
    case 'nodate':
      return tr('noDate');
    case 'project':
      return projectName(g.projectId ?? null, projects) ?? tr('inbox');
    default:
      return '';
  }
}

function CheckIcon({ color }: { color: string }) {
  return (
    <svg width="1.1em" height="1.1em" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12.5l2.7 2.7L16 10" />
    </svg>
  );
}

function TaskRow({
  it,
  today,
  project,
  labels,
  showDate,
  compact,
}: {
  it: ListItem;
  today: string;
  project: string | null;
  labels: Label[];
  showDate: boolean;
  compact: boolean;
}) {
  const t = it.task;
  const ring = PRIORITY_COLOR[t.priority] ?? 'currentColor';
  const encrypted = isCiphertext(t.title);

  const meta: React.ReactNode[] = [];
  if (showDate && it.date && it.date !== today) meta.push(<span key="date">{formatShortDate(it.date)}</span>);
  if (it.time) meta.push(<span key="time">{it.time}</span>);
  if (t.deadline && t.deadline !== it.date) meta.push(<span key="dl">{tr('deadline', { d: formatShortDate(t.deadline) })}</span>);
  if (t.evening && !it.time) meta.push(<span key="ev">{tr('evening')}</span>);
  if (t.recurrence) meta.push(<span key="rep" title={t.recurrence}>↻</span>);

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.55em', padding: compact ? '0.05em 0' : '0.2em 0', minWidth: 0 }}>
      <span
        style={{
          width: '0.95em',
          height: '0.95em',
          borderRadius: '50%',
          border: `0.13em solid ${ring}`,
          opacity: PRIORITY_COLOR[t.priority] ? 1 : 0.45,
          flex: '0 0 auto',
          boxSizing: 'border-box',
        }}
      />
      <span
        style={{
          flex: '1 1 auto',
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          fontStyle: encrypted ? 'italic' : undefined,
          opacity: encrypted ? 0.6 : 1,
          paddingLeft: t.parent_id ? '0.8em' : 0,
        }}
      >
        {encrypted ? tr('encrypted') : t.title}
      </span>
      {labels.map((l) => (
        <span
          key={l.id}
          style={{
            fontSize: '0.68em',
            whiteSpace: 'nowrap',
            border: `1px solid ${l.color || 'rgba(255,255,255,0.35)'}`,
            color: l.color || undefined,
            borderRadius: '1em',
            padding: '0 0.5em',
          }}
        >
          {displayTitle(l.name)}
        </span>
      ))}
      {project && <span style={{ fontSize: '0.72em', opacity: 0.55, whiteSpace: 'nowrap', maxWidth: '35%', overflow: 'hidden', textOverflow: 'ellipsis' }}>{project}</span>}
      {meta.length > 0 && (
        <span style={{ display: 'flex', gap: '0.5em', fontSize: '0.75em', whiteSpace: 'nowrap', color: it.overdue ? COLOR.overdue : undefined, opacity: it.overdue ? 1 : 0.7 }}>
          {meta}
        </span>
      )}
    </div>
  );
}

// ─── Shared-state provider ───────────────────────────────────────────────────
//
// Publishes plugin:opentodo-tasks:<key> so any module can be shown or hidden
// on it (Conditions), e.g. a red banner while something is overdue. Idle while
// nothing references a key.

export function StateProvider({ demandedKeys, settings }: StateProviderProps) {
  const prevKeys = React.useRef<string[]>([]);
  const outageSince = React.useRef<number | null>(null);
  const { serverUrl, pollSeconds } = readSettings(settings);

  React.useEffect(() => {
    if (demandedKeys.length === 0) return;
    let cancelled = false;
    const sdk = () => window.__HS_SDK__;

    async function poll() {
      try {
        const snap = await getSnapshot({ serverUrl, pollSeconds }, pollSeconds * 1000 - 250);
        if (cancelled) return;
        const values = computeState(snap, hostTimeZone(), Date.now());
        for (const key of demandedKeys) {
          const v = values[key];
          if (v !== undefined) sdk()?.publishState?.(PLUGIN_ID, key, v);
          else if (key.startsWith('project.')) sdk()?.publishState?.(PLUGIN_ID, key, '0');
        }
        if (outageSince.current != null) {
          outageSince.current = null;
          sdk()?.reportProviderHealth?.(PLUGIN_ID, { ok: true });
        }
      } catch (e) {
        if (cancelled) return;
        if (outageSince.current == null) outageSince.current = Date.now();
        const msg = e instanceof FetchError ? errorText(e) : String(e);
        sdk()?.reportProviderHealth?.(PLUGIN_ID, { ok: false, message: msg, since: outageSince.current });
        for (const key of demandedKeys) {
          if (key === 'status') sdk()?.publishState?.(PLUGIN_ID, key, 'problem');
          else sdk()?.clearState?.(PLUGIN_ID, key);
        }
      }
    }

    poll();
    const id = setInterval(poll, pollSeconds * 1000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [demandedKeys, serverUrl, pollSeconds]);

  React.useEffect(() => {
    const removed = prevKeys.current.filter((k) => !demandedKeys.includes(k));
    removed.forEach((k) => window.__HS_SDK__?.clearState?.(PLUGIN_ID, k));
    prevKeys.current = demandedKeys;
  }, [demandedKeys]);

  return null;
}

// ─── Condition search (editor only) ──────────────────────────────────────────

const PREFIX = `plugin:${PLUGIN_ID}:`;

function staticDescriptors(): StateKeyDescriptor[] {
  const boolOpts = [
    { value: 'true', label: tr('yes') },
    { value: 'false', label: tr('no') },
  ];
  const g = tr('groupSummary');
  const map: Record<(typeof STATIC_STATE_KEYS)[number], StateKeyDescriptor> = {
    today_count: { key: PREFIX + 'today_count', label: tr('keyTodayCount'), group: g, valueType: 'numeric' },
    overdue_count: { key: PREFIX + 'overdue_count', label: tr('keyOverdueCount'), group: g, valueType: 'numeric' },
    any_overdue: { key: PREFIX + 'any_overdue', label: tr('keyAnyOverdue'), group: g, valueType: 'enum', valueOptions: boolOpts },
    inbox_count: { key: PREFIX + 'inbox_count', label: tr('keyInboxCount'), group: g, valueType: 'numeric' },
    next_title: { key: PREFIX + 'next_title', label: tr('keyNextTitle'), group: g, valueType: 'string' },
    next_due: { key: PREFIX + 'next_due', label: tr('keyNextDue'), group: g, valueType: 'string' },
    status: {
      key: PREFIX + 'status',
      label: tr('keyStatus'),
      group: g,
      valueType: 'enum',
      valueOptions: [
        { value: 'ok', label: 'ok' },
        { value: 'problem', label: 'problem' },
      ],
    },
  };
  return STATIC_STATE_KEYS.map((k) => map[k]);
}

export const searchStateKeys: SearchStateKeys = async (query, { limit, settings }) => {
  const q = (query ?? '').trim().toLowerCase();
  let results = staticDescriptors();

  try {
    const s = readSettings(settings);
    const snap = await getSnapshot(s, 30000);
    const values = computeState(snap, hostTimeZone());
    for (const k of results) {
      const short = k.key.slice(PREFIX.length);
      if (values[short] !== undefined) k.currentValue = values[short];
    }
    const group = tr('groupProjects');
    for (const p of snap.projects) {
      if (p.archived || p.deleted_at) continue;
      const key = projectStateKey(p.id);
      results.push({ key: PREFIX + key, label: displayTitle(p.name), group, valueType: 'numeric', currentValue: values[key] });
    }
  } catch {
    // Server unavailable: the summary keys still work.
  }

  if (q) {
    results = results.filter((d) => d.key.toLowerCase().includes(q) || d.label.toLowerCase().includes(q));
  }
  return results.slice(0, Math.max(1, limit));
};
