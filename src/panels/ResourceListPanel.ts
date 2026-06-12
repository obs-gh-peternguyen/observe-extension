import * as vscode from 'vscode';
import { ObserveTreeItem } from '../treeview/treeItems';
import { loadCredentials } from '../auth/credentialStore';
import { ObserveClient, ObserveDataset, ObserveMonitor, ObserveAlert, ObserveReferenceTable, ObserveServiceAccount } from '../api/observeClient';

// List-level kinds — clicking the sidebar nav button opens a list tab
const LIST_KINDS = new Set(['datasets', 'monitors', 'alerts', 'referenceTables', 'serviceAccounts', 'queryFilters', 'account']);

const openPanels = new Map<string, vscode.WebviewPanel>();

export function openResourcePanel(context: vscode.ExtensionContext, item: ObserveTreeItem): void {
  const key = `${item.kind}:${item.resourceId ?? item.label}`;
  if (openPanels.has(key)) { openPanels.get(key)!.reveal(); return; }

  const title = LIST_KINDS.has(item.kind)
    ? `Observe — ${item.label}`
    : `Observe — ${item.label}`;

  const panel = vscode.window.createWebviewPanel(
    'observeResource', title,
    vscode.ViewColumn.One,
    { enableScripts: true, retainContextWhenHidden: true }
  );

  openPanels.set(key, panel);
  panel.onDidDispose(() => openPanels.delete(key));
  panel.webview.html = loadingHtml(String(item.label));

  // Handle drill-into-detail messages from list webviews
  panel.webview.onDidReceiveMessage((msg: { command: string; kind: string; id: string; label: string }) => {
    if (msg.command === 'openDetail') {
      const detailItem = new ObserveTreeItem(msg.label, msg.kind as never, msg.id, vscode.TreeItemCollapsibleState.None);
      openResourcePanel(context, detailItem);
    }
  });

  loadContent(panel, item, context).catch((err) => {
    panel.webview.html = errorHtml(String(item.label), err instanceof Error ? err.message : String(err));
  });
}

// ── Content loader ──────────────────────────────────────────────────────────

