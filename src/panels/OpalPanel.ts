import * as vscode from 'vscode';
import * as fs from 'fs';
import { loadCredentials } from '../auth/credentialStore';
import { ObserveClient, OpalRow } from '../api/observeClient';

let opalPanel: vscode.WebviewPanel | undefined;

export function openOpalPanel(context: vscode.ExtensionContext): void {
  if (opalPanel) { opalPanel.reveal(vscode.ViewColumn.One); return; }

  opalPanel = vscode.window.createWebviewPanel(
    'observeOpal', 'Observe — OPAL Editor',
    vscode.ViewColumn.One,
    { enableScripts: true, retainContextWhenHidden: true }
  );

  // Show the shell immediately with a loading state, then inject datasets
  opalPanel.webview.html = buildHtml([]);
  wireMessages(opalPanel, context);

  // Load and inject datasets
  const creds = loadCredentials();
  const client = creds ? new ObserveClient(creds) : null;

  if (client) {
    client.listDatasets()
      .then(datasets => {
        if (!opalPanel) { return; }
        opalPanel.webview.html = buildHtml(datasets);
        wireMessages(opalPanel, context);
      })
      .catch(err => {
        // Panel still usable, just no dataset autocomplete
        console.error('Observe: failed to load datasets for OPAL panel:', err);
      });
  }
}

function wireMessages(panel: vscode.WebviewPanel, _ctx: vscode.ExtensionContext): void {
  panel.webview.onDidReceiveMessage(async (msg: Record<string, string>) => {
    switch (msg.command) {
      case 'runQuery':
        await handleRunQuery(panel, msg);
        break;
      case 'exportCsv':
        await handleExportCsv(
          JSON.parse(msg.rows) as OpalRow[],
          JSON.parse(msg.columns) as string[]
        );
        break;
    }
  });
}

// ── Query execution ─────────────────────────────────────────────────────────

