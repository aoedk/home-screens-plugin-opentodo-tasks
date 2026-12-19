// Translation helper over the host SDK's translate().
//
// The host registers one dictionary per session under the namespace
// `plugin:opentodo-tasks` (from manifest `translations`) and returns the RAW
// KEY on any miss. The English strings below are both the source of truth for
// translations/en-US.json and the fallback for hosts without plugin i18n,
// tests, and keys missing from a partial dictionary.

export const NAMESPACE = 'plugin:opentodo-tasks';

export const EN = {
  titleToday: 'Today',
  titleUpcoming: 'Upcoming',
  titleInbox: 'Inbox',
  titleAll: 'Tasks',
  titleView: 'Tasks',
  loading: 'Loading tasks…',
  emptyToday: 'Nothing left for today',
  emptyUpcoming: 'Nothing planned',
  emptyInbox: 'The Inbox is empty',
  emptyAll: 'No open tasks',
  emptyView: 'No tasks in this view',
  more: '+{n} more',
  overdue: 'Overdue',
  today: 'Today',
  tomorrow: 'Tomorrow',
  noDate: 'No date',
  inbox: 'Inbox',
  countOpen: '{n} open',
  countOverdue: '{n} overdue',
  evening: 'Evening',
  deadline: 'Deadline {d}',
  repeats: 'Repeats',
  encrypted: 'Encrypted task',
  encryptedHint: 'This account uses end-to-end encryption, so the server cannot send readable titles.',
  viewNotFound: 'No saved list view named "{v}" was found in OpenTodo.',
  viewMissing: 'Choose a saved view: write its name in the module settings.',
  errNotConfigured: 'Set the OpenTodo server address under Plugins → Installed → OpenTodo Tasks → Settings.',
  errMissing: 'The API token is missing. Add it in the plugin secrets.',
  errAuth: 'OpenTodo rejected the API token. Create a new one under Settings → Integrations → API tokens.',
  errScope: 'The API token is not allowed to read this: {m}',
  errRestricted: 'The token is limited to some workspaces, which cannot read saved views. Use a token for all workspaces.',
  errEncrypted: 'This OpenTodo account is end-to-end encrypted, so the server cannot evaluate saved views.',
  errNotFound: 'OpenTodo answered "not found": {m}. Is the address right?',
  errRateLimit: 'Too many requests. Raise the refresh interval.',
  errUpstream: 'OpenTodo answered with an error: {m}',
  errProxy: 'Home Screens refused the request: {m}',
  errProxyFailed: 'The hub cannot reach OpenTodo ({m}). Check the server address and that OpenTodo is running.',
  errTimeout: 'OpenTodo answered too slowly (Home Screens waits 15 s). Is the server busy? Retrying.',
  errTooLarge: 'The task list is larger than Home Screens allows (5 MB). Empty the Trash or archive old tasks.',
  errNetwork: 'Network error: {m}',
  errFormat: 'Unexpected answer from OpenTodo: {m}',
  updated: 'Updated {t}',
  yes: 'Yes',
  no: 'No',
  keyTodayCount: 'Tasks in Today',
  keyOverdueCount: 'Overdue tasks',
  keyAnyOverdue: 'Something is overdue',
  keyInboxCount: 'Tasks in the Inbox',
  keyNextTitle: 'Next task (title)',
  keyNextDue: 'Next task (due, ISO)',
  keyStatus: 'Connection (ok/problem)',
  groupSummary: 'Summary',
  groupProjects: 'Open tasks per project',
};

export type StringKey = keyof typeof EN;

function interpolate(text: string, vars?: Record<string, string | number>): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
}

export function tr(key: StringKey, vars?: Record<string, string | number>): string {
  const full = `${NAMESPACE}.${key}`;
  let translate: ((k: string, v?: Record<string, string | number>) => string) | undefined;
  try {
    translate = typeof window !== 'undefined' ? window.__HS_SDK__?.translate : undefined;
  } catch {
    translate = undefined;
  }
  if (translate) {
    const out = translate(full, vars);
    if (out && out !== full) return out;
  }
  return interpolate(EN[key] ?? key, vars);
}

export function activeLocale(): string | undefined {
  try {
    return window.__HS_SDK__?.locale;
  } catch {
    return undefined;
  }
}

/** "Today", "Tomorrow", "Fri 19.12." (per the active locale). */
export function formatDay(day: string, today: string): string {
  if (day === today) return tr('today');
  const d = new Date(`${day}T12:00:00Z`);
  const t = new Date(`${today}T12:00:00Z`);
  const diff = Math.round((d.getTime() - t.getTime()) / 86400000);
  if (diff === 1) return tr('tomorrow');
  const opts: Intl.DateTimeFormatOptions =
    diff > 1 && diff < 7
      ? { weekday: 'long', timeZone: 'UTC' }
      : { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC' };
  try {
    const s = new Intl.DateTimeFormat(activeLocale(), opts).format(d);
    return s.charAt(0).toUpperCase() + s.slice(1);
  } catch {
    return day;
  }
}

/** A short date for a row: "19.12." / "12/19". */
export function formatShortDate(day: string): string {
  try {
    return new Intl.DateTimeFormat(activeLocale(), { day: 'numeric', month: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
  } catch {
    return day;
  }
}

export function formatClock(epochMs: number): string {
  try {
    return new Intl.DateTimeFormat(activeLocale(), { hour: '2-digit', minute: '2-digit' }).format(new Date(epochMs));
  } catch {
    const d = new Date(epochMs);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}