async function loadContent(panel: vscode.WebviewPanel, item: ObserveTreeItem, _ctx: vscode.ExtensionContext): Promise<void> {
  const creds = loadCredentials();
  if (!creds) { panel.webview.html = errorHtml(String(item.label), 'Not logged in'); return; }
  const client = new ObserveClient(creds);

  switch (item.kind) {
    // ── Account ──────────────────────────────────────────────────────────
    case 'account': {
      const info = await client.getAccountInfo();
      panel.webview.html = detailHtml('Account', [
        { k: 'Customer ID', v: info.customerId },
        { k: 'Domain',      v: info.domain     },
        { k: 'Email',       v: info.userEmail ?? '—' },
        { k: 'Base URL',    v: info.baseUrl    },
      ]);
      break;
    }

    // ── Datasets list ─────────────────────────────────────────────────────
    case 'datasets': {
      const datasets = await client.listDatasets();
      if (!datasets.length) { panel.webview.html = emptyHtml('Datasets', 'No datasets found.'); break; }
      const cols = ['Name', 'ID', 'Kind', 'Workspace', 'Created'];
      const rows = datasets.map(ds => {
        const id = extractDatasetId(ds.meta?.id ?? '');
        return {
          cells: [
            ds.config?.name ?? '—',
            id,
            ds.state?.kind ?? '—',
            ds.meta?.workspaceId ?? '—',
            fmtDate(ds.state?.createdDate),
          ],
          clickKind: 'dataset',
          clickId:   id,
          clickLabel: ds.config?.name ?? id,
        };
      });
      panel.webview.html = listHtml('Datasets', cols, rows);
      break;
    }

    // ── Dataset detail ────────────────────────────────────────────────────
    case 'dataset': {
      const ds = await client.getDataset(item.resourceId!);
      if (!ds) { panel.webview.html = errorHtml(String(item.label), 'Dataset not found'); break; }
      const cols = ds.state?.columns ?? [];
      const colsText = cols.length
        ? cols.map(c => `${c.name} (${c.type})`).join(', ')
        : '—';
      panel.webview.html = detailHtml(`Dataset: ${ds.config?.name ?? item.label}`, [
        { k: 'Name',        v: ds.config?.name ?? '—'          },
        { k: 'ID',          v: item.resourceId ?? '—'           },
        { k: 'Kind',        v: ds.state?.kind ?? '—'            },
        { k: 'Workspace',   v: ds.meta?.workspaceId ?? '—'      },
        { k: 'Interfaces',  v: ds.state?.interfaces?.join(', ') ?? '—' },
        { k: 'Created By',  v: ds.state?.createdBy ?? '—'       },
        { k: 'Created',     v: fmtDate(ds.state?.createdDate)   },
        { k: 'Updated By',  v: ds.state?.updatedBy ?? '—'       },
        { k: 'Updated',     v: fmtDate(ds.state?.updatedDate)   },
      ], colsText ? `Columns:\n${cols.map(c => `  ${c.name}: ${c.type}`).join('\n')}` : undefined);
      break;
    }

    // ── Monitors list ─────────────────────────────────────────────────────
    case 'monitors': {
      const monitors = await client.listMonitors();
      if (!monitors.length) { panel.webview.html = emptyHtml('Monitors', 'No monitors found.'); break; }
      const cols = ['Name', 'ID', 'Status', 'Rule Kind', 'Description'];
      const rows = monitors.map(m => ({
        cells: [
          m.name ?? '—',
          String(m.id),
          m.disabled ? '⏸ Disabled' : '✅ Enabled',
          m.ruleKind ?? '—',
          m.description ?? '—',
        ],
        clickKind:  'monitor',
        clickId:    String(m.id),
        clickLabel: m.name ?? String(m.id),
      }));
      panel.webview.html = listHtml('Monitors', cols, rows);
      break;
    }

    // ── Monitor detail ────────────────────────────────────────────────────
    case 'monitor': {
      const m = await client.getMonitor(item.resourceId!);
      if (!m) { panel.webview.html = errorHtml(String(item.label), 'Monitor not found'); break; }
      panel.webview.html = detailHtml(`Monitor: ${m.name ?? item.label}`, [
        { k: 'Name',            v: m.name ?? '—'                      },
        { k: 'ID',              v: String(m.id)                        },
        { k: 'Status',          v: m.disabled ? 'Disabled' : 'Enabled' },
        { k: 'Rule Kind',       v: m.ruleKind ?? '—'                   },
        { k: 'Description',     v: m.description ?? '—'                },
        { k: 'Monitor Version', v: m.monitorVersion != null ? String(m.monitorVersion) : '—' },
      ], m.definition ? JSON.stringify(m.definition, null, 2) : undefined);
      break;
    }

    // ── Alerts list ───────────────────────────────────────────────────────
    case 'alerts': {
      const alerts = await client.listAlerts();
      if (!alerts.length) { panel.webview.html = emptyHtml('Alerts', 'No alerts in the last 24 hours.'); break; }
      const cols = ['Level', 'Status', 'Monitor', 'Start', 'End', 'Muted'];
      const rows = alerts.map(a => ({
        cells: [
          levelBadge(a.level),
          a.status ?? '—',
          a.monitor?.label ?? String(a.monitor?.id ?? '—'),
          fmtDate(a.start),
          fmtDate(a.end),
          a.muted ? 'Yes' : 'No',
        ],
        clickKind:  'alert',
        clickId:    a.id,
        clickLabel: a.id,
      }));
      panel.webview.html = listHtml('Alerts', cols, rows);
      break;
    }

    // ── Alert detail ──────────────────────────────────────────────────────
    case 'alert': {
      const a = await client.getAlert(item.resourceId!);
      if (!a) { panel.webview.html = errorHtml(String(item.label), 'Alert not found'); break; }
      const ctxRows = a.context
        ? Object.entries(a.context).map(([k, v]) => ({ k: `Context: ${k}`, v: String(v) }))
        : [];
      panel.webview.html = detailHtml(`Alert: ${a.id}`, [
        { k: 'ID',      v: a.id                                       },
        { k: 'Level',   v: a.level ?? '—'                             },
        { k: 'Status',  v: a.status ?? '—'                            },
        { k: 'Monitor', v: `${a.monitor?.label ?? ''} (${a.monitor?.id ?? '—'})` },
        { k: 'Start',   v: fmtDate(a.start)                           },
        { k: 'End',     v: fmtDate(a.end)                             },
        { k: 'Muted',   v: a.muted ? 'Yes' : 'No'                     },
        ...ctxRows,
      ]);
      break;
    }

    // ── Reference Tables list ─────────────────────────────────────────────
    case 'referenceTables': {
      const tables = await client.listReferenceTables();
      if (!tables.length) { panel.webview.html = emptyHtml('Reference Tables', 'No reference tables found.'); break; }
      const cols = ['Name', 'ID', 'Created By', 'Created', 'Rows'];
      const rows = tables.map(t => ({
        cells: [
          t.label ?? t.id,
          t.id,
          t.createdBy ?? '—',
          fmtDate(t.createdAt),
          t.rowCount != null ? String(t.rowCount) : '—',
        ],
        clickKind:  'referenceTable',
        clickId:    t.id,
        clickLabel: t.label ?? t.id,
      }));
      panel.webview.html = listHtml('Reference Tables', cols, rows);
      break;
    }

    // ── Reference Table detail ─────────────────────────────────────────────
    case 'referenceTable': {
      const t = await client.getReferenceTable(item.resourceId!);
      if (!t) { panel.webview.html = errorHtml(String(item.label), 'Reference table not found'); break; }
      panel.webview.html = detailHtml(`Reference Table: ${t.label ?? item.label}`, [
        { k: 'ID',          v: t.id                  },
        { k: 'Name',        v: t.label ?? '—'         },
        { k: 'Description', v: t.description ?? '—'   },
        { k: 'Created By',  v: t.createdBy ?? '—'     },
        { k: 'Created',     v: fmtDate(t.createdAt)  },
        { k: 'Updated',     v: fmtDate(t.updatedAt)  },
        { k: 'Row Count',   v: t.rowCount != null ? String(t.rowCount) : '—' },
      ], t.schema ? JSON.stringify(t.schema, null, 2) : undefined);
      break;
    }

    // ── Service Accounts list ─────────────────────────────────────────────
    case 'serviceAccounts': {
      const accounts = await client.listServiceAccounts();
      if (!accounts.length) { panel.webview.html = emptyHtml('Service Accounts', 'No service accounts found.'); break; }
      const cols = ['Name', 'ID', 'Status', 'Created'];
      const rows = accounts.map(a => ({
        cells: [
          a.label ?? a.name ?? '—',
          a.id,
          a.disabled ? '⏸ Disabled' : '✅ Enabled',
          fmtDate(a.createdAt),
        ],
        clickKind:  'serviceAccount',
        clickId:    a.id,
        clickLabel: a.label ?? a.name ?? a.id,
      }));
      panel.webview.html = listHtml('Service Accounts', cols, rows);
      break;
    }

    // ── Service Account detail ────────────────────────────────────────────
    case 'serviceAccount': {
      const a = await client.getServiceAccount(item.resourceId!);
      if (!a) { panel.webview.html = errorHtml(String(item.label), 'Service account not found'); break; }
      panel.webview.html = detailHtml(`Service Account: ${a.label ?? a.name ?? item.label}`, [
        { k: 'ID',      v: a.id                                         },
        { k: 'Name',    v: a.label ?? a.name ?? '—'                     },
        { k: 'Status',  v: a.disabled ? 'Disabled' : 'Enabled'          },
        { k: 'Comment', v: a.comment ?? '—'                             },
        { k: 'Created', v: fmtDate(a.createdAt)                         },
      ]);
      break;
    }

    // ── Query Filters ─────────────────────────────────────────────────────
    case 'queryFilters': {
      panel.webview.html = emptyHtml('Query Filters',
        'Dataset Query Filters are scoped per-dataset.\nOpen a specific Dataset and view its filters there, or use the Observe UI to manage them.'
      );
      break;
    }

    default:
      panel.webview.html = emptyHtml(String(item.label), '');
  }
}