async function handleRunQuery(
  panel: vscode.WebviewPanel,
  msg: Record<string, string>
): Promise<void> {
  const creds = loadCredentials();
  if (!creds) {
    panel.webview.postMessage({ command: 'queryError', error: 'Not logged in. Please sign in via the Observe sidebar.' });
    return;
  }

  const { datasetId, datasetName, pipeline, interval } = msg;
  if (!datasetId) {
    panel.webview.postMessage({ command: 'queryError', error: 'Please select a dataset first.' });
    return;
  }

  panel.webview.postMessage({ command: 'queryRunning' });

  const client = new ObserveClient(creds);

  // Match the exact structure from opal.ps1:
  //   query.stages[0].input[0].inputName  = dataset name
  //   query.stages[0].input[0].datasetId  = dataset numeric ID
  //   query.stages[0].stageID             = "main"
  //   query.stages[0].pipeline            = OPAL text (empty = full dataset)
  //   query.outputStage                   = "main"
  //   interval query param                = e.g. "1h", "30m", "7d"
  const request = {
    query: {
      outputStage: 'main',
      stages: [{
        stageID:  'main',
        pipeline: pipeline ?? '',          // empty string = full dataset
        input:    [{ inputName: datasetName || 'main', datasetId }],
      }],
    },
    rowCount: '10000',
  };

  try {
    const rows = await client.runOpalQuery(request, interval || '1h');
    panel.webview.postMessage({ command: 'queryResults', rows });
  } catch (err) {
    panel.webview.postMessage({
      command: 'queryError',
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

// ── CSV export ──────────────────────────────────────────────────────────────

async function handleExportCsv(rows: OpalRow[], columns: string[]): Promise<void> {
  if (!rows.length) { vscode.window.showWarningMessage('No data to export.'); return; }

  const uri = await vscode.window.showSaveDialog({
    defaultUri: vscode.Uri.file('opal-results.csv'),
    filters: { 'CSV': ['csv'] },
  });
  if (!uri) { return; }

  const lines: string[] = [columns.map(csvCell).join(',')];
  for (const row of rows) {
    lines.push(columns.map(c => csvCell(String(row[c] ?? ''))).join(','));
  }
  fs.writeFileSync(uri.fsPath, lines.join('\n'), 'utf8');
  vscode.window.showInformationMessage(`Exported ${rows.length} rows → ${uri.fsPath}`);
}

function csvCell(v: string): string {
  if (v.includes(',') || v.includes('"') || v.includes('\n')) {
    return `"${v.replace(/"/g, '""')}"`;
  }
  return v;
}

// ── HTML ────────────────────────────────────────────────────────────────────

interface DatasetOption { id: string; name: string; kind: string; }

function buildHtml(rawDatasets: Array<{
  meta?: { id?: string };
  config?: { name?: string };
  state?: { kind?: string };
}>): string {
  // Build a clean list: {id, name, kind}
  const datasets: DatasetOption[] = rawDatasets
    .map(ds => ({
      id:   extractId(ds.meta?.id ?? ''),
      name: ds.config?.name ?? '',
      kind: ds.state?.kind ?? '',
    }))
    .filter(ds => ds.id && ds.name)
    .sort((a, b) => a.name.localeCompare(b.name));

  // Embed datasets as JSON in the page
  const dsJson = JSON.stringify(datasets).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy"
  content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline';">
<title>OPAL Editor</title>
<style>
/* ── Reset & variables ─────────────────────────────────────── */
:root {
  --bg:          var(--vscode-editor-background, #1e1e1e);
  --fg:          var(--vscode-editor-foreground, #d4d4d4);
  --border:      var(--vscode-panel-border, #333);
  --hdr-bg:      var(--vscode-editorGroupHeader-tabsBackground, #252526);
  --input-bg:    var(--vscode-input-background, #3c3c3c);
  --input-fg:    var(--vscode-input-foreground, #cccccc);
  --input-bd:    var(--vscode-input-border, transparent);
  --focus:       var(--vscode-focusBorder, #4fc3f7);
  --btn-bg:      var(--vscode-button-background, #0e639c);
  --btn-fg:      var(--vscode-button-foreground, #fff);
  --btn-hover:   var(--vscode-button-hoverBackground, #1177bb);
  --row-hover:   var(--vscode-list-hoverBackground, rgba(255,255,255,0.05));
  --desc:        var(--vscode-descriptionForeground, #888);
  --mono:        var(--vscode-editor-font-family, 'Cascadia Code', 'Consolas', monospace);
  --tbl-hdr:     var(--vscode-editorGroupHeader-tabsBackground, #252526);
  --accent:      #4fc3f7;
  --err-bg:      var(--vscode-inputValidation-errorBackground, #5a1d1d);
  --err-bd:      var(--vscode-inputValidation-errorBorder, #be1100);
  --dd-bg:       var(--vscode-dropdown-background, #3c3c3c);
  --dd-border:   var(--vscode-dropdown-border, #555);
}
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { height: 100%; overflow: hidden; background: var(--bg); color: var(--fg);
  font-family: var(--vscode-font-family, system-ui); font-size: 13px; }

/* ── Layout ──────────────────────────────────────────────── */
#app { display: flex; flex-direction: column; height: 100vh; }

/* ── Toolbar ─────────────────────────────────────────────── */
#toolbar {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  padding: 8px 12px; background: var(--hdr-bg);
  border-bottom: 1px solid var(--border); min-height: 46px; flex-shrink: 0;
}
.toolbar-label { font-size: 11px; color: var(--desc); white-space: nowrap; }

/* Dataset picker */
#ds-picker { position: relative; flex: 1; min-width: 200px; max-width: 340px; }
#ds-display {
  display: flex; align-items: center; justify-content: space-between;
  padding: 5px 9px; background: var(--input-bg); color: var(--input-fg);
  border: 1px solid var(--input-bd); border-radius: 3px;
  cursor: pointer; font-size: 12px; user-select: none; gap: 6px;
}
#ds-display:focus, #ds-display:hover { border-color: var(--focus); outline: none; }
#ds-display.open { border-color: var(--focus); border-bottom-color: transparent; border-radius: 3px 3px 0 0; }
.ds-caret { font-size: 9px; color: var(--desc); flex-shrink: 0; }
#ds-text { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#ds-dropdown {
  display: none;
  position: fixed;        /* fixed = relative to viewport, escapes all overflow:hidden */
  z-index: 99999;         /* above everything */
  /* top / left / width set by JS via getBoundingClientRect() */
  background: var(--dd-bg);
  border: 1px solid var(--focus);
  border-radius: 0 0 4px 4px;
  box-shadow: 0 6px 20px rgba(0,0,0,0.5);
  flex-direction: column;
  max-height: 300px;
}
#ds-dropdown.open { display: flex; }
#ds-search {
  padding: 7px 9px; background: var(--input-bg); color: var(--input-fg);
  border: none; border-bottom: 1px solid var(--border);
  font-size: 12px; font-family: inherit; outline: none; flex-shrink: 0;
}
#ds-search::placeholder { color: var(--desc); }
#ds-list { overflow-y: auto; flex: 1; }
.ds-option {
  padding: 6px 10px; font-size: 12px; cursor: pointer;
  display: flex; align-items: baseline; gap: 8px; line-height: 1.4;
}
.ds-option:hover { background: var(--row-hover); }
.ds-option.selected { color: var(--accent); }
.ds-opt-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ds-opt-meta { font-size: 10px; color: var(--desc); white-space: nowrap; flex-shrink: 0; }
.ds-empty { padding: 10px; font-size: 12px; color: var(--desc); text-align: center; }

/* Time picker */
#time-select {
  padding: 5px 8px; background: var(--input-bg); color: var(--input-fg);
  border: 1px solid var(--input-bd); border-radius: 3px;
  font-size: 12px; font-family: inherit; cursor: pointer; outline: none;
}
#time-select:focus { border-color: var(--focus); }

.spacer { flex: 1; }

/* Run button */
#run-btn {
  padding: 6px 16px; background: var(--btn-bg); color: var(--btn-fg);
  border: none; border-radius: 3px; font-size: 12px; font-weight: 600;
  cursor: pointer; white-space: nowrap; font-family: inherit;
}
#run-btn:hover:not(:disabled) { background: var(--btn-hover); }
#run-btn:disabled { opacity: 0.5; cursor: not-allowed; }

/* ── Split pane ───────────────────────────────────────────── */
#split { display: flex; flex-direction: column; flex: 1; overflow: hidden; }
#editor-pane {
  flex: 0 0 42%; border-bottom: 3px solid var(--border);
  display: flex; flex-direction: column; min-height: 80px;
}
#editor-container { position: relative; flex: 1; overflow: hidden; }
/* Highlight overlay — sits behind the transparent textarea */
#highlight-overlay {
  position: absolute; inset: 0;
  padding: 10px 12px; margin: 0;
  font-family: var(--mono); font-size: 13px; line-height: 1.6; tab-size: 2;
  pointer-events: none; white-space: pre-wrap; word-break: break-word;
  overflow: hidden;                 /* scroll synced via JS */
  color: var(--fg); background: var(--bg); border: none;
}
#opal-textarea {
  position: absolute; inset: 0;
  padding: 10px 12px;
  background: transparent;          /* overlay shows through */
  color: transparent;               /* hide original text */
  caret-color: var(--fg);           /* keep cursor visible */
  border: none; outline: none; resize: none;
  font-family: var(--mono); font-size: 13px; line-height: 1.6;
  tab-size: 2; z-index: 1;
}
/* Syntax validation bar */
#syntax-bar {
  padding: 3px 10px; font-size: 10px; min-height: 20px; flex-shrink: 0;
  background: var(--hdr-bg); border-bottom: 1px solid var(--border);
  color: var(--desc); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
/* Token colors (VS Code Dark+ palette) */
.t-verb    { color: #569cd6; font-weight: 600; }  /* blue   — verbs    */
.t-func    { color: #dcdcaa; }                    /* yellow — functions */
.t-str     { color: #ce9178; }                    /* orange — strings  */
.t-num     { color: #b5cea8; }                    /* green  — numbers  */
.t-cmt     { color: #6a9955; font-style: italic; } /* grey  — comments  */
.t-ref     { color: #9cdcfe; }                    /* light blue — @refs */
.t-kw      { color: #569cd6; }                    /* blue  — true/false/null/and/or */
.t-pipe    { color: #4fc3f7; font-weight: bold; } /* accent — pipe |   */
.t-op      { color: #d4d4d4; }                    /* dim   — operators  */

/* ── Resize handle ───────────────────────────────────────── */
#resize-handle {
  height: 4px; background: var(--border); cursor: row-resize; flex-shrink: 0;
}
#resize-handle:hover { background: var(--accent); }

/* ── Results pane ─────────────────────────────────────────── */
#results-pane { flex: 1; display: flex; flex-direction: column; overflow: hidden; }
#results-toolbar {
  padding: 5px 12px; background: var(--hdr-bg);
  border-bottom: 1px solid var(--border);
  display: flex; align-items: center; gap: 8px; flex-shrink: 0; min-height: 30px;
}
#row-count { font-size: 11px; color: var(--desc); }
#export-btn {
  background: transparent; color: var(--accent);
  border: 1px solid var(--accent); border-radius: 3px;
  padding: 2px 10px; font-size: 11px; cursor: pointer; font-family: inherit;
}
#export-btn:hover { background: var(--row-hover); }
#export-btn:disabled { opacity: 0.4; cursor: not-allowed; }
#results-scroll { flex: 1; overflow: auto; }

/* Results table */
table.rtbl { border-collapse: collapse; width: 100%; font-size: 12px; font-family: var(--mono); }
table.rtbl th {
  position: sticky; top: 0; z-index: 1;
  background: var(--tbl-hdr); padding: 5px 10px; text-align: left;
  border-bottom: 2px solid var(--border); border-right: 1px solid var(--border);
  font-size: 11px; white-space: nowrap; font-family: var(--vscode-font-family, system-ui);
  font-weight: 600;
}
table.rtbl td {
  padding: 4px 10px; border-bottom: 1px solid var(--border);
  border-right: 1px solid var(--border);
  max-width: 420px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
table.rtbl tr:hover td { background: var(--row-hover); }
.null-val { color: var(--desc); font-style: italic; }

/* Status messages */
#status-area { display: flex; align-items: center; justify-content: center; height: 100%; }
.msg-idle     { color: var(--desc); font-size: 12px; }
.msg-running  { display: flex; align-items: center; gap: 10px; color: var(--desc); font-size: 12px; }
.msg-error    {
  background: var(--err-bg); border: 1px solid var(--err-bd);
  padding: 10px 14px; border-radius: 4px; font-size: 12px;
  font-family: var(--mono); max-width: 600px; word-break: break-all;
}
.spinner {
  width: 18px; height: 18px; flex-shrink: 0;
  border: 2px solid var(--border); border-top-color: var(--accent);
  border-radius: 50%; animation: spin .8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
</style>
</head>
<body>
<div id="app">

  <!-- Toolbar -->
  <div id="toolbar">
    <span class="toolbar-label">Dataset:</span>

    <!-- Searchable dataset picker -->
    <div id="ds-picker">
      <div id="ds-display" tabindex="0" onclick="toggleDropdown()" onkeydown="ddKey(event)">
        <span id="ds-text" style="color:var(--desc)">— Select a dataset —</span>
        <span class="ds-caret">▼</span>
      </div>
      <div id="ds-dropdown">
        <input id="ds-search" type="text" placeholder="Type to search datasets…"
               oninput="filterDatasets(this.value)"
               onkeydown="searchKey(event)" autocomplete="off" spellcheck="false"/>
        <div id="ds-list"></div>
      </div>
    </div>

    <span class="toolbar-label">Time:</span>
    <select id="time-select">
      <option value="5m">Last 5 minutes</option>
      <option value="10m">Last 10 minutes</option>
      <option value="25m">Last 25 minutes</option>
      <option value="30m">Last 30 minutes</option>
      <option value="1h" selected>Last 1 hour</option>
      <option value="3h">Last 3 hours</option>
      <option value="6h">Last 6 hours</option>
      <option value="12h">Last 12 hours</option>
      <option value="1d">Last 1 day</option>
      <option value="2d">Last 2 days</option>
      <option value="7d">Last 7 days</option>
      <option value="30d">Last 30 days</option>
    </select>

    <div class="spacer"></div>
    <button id="run-btn" onclick="runQuery()">&#9654; Run  <small style="font-weight:400;opacity:.7">(Ctrl+Enter)</small></button>
  </div>

  <!-- Split -->
  <div id="split">

    <!-- Editor pane -->
    <div id="editor-pane">
      <div id="editor-label">
        <span>OPAL Query</span>
        <span id="opal-hint">Leave empty to return full dataset · Ctrl+Enter to run</span>
      </div>
      <div id="editor-container">
        <div id="highlight-overlay" aria-hidden="true"></div>
        <textarea id="opal-textarea"
          placeholder="filter true&#10;| statsby count(), group_by(field_name)&#10;&#10;Leave empty to return all rows from the selected dataset."
          spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off"></textarea>
      </div>
      <div id="syntax-bar"><span style="color:#4caf50">●</span> OPAL ready — select a dataset and click Run</div>
    </div>

    <div id="resize-handle"></div>

    <!-- Results pane -->
    <div id="results-pane">
      <div id="results-toolbar">
        <span id="row-count">No results</span>
        <div class="spacer"></div>
        <button id="export-btn" onclick="exportCsv()" disabled>&#8659; Export CSV</button>
      </div>
      <div id="results-scroll">
        <div id="status-area">
          <span class="msg-idle">Select a dataset and click Run to execute a query.</span>
        </div>
      </div>
    </div>
  </div>
</div>

<script>
const vscode = acquireVsCodeApi();

// ── OPAL language tokens ──────────────────────────────────────────────
const VERBS = new Set([
  'aggregate','align','always','bottomk','bucketize','colmake','colpick','coldrop',
  'colregex','colrename','colshow','colenum','colimmutable','dedup','distinct',
  'drop_col','drop_interface','droptime','exists','extract_regex','fill',
  'filter','filter_last','flatten','flatten_all','flatten_leaves','flatten_single',
  'flattenall','flattenleaves','flattensingle','follow','follow_not','fulljoin',
  'histogram','interface','join','leftjoin','limit','lookup','lookup_ip_info',
  'make_col','make_event','make_interval','make_metric','make_reference',
  'make_resource','make_session','make_table','makeresource','makesession',
  'merge_event','merge_events','never','not_exists','pick_col','pivot',
  'reaggregate','rollup','rename_col','set_col_enum','set_col_immutable',
  'set_col_searchable','set_col_visible','set_label','set_link','set_metric',
  'set_metric_metadata','set_pk','set_primary_key','set_timestamp',
  'set_valid_from','set_valid_to','setlabel','setpk','setvf','setvt',
  'sort','statsby','surrounding','timechart','timeshift','timestats','timewrap',
  'topk','union','unpivot','unset_all_links','unset_keys','unset_link',
  'unsort','update_resource','add_key','addkey','addfk','addmetric','changelog',
  'fkdrop','merge_event','mergeevent',
]);

const FUNCS = new Set([
  'abs','any','any_not_null','append_item','array','array_agg','array_agg_distinct',
  'array_contains','array_distinct','array_length','array_max','array_min',
  'array_null','array_to_string','array_union_agg','arrays_overlap','asc','avg',
  'bin_end_time','bin_size','bin_start_time','bool','case','ceil','check_json',
  'coalesce','concat_arrays','concat_strings','contains','cos_deg','cos_rad',
  'count','count_distinct','count_distinct_exact','countdistinct','decode_base64',
  'decode_uri','delta','delta_monotonic','dense_rank','denserank','deriv','desc',
  'detect_browser','drop_fields','duration','duration_hr','duration_min',
  'duration_ms','duration_sec','editdistance','encode_base64','encode_uri',
  'ends_with','endswith','ewma','exp','first','first_not_null','float64','floor',
  'format_time','frame','frame_exact','frame_following','frame_preceding',
  'from_milliseconds','from_nanoseconds','from_seconds','get_field','get_item',
  'get_jmespath','get_regex','get_regex_all','group_by','groupby','hash',
  'hash_agg','histogram_fraction','histogram_quantile','if','if_null','ifnull',
  'index_of_item','insert_item','int64','int64_to_ipv4','int_div','intersect_arrays',
  'ipv4','is_null','isnull','label','lag','lag_not_null','last','last_not_null',
  'lead','left','like','ln','log','lower','lpad','ltrim','m','make_array',
  'make_array_range','make_fields','make_object','makeobject','match_regex',
  'max','median','median_exact','medianexact','merge_objects','metric','min',
  'mod','now','object','object_agg','object_keys','on','options','order_by',
  'orderby','parse_csv','parse_duration','parse_hex','parse_ip','parse_isotime',
  'parse_json','parse_kvs','parse_timestamp','parse_url','parsejson','parsekvs',
  'path_exists','percentile','percentile_cont','percentile_disc','pi',
  'pick_fields','pivot_array','pk','position','pow','primary_key','primarykey',
  'prom_quantile','query_end_time','query_start_time','radians','rank','rate',
  'regex','replace','replace_regex','right','row_end_time','row_number',
  'row_timestamp','rpad','rtrim','same','search','sha2','sin_deg','sin_rad',
  'slice_array','sort_array','split','split_part','sqrt','starts_with','startswith',
  'stddev','string','string_agg','string_agg_distinct','string_null','strlen',
  'substring','sum','tags','tan_deg','tan_rad','tdigest','tdigest_agg',
  'tdigest_quantile','timestamp_ms','timestamp_ns','timestamp_s','to_days',
  'to_hours','to_milliseconds','to_minutes','to_nanoseconds','to_seconds',
  'to_weeks','tokenize','tokenize_part','topk_agg','trim','tuple','uniform',
  'unpivot_array','upper','valid_for','validfor','variant_null',
  'variant_type_name','width_bucket','window','zipf',
]);

const KEYWORDS = new Set(['and','or','not','true','false','null','on','as','by','in','of']);

// ── Syntax highlighter ─────────────────────────────────────────────────
function syntaxHighlight(text) {
  let out = '';
  let i = 0;
  const len = text.length;
  while (i < len) {
    const ch = text[i];
    // Comment
    if (ch === '#') {
      const nl = text.indexOf('\\n', i);
      const end = nl === -1 ? len : nl;
      out += '<span class="t-cmt">' + hesc(text.slice(i, end)) + '</span>';
      i = end; continue;
    }
    // String
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < len && text[j] !== ch) { if (text[j] === '\\\\') j++; j++; }
      out += '<span class="t-str">' + hesc(text.slice(i, j + 1)) + '</span>';
      i = j + 1; continue;
    }
    // @dataset reference
    if (ch === '@') {
      let j = i + 1;
      while (j < len && /[a-zA-Z0-9_./]/.test(text[j])) j++;
      out += '<span class="t-ref">' + hesc(text.slice(i, j)) + '</span>';
      i = j; continue;
    }
    // Number: digit, or minus followed by digit
    if (/[0-9]/.test(ch) || (ch === '-' && i + 1 < len && /[0-9]/.test(text[i + 1]))) {
      let j = i; if (text[j] === '-') j++;
      while (j < len && /[0-9.]/.test(text[j])) j++;
      out += '<span class="t-num">' + hesc(text.slice(i, j)) + '</span>';
      i = j; continue;
    }
    // Identifier / keyword / verb / function
    if (/[a-zA-Z_]/.test(ch)) {
      let j = i;
      while (j < len && /[a-zA-Z0-9_]/.test(text[j])) j++;
      const word = text.slice(i, j);
      if (VERBS.has(word))    out += '<span class="t-verb">' + hesc(word) + '</span>';
      else if (FUNCS.has(word)) out += '<span class="t-func">' + hesc(word) + '</span>';
      else if (KEYWORDS.has(word)) out += '<span class="t-kw">' + hesc(word) + '</span>';
      else out += hesc(word);
      i = j; continue;
    }
    // Pipe
    if (ch === '|') { out += '<span class="t-pipe">|</span>'; i++; continue; }
    // Operators
    if ('=!<>'.includes(ch)) {
      let j = i;
      while (j < len && '=!<>'.includes(text[j])) j++;
      out += '<span class="t-op">' + hesc(text.slice(i, j)) + '</span>';
      i = j; continue;
    }
    // Default
    out += hesc(ch);
    i++;
  }
  // Add a zero-width space so the overlay height matches an empty last line
  return out + '\\u200b';
}

// ── Syntax validator ───────────────────────────────────────────────────
function validateOpal(code) {
  if (!code.trim()) return { ok: true, msg: 'OPAL ready — select a dataset and click Run' };
  const lines = code.split('\\n');
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;
    // Strip leading pipe
    if (line.startsWith('|')) line = line.slice(1).trim();
    if (!line) continue;
    // First word should be a verb or a string/number (filter predicate on first stage)
    const firstWord = line.split(/[\\s(]/)[0];
    if (firstWord && /^[a-zA-Z_]/.test(firstWord) && !VERBS.has(firstWord) && !FUNCS.has(firstWord) && !KEYWORDS.has(firstWord)) {
      return { ok: false, msg: 'Line ' + (i + 1) + ': unknown verb "' + firstWord + '"' };
    }
  }
  // Check for unclosed strings
  const stripped = code.replace(/#[^\\n]*/g, '');
  let inStr = null;
  for (let i = 0; i < stripped.length; i++) {
    const c = stripped[i];
    if (inStr) { if (c === inStr && stripped[i-1] !== '\\\\') inStr = null; }
    else if (c === '"' || c === "'") inStr = c;
  }
  if (inStr) return { ok: false, msg: 'Unclosed string literal' };
  return { ok: true, msg: 'OPAL valid (' + lines.filter(l => l.trim() && !l.trim().startsWith('#')).length + ' line' + (lines.length === 1 ? '' : 's') + ')' };
}

function updateHighlight() {
  const ta  = document.getElementById('opal-textarea');
  const ov  = document.getElementById('highlight-overlay');
  const bar = document.getElementById('syntax-bar');
  const text = ta.value;
  ov.innerHTML = syntaxHighlight(text);
  ov.scrollTop  = ta.scrollTop;
  ov.scrollLeft = ta.scrollLeft;
  const result = validateOpal(text);
  if (!text.trim()) {
    bar.innerHTML = '<span style="color:#4caf50">●</span> OPAL ready — select a dataset and click Run';
  } else if (result.ok) {
    bar.innerHTML = '<span style="color:#4caf50">●</span> ' + hesc(result.msg);
  } else {
    bar.innerHTML = '<span style="color:#f44336">● Error: ' + hesc(result.msg) + '</span>';
  }
}

function hesc(s) {
  return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

// ── Timestamp + object cell formatter ─────────────────────────────────
const TS_COLS = new Set([
  'timestamp','valid from','valid to','start','end','time',
  'created_at','updated_at','createdat','updatedat','startedat','endedat',
]);
function formatCellValue(colName, val) {
  if (val === null || val === undefined) return { text: 'null', isNull: true };
  if (typeof val === 'object') {
    const json = JSON.stringify(val);
    return { text: json, isNull: false };
  }
  const s = String(val);
  // Check timestamp columns
  if (TS_COLS.has(colName.toLowerCase())) {
    // Nanoseconds: 13-19 digit numeric string
    if (/^\\d{13,19}$/.test(s)) {
      // Convert ns → ms by taking first 13 digits
      const ms = parseInt(s.length > 13 ? s.slice(0, 13) : s, 10);
      const d = new Date(ms);
      if (!isNaN(d.getTime()) && d.getFullYear() >= 2000 && d.getFullYear() <= 2100) {
        return { text: d.toLocaleString(), isNull: false, isTs: true };
      }
    }
  }
  // Auto-detect ISO 8601 in any column
  if (/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}/.test(s)) {
    const d = new Date(s);
    if (!isNaN(d.getTime())) return { text: d.toLocaleString(), isNull: false, isTs: true };
  }
  return { text: s, isNull: false };
}

  // ── Dataset data ──────────────────────────────────────────────────────
  const ALL_DATASETS = ${dsJson};
  let selectedDatasetId   = '';
  let selectedDatasetName = '';
  let currentRows = [];
  let currentCols = [];
  let dropdownOpen = false;

  // Populate the initial list
  renderDsList(ALL_DATASETS);

  // ── Searchable dropdown ───────────────────────────────────────────────
  function toggleDropdown() {
    dropdownOpen = !dropdownOpen;
    const dd   = document.getElementById('ds-dropdown');
    const disp = document.getElementById('ds-display');

    if (dropdownOpen) {
      // Position the fixed dropdown directly below the picker button
      const rect = disp.getBoundingClientRect();
      dd.style.left  = rect.left  + 'px';
      dd.style.top   = (rect.bottom + 2) + 'px';
      dd.style.width = rect.width + 'px';

      // Cap height so it doesn't go off-screen
      const spaceBelow = window.innerHeight - rect.bottom - 8;
      dd.style.maxHeight = Math.max(120, Math.min(300, spaceBelow)) + 'px';

      dd.classList.add('open');
      disp.classList.add('open');

      const search = document.getElementById('ds-search');
      search.value = '';
      renderDsList(ALL_DATASETS);
      setTimeout(() => search.focus(), 20);
    } else {
      dd.classList.remove('open');
      disp.classList.remove('open');
    }
  }

  function closeDropdown() {
    dropdownOpen = false;
    document.getElementById('ds-dropdown').classList.remove('open');
    document.getElementById('ds-display').classList.remove('open');
  }

  function filterDatasets(q) {
    const lower = q.toLowerCase();
    const filtered = lower
      ? ALL_DATASETS.filter(ds => ds.name.toLowerCase().includes(lower) || ds.id.includes(lower))
      : ALL_DATASETS;
    renderDsList(filtered);
  }

  function renderDsList(list) {
    const el = document.getElementById('ds-list');
    if (!list.length) {
      el.innerHTML = '<div class="ds-empty">No datasets match</div>';
      return;
    }
    // Use data-* attributes — avoids quote-escaping bugs with inline onclick
    el.innerHTML = list.map(ds =>
      '<div class="ds-option' + (ds.id === selectedDatasetId ? ' selected' : '') + '"' +
      ' data-id="'   + esc(ds.id)   + '"' +
      ' data-name="' + esc(ds.name) + '"' +
      ' data-kind="' + esc(ds.kind) + '">' +
      '<span class="ds-opt-name">' + esc(ds.name) + '</span>' +
      '<span class="ds-opt-meta">' + esc(ds.id) + (ds.kind ? ' · ' + esc(ds.kind) : '') + '</span>' +
      '</div>'
    ).join('');
  }

  function selectDataset(id, name, kind) {
    selectedDatasetId   = id;
    selectedDatasetName = name;
    document.getElementById('ds-text').textContent = name;
    document.getElementById('ds-text').style.color = '';
    closeDropdown();
  }

  // Single delegated listener for all .ds-option rows (works even after list re-renders)
  document.getElementById('ds-list').addEventListener('click', function(e) {
    const opt = e.target.closest('.ds-option');
    if (opt) {
      selectDataset(opt.dataset.id, opt.dataset.name, opt.dataset.kind || '');
    }
  });

  // Close dropdown when clicking outside (picker button OR the fixed dropdown itself)
  document.addEventListener('click', function(e) {
    if (!dropdownOpen) { return; }
    const picker = document.getElementById('ds-picker');
    const dd     = document.getElementById('ds-dropdown');
    if (!picker.contains(e.target) && !dd.contains(e.target)) {
      closeDropdown();
    }
  });

  function ddKey(e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleDropdown(); }
    if (e.key === 'Escape') { closeDropdown(); }
  }

  function searchKey(e) {
    if (e.key === 'Escape') { closeDropdown(); }
    if (e.key === 'Enter') {
      // Select the first visible item
      const first = document.querySelector('#ds-list .ds-option');
      if (first) { first.click(); }
    }
  }

  // ── Textarea: Ctrl+Enter to run, Tab to indent ────────────────────────
  const textarea = document.getElementById('opal-textarea');

  textarea.addEventListener('keydown', function(e) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      runQuery();
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const s = textarea.selectionStart;
      const val = textarea.value;
      textarea.value = val.substring(0, s) + '  ' + val.substring(textarea.selectionEnd);
      textarea.selectionStart = textarea.selectionEnd = s + 2;
      updateHighlight();
    }
  });
  textarea.addEventListener('input', updateHighlight);
  textarea.addEventListener('scroll', function() {
    const ov = document.getElementById('highlight-overlay');
    ov.scrollTop  = textarea.scrollTop;
    ov.scrollLeft = textarea.scrollLeft;
  });
  // Initial highlight pass (placeholder shown, textarea empty)
  updateHighlight();

  // ── Run query ─────────────────────────────────────────────────────────
  function runQuery() {
    if (!selectedDatasetId) {
      showStatus('<span class="msg-error">Please select a dataset from the dropdown.</span>');
      return;
    }
    const pipeline = textarea.value.trim();
    const interval = document.getElementById('time-select').value;
    document.getElementById('run-btn').disabled = true;
    vscode.postMessage({
      command:     'runQuery',
      datasetId:   selectedDatasetId,
      datasetName: selectedDatasetName,
      pipeline:    pipeline,      // empty = full dataset (as per opal.ps1 line 17)
      interval:    interval,
    });
  }

  // Run button shortcut
  document.getElementById('run-btn').addEventListener('keydown', function(e) {
    if (e.key === 'Enter') { runQuery(); }
  });

  // ── CSV export ────────────────────────────────────────────────────────
  function exportCsv() {
    if (!currentRows.length) { return; }
    vscode.postMessage({
      command: 'exportCsv',
      rows:    JSON.stringify(currentRows),
      columns: JSON.stringify(currentCols),
    });
  }

  // ── Messages from extension ───────────────────────────────────────────
  window.addEventListener('message', function(e) {
    const msg = e.data;
    switch (msg.command) {
      case 'queryRunning':
        showStatus('<div class="msg-running"><div class="spinner"></div>Executing OPAL query…</div>');
        break;
      case 'queryResults':
        showResults(msg.rows || []);
        document.getElementById('run-btn').disabled = false;
        break;
      case 'queryError':
        showStatus('<div class="msg-error">' + esc(msg.error || 'Unknown error') + '</div>');
        document.getElementById('run-btn').disabled = false;
        break;
    }
  });

  // ── Result rendering ──────────────────────────────────────────────────
  function showStatus(html) {
    document.getElementById('results-scroll').innerHTML =
      '<div id="status-area">' + html + '</div>';
    document.getElementById('row-count').textContent = 'No results';
    document.getElementById('export-btn').disabled = true;
  }

  function showResults(rows) {
    currentRows = rows;
    if (!rows.length) {
      showStatus('<span class="msg-idle">Query returned 0 rows.</span>');
      return;
    }

    currentCols = Object.keys(rows[0]);
    document.getElementById('row-count').textContent =
      rows.length.toLocaleString() + ' row' + (rows.length === 1 ? '' : 's');
    document.getElementById('export-btn').disabled = false;

    // Build table — use DocumentFragment for performance
    const wrap = document.createElement('div');
    const table = document.createElement('table');
    table.className = 'rtbl';

    // Header
    const thead = table.createTHead();
    const hrow  = thead.insertRow();
    currentCols.forEach(col => {
      const th = document.createElement('th');
      th.textContent = col;
      hrow.appendChild(th);
    });

    // Body — cap at 5000 rows for rendering perf
    const tbody = table.createTBody();
    const cap   = Math.min(rows.length, 5000);
    for (let i = 0; i < cap; i++) {
      const tr = tbody.insertRow();
      currentCols.forEach(col => {
        const td = tr.insertCell();
        const val = rows[i][col];
        const fmt = formatCellValue(col, val);
        if (fmt.isNull) {
          td.innerHTML = '<span class="null-val">null</span>';
        } else {
          const s = fmt.text;
          td.textContent = s.length > 300 ? s.slice(0, 300) + '\u2026' : s;
          td.title = s;
          if (fmt.isTs) { td.style.color = 'var(--accent)'; td.style.fontVariantNumeric = 'tabular-nums'; }
        }
      });
    }

    wrap.appendChild(table);
    document.getElementById('results-scroll').innerHTML = '';
    document.getElementById('results-scroll').appendChild(wrap);

    if (rows.length > 5000) {
      const note = document.createElement('div');
      note.style.cssText = 'padding:6px 10px;font-size:11px;color:var(--desc)';
      note.textContent = 'Showing first 5,000 of ' + rows.length.toLocaleString() + ' rows. Export CSV to see all.';
      document.getElementById('results-scroll').appendChild(note);
    }
  }

  // ── Resize handle ─────────────────────────────────────────────────────
  const handle    = document.getElementById('resize-handle');
  const editorPane = document.getElementById('editor-pane');
  const split     = document.getElementById('split');
  let resizing    = false;

  handle.addEventListener('mousedown', function(e) {
    resizing = true;
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
    e.preventDefault();
  });
  document.addEventListener('mousemove', function(e) {
    if (!resizing) { return; }
    const rect  = split.getBoundingClientRect();
    const newH  = e.clientY - rect.top;
    editorPane.style.flex   = 'none';
    editorPane.style.height = Math.max(60, Math.min(rect.height - 80, newH)) + 'px';
  });
  document.addEventListener('mouseup', function() {
    if (resizing) { resizing = false; document.body.style.cursor = ''; document.body.style.userSelect = ''; }
  });

  // ── Utility ───────────────────────────────────────────────────────────
  function esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

</script>
</body>
</html>`;
}

function extractId(orn: string): string {
  if (!orn.includes(':')) { return orn; }
  const parts = orn.split(':');
  return parts[parts.length - 1] || orn;
}
