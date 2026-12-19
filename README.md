# OpenTodo Tasks – a Home Screens plugin

Shows the tasks from your own self-hosted [OpenTodo](https://github.com/OpenTodoApp/OpenTodo) server on a [Home Screens](https://github.com/home-screens/home-screens) display: **Today** with overdue tasks first, **Upcoming**, the **Inbox**, **all open tasks**, or one of your **saved list views**. You can filter by project or label, group by day or project, and see priorities, times, deadlines, labels and repeating tasks at a glance.

The plugin also publishes shared states, so any module can be shown or hidden on them. For example, a red banner that only appears while something is overdue.

![Three OpenTodo Tasks modules: Today, Upcoming and all tasks grouped by project](docs/preview.png)

Translations: English and Danish (dansk).

> This is a community plugin. It is not made by or affiliated with the OpenTodo project.

## How it works

```
Display ─▶ Home Screens proxy (hub) ─▶ your OpenTodo server
                                       GET /api/v1/tasks, /projects, /labels, /views
```

No relay or extra service is needed. OpenTodo accepts a plain bearer token, so the Home Screens proxy adds `Authorization: Bearer <token>` on the hub. The token never reaches the display.

What counts as Today, overdue and Inbox follows OpenTodo's own app, so the numbers on the wall match the numbers in the app.

The server address is a plugin setting, not built into the code. The plugin therefore keeps working if the hub moves, for example from a Raspberry Pi to Docker on a NAS. The manifest uses `allowedDomains: ["*"]` together with the `localNetwork` permission, which is how Home Screens lets a plugin reach a host that the user chooses.

## 1. Create a read-only API token in OpenTodo

In OpenTodo, open **Settings → Integrations → API tokens → New token**. Give it a name, for example `home-screens`, and choose the access **Read**. Copy the token. It starts with `ot_`.

A token that is limited to some workspaces works for every list except **Saved view**.

## 2. Install the plugin

Install **OpenTodo Tasks** from **Plugins → Browse** in the Home Screens editor. You can also download `plugin.tar.gz` from the [latest release](../../releases/latest) and use **Plugins → Browse → Install from file…**.

1. **Settings:** under **Plugins → Installed → OpenTodo Tasks**, set **OpenTodo server address** to the address you open OpenTodo at, as seen from the hub. For example `http://192.168.1.20:8080` or `https://todo.example.com`. If the hub runs in Docker, use an IP address, because `.local` names often don't resolve inside a container.
2. **Secrets:** paste the API token.
3. Drag the **OpenTodo Tasks** module onto a screen and choose a list in the module's settings.

By default the plugin refreshes every 2 minutes. All modules on a screen and the state provider share one set of requests.

### Module options

| Option | What it does |
|---|---|
| List | Today, Upcoming, Inbox, All open tasks or Saved view |
| Saved view | For "Saved view": the view's name exactly as in OpenTodo, or its id |
| Upcoming: days ahead | How many days Upcoming covers, today included (1–60) |
| Title, Show title | Custom title. Empty means the list's name |
| Show number of open and overdue tasks | The counter in the top right corner |
| Only these projects | Project names, one per line or comma-separated. Sub-projects are included unless you turn that off |
| Only tasks with these labels | Label names. A task with any of them is shown |
| Hide subtasks, Hide tasks without a date | Extra filters |
| Group by | Automatic (by day for Today and Upcoming), none, day or project |
| Show at most | Maximum number of rows. The rest is shown as "+N more" |
| Show project name, labels, time of last update | Extra details on each row |
| Compact layout | Tighter rows for small modules |

Priority is shown as the colour of the circle: red for priority 1, orange for 2, blue for 3 and grey for none. A ↻ marks a repeating task.

## 3. Conditions

The plugin publishes these keys as `plugin:opentodo-tasks:<key>`:

| Key | Value |
|---|---|
| `today_count` | Tasks in Today, overdue included |
| `overdue_count` | Overdue tasks |
| `any_overdue` | `true` or `false` |
| `inbox_count` | Tasks in the Inbox |
| `next_title` | Title of the next task |
| `next_due` | Due date of the next task (ISO, e.g. `2026-12-19T16:30`) |
| `project.<id>` | Open tasks in one project. Pick it by name in the condition editor |
| `status` | `ok`, or `problem` when the server can't be reached |

Example: show a "Something is overdue" text module only while `any_overdue` is `true`.

## Troubleshooting

| Message on the display | Cause |
|---|---|
| "Set the OpenTodo server address…" | The server address is empty. Set it under Plugins → Installed → OpenTodo Tasks |
| "The API token is missing" | Paste the token under the plugin's secrets |
| "OpenTodo rejected the API token" | The token was revoked or mistyped. Create a new one |
| "The hub cannot reach OpenTodo (…)" | The hub cannot connect to the address. The text in brackets is the hub's own error, e.g. `ECONNREFUSED`. Check the address and port, and try it from the hub with `curl http://<address>/healthz` |
| "OpenTodo answered too slowly" | OpenTodo took more than 15 seconds, which is Home Screens' limit. Usually the server is busy, for example during a large import on the same NAS. The plugin tries again on the next refresh |
| "Encrypted task" | The account uses end-to-end encryption, so the server cannot send readable titles |
| "No saved list view named …" | The name in the module settings doesn't match a list view in OpenTodo |

Other notes:

- **Very large accounts:** the API returns all tasks, completed ones included. Home Screens accepts at most 5 MB per answer, and the plugin says so if that limit is reached.
- **Self-signed HTTPS:** the hub must trust the certificate. On the home network, plain `http://<ip>:8080` is simplest.
- The module is read-only. It doesn't complete or change tasks.

## Development

```bash
npm ci
npm test            # list rules, fetching, translations, style conformance
npm run typecheck
npm run build       # dist/bundle.js
npm run dev         # serve for the editor's Developer tab
npm run package     # plugin.tar.gz with one top-level folder, and its SHA-256
```

## Releasing

1. Bump `version` in `manifest.json` and `package.json`, and add a line to `CHANGELOG.md`.
2. Run `npm run package`.
3. Create a GitHub release with the tag `v<version>` and attach `plugin.tar.gz`. The asset must have exactly that name.
4. Update the catalog entry: submit the repository again at [homescreens.dev/plugins/submit](https://homescreens.dev/plugins/submit).

## License

MIT