// ── HTML builders ───────────────────────────────────────────────────────────

const STYLE = `
<style>
:root {
  --bg:       var(--vscode-editor-background);
  --fg:       var(--vscode-editor-foreground);
  --border:   var(--vscode-panel-border, rgba(128,128,128,0.25));
  --hdr-bg:   var(--vscode-editorGroupHeader-tabsBackground);
  --row-hover:var(--vscode-list-hoverBackground);
  --accent:   var(--vscode-focusBorder, #4fc3f7);
  --key-fg:   #4fc3f7;
  --code-bg:  var(--vscode-textBlockQuote-background);
  --err-bg:   var(--vscode-inputValidation-errorBackground, #5a1d1d);
  --err-bd:   var(--vscode-inputValidation-errorBorder, #be1100);
  --desc:     var(--vscode-descriptionForeground);
  --badge-critical: #f44336;
  --badge-error:    #ff7043;
  --badge-warning:  #ffa726;
  --badge-info:     #42a5f5;
}
* { box-sizing: border-box; margin: 0; padding: 0; }
body { background: var(--bg); color: var(--fg); font-family: var(--vscode-font-family, system-ui); font-size: 13px; }
.page-header {
  background: var(--hdr-bg);
  padding: 14px 20px 10px;
  border-bottom: 1px solid var(--border);
  display: flex; align-items: baseline; gap: 10px;
}
.page-title { font-size: 15px; font-weight: 700; }
.row-count  { font-size: 11px; color: var(--desc); }
.container  { padding: 16px 20px; }

/* List table */
.list-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.list-table th {
  background: var(--hdr-bg); padding: 7px 12px; text-align: left;
  font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em;
  border-bottom: 2px solid var(--border); white-space: nowrap;
  position: sticky; top: 0; z-index: 1;
}
.list-table td { padding: 6px 12px; border-bottom: 1px solid var(--border); vertical-align: middle; }
.list-table tr.clickable:hover td { background: var(--row-hover); cursor: pointer; }
.list-table td.name-cell { font-weight: 500; max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.list-table td.mono { font-family: var(--vscode-editor-font-family, monospace); font-size: 11px; color: var(--desc); }
.detail-link { color: var(--accent); cursor: pointer; text-decoration: none; font-size: 11px; }
.detail-link:hover { text-decoration: underline; }

/* Detail table */
.detail-table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
.detail-table th {
  background: var(--hdr-bg); padding: 7px 12px; text-align: left;
  font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em;
  border-bottom: 1px solid var(--border);
}
.detail-table td { padding: 7px 12px; border-bottom: 1px solid var(--border); vertical-align: top; word-break: break-all; }
.detail-table td.key { color: var(--key-fg); font-weight: 500; min-width: 140px; white-space: nowrap; }
.section-title { font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--desc); margin: 12px 0 6px; }
.code-block {
  background: var(--code-bg); padding: 12px; border-radius: 4px;
  font-family: var(--vscode-editor-font-family, monospace); font-size: 12px;
  overflow: auto; white-space: pre; border: 1px solid var(--border); max-height: 400px;
}
.error-box {
  background: var(--err-bg); border: 1px solid var(--err-bd);
  padding: 12px 16px; margin: 16px 20px; border-radius: 4px; font-size: 12px;
}
.empty-msg {
  color: var(--desc); font-style: italic; padding: 24px 20px;
  white-space: pre-line; font-size: 12px;
}
.loading {
  display: flex; flex-direction: column; align-items: center;
  justify-content: center; height: 200px; gap: 12px; color: var(--desc);
}
.spinner {
  width: 28px; height: 28px;
  border: 3px solid var(--border); border-top-color: var(--accent);
  border-radius: 50%; animation: spin 0.8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
.badge {
  display: inline-block; padding: 1px 7px; border-radius: 10px;
  font-size: 10px; font-weight: 700; text-transform: uppercase;
}
.badge-critical { background: var(--badge-critical); color: #fff; }
.badge-error    { background: var(--badge-error);    color: #fff; }
.badge-warning  { background: var(--badge-warning);  color: #000; }
.badge-info     { background: var(--badge-info);     color: #fff; }
.badge-none     { background: rgba(128,128,128,0.3); color: var(--fg); }
</style>`;

interface ListRow { cells: string[]; clickKind: string; clickId: string; clickLabel: string; }

function listHtml(title: string, cols: string[], rows: ListRow[]): string {
  const ths = cols.map(c => `<th>${esc(c)}</th>`).join('');
  const trs = rows.map(r => {
    const tds = r.cells.map((c, i) => {
      const cls = i === 0 ? 'name-cell' : (isIdCol(cols[i]) ? 'mono' : '');
      return `<td class="${cls}">${c}</td>`;
    }).join('');
    return `<tr class="clickable" onclick="open('${esc(r.clickKind)}','${esc(r.clickId)}','${esc(r.clickLabel)}')">${tds}</tr>`;
  }).join('\n');

  return `<!DOCTYPE html><html lang="en"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline';">
<title>${esc(title)}</title>${STYLE}</head><body>
<div class="page-header">
  <span class="page-title">${esc(title)}</span>
  <span class="row-count">${rows.length} item${rows.length === 1 ? '' : 's'}</span>
</div>
<div class="container" style="padding:0">
<table class="list-table">
  <thead><tr>${ths}</tr></thead>
  <tbody>${trs}</tbody>
</table>
</div>
<script>
const vscode = acquireVsCodeApi();
function open(kind, id, label) {
  vscode.postMessage({ command: 'openDetail', kind, id, label });
}
</script>
</body></html>`;
}

function detailHtml(title: string, fields: Array<{k: string; v: string}>, code?: string): string {
  const rows = fields.map(f => `<tr><td class="key">${esc(f.k)}</td><td>${esc(f.v)}</td></tr>`).join('\n');
  const codeBlock = code
    ? `<div class="section-title">Details</div><pre class="code-block">${esc(code)}</pre>`
    : '';
  return `<!DOCTYPE html><html lang="en"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';">
<title>${esc(title)}</title>${STYLE}</head><body>
<div class="page-header"><span class="page-title">${esc(title)}</span></div>
<div class="container">
<table class="detail-table">
  <thead><tr><th>Property</th><th>Value</th></tr></thead>
  <tbody>${rows}</tbody>
</table>
${codeBlock}
</div>
</body></html>`;
}

function loadingHtml(title: string): string {
  return `<!DOCTYPE html><html lang="en"><head>
<meta charset="UTF-8"><title>${esc(title)}</title>${STYLE}</head><body>
<div class="loading"><div class="spinner"></div><p>Loading ${esc(title)}…</p></div>
</body></html>`;
}

function errorHtml(title: string, msg: string): string {
  return `<!DOCTYPE html><html lang="en"><head>
<meta charset="UTF-8"><title>${esc(title)}</title>${STYLE}</head><body>
<div class="page-header"><span class="page-title">${esc(title)}</span></div>
<div class="error-box"><strong>Error:</strong> ${esc(msg)}</div>
</body></html>`;
}

function emptyHtml(title: string, msg: string): string {
  return `<!DOCTYPE html><html lang="en"><head>
<meta charset="UTF-8"><title>${esc(title)}</title>${STYLE}</head><body>
<div class="page-header"><span class="page-title">${esc(title)}</span></div>
<div class="empty-msg">${esc(msg || 'No items found.')}</div>
</body></html>`;
}

// ── Utils ───────────────────────────────────────────────────────────────────

function esc(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function fmtDate(d?: string): string {
  if (!d) { return '—'; }
  try { return new Date(d).toLocaleString(); } catch { return d; }
}

/** Extract the short numeric dataset ID from an ORN like o::101:dataset:40000068 */
function extractDatasetId(orn: string): string {
  if (!orn.includes(':')) { return orn; }
  const parts = orn.split(':');
  return parts[parts.length - 1] || orn;
}

function isIdCol(col: string): boolean {
  return col.toLowerCase() === 'id' || col.toLowerCase().endsWith(' id');
}

function levelBadge(level?: string): string {
  if (!level) { return '—'; }
  const cls = {
    Critical:      'critical',
    Error:         'error',
    Warning:       'warning',
    Informational: 'info',
  }[level] ?? 'none';
  return `<span class="badge badge-${cls}">${level}</span>`;
}
