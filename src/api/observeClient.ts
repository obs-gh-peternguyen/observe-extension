import * as https from 'https';
import * as http from 'http';
import { URL } from 'url';
import { Credentials, getBaseUrl, getAuthHeader } from '../auth/credentialStore';

// ── Response shapes ────────────────────────────────────────────────────────

export interface DatasetMeta  { id: string; workspaceId?: string; customerId?: string; }
export interface DatasetConfig { name: string; }
export interface DatasetState {
  kind?: string; urlPath?: string;
  createdBy?: string; createdDate?: string;
  updatedBy?: string; updatedDate?: string;
  columns?: Array<{ name: string; type: string }>;
  interfaces?: string[];
}
export interface ObserveDataset {
  meta:   DatasetMeta;
  config: DatasetConfig;
  state:  DatasetState;
}

export interface ObserveMonitor {
  id:          string | number;
  name:        string;
  description?: string;
  disabled?:   boolean;
  ruleKind?:   string;
  definition?: unknown;
  actionRules?: unknown;
  monitorVersion?: number;
}

export interface ObserveAlert {
  id:        string;
  level?:    string;
  status?:   string;
  start?:    string;
  end?:      string;
  muted?:    boolean;
  monitor?:  { id: string | number; label?: string };
  context?:  Record<string, string>;
}

export interface ObserveReferenceTable {
  id:          string;
  label?:      string;
  description?: string;
  createdBy?:  string;
  createdAt?:  string;
  updatedAt?:  string;
  rowCount?:   number;
  schema?:     unknown;
}

export interface ObserveServiceAccount {
  id:       string;
  name?:    string;
  label?:   string;
  comment?: string;
  disabled?: boolean;
  createdAt?: string;
}

export interface OpalQueryStage {
  stageID:  string;
  pipeline: string;
  input:    Array<{ inputName: string; datasetId?: string; datasetPath?: string; stageId?: string }>;
}
export interface OpalQueryRequest {
  query: { outputStage?: string; stages: OpalQueryStage[] };
  rowCount?: string;
}
export type OpalRow = Record<string, unknown>;

export class ObserveClient {
  private creds: Credentials;
  private baseUrl: string;

  constructor(creds: Credentials) {
    this.creds = creds;
    this.baseUrl = getBaseUrl(creds);
  }

  // ── HTTP helpers ────────────────────────────────────────────────────────

  private request<T>(method: string, urlPath: string, body?: unknown, accept = 'application/json'): Promise<T> {
    return new Promise((resolve, reject) => {
      const fullUrl = new URL(urlPath, this.baseUrl);
      const isHttps = fullUrl.protocol === 'https:';
      const bodyStr = body ? JSON.stringify(body) : undefined;

      const hdrs: Record<string, string> = {
        'Content-Type':  'application/json',
        'Accept':        accept,
        'Authorization': getAuthHeader(this.creds),
      };
      if (bodyStr) { hdrs['Content-Length'] = Buffer.byteLength(bodyStr).toString(); }

      const transport = isHttps ? https : http;
      const req = transport.request(
        {
          hostname: fullUrl.hostname,
          port:     fullUrl.port || (isHttps ? 443 : 80),
          path:     fullUrl.pathname + fullUrl.search,
          method,
          headers:  hdrs,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end',  () => {
            const raw = Buffer.concat(chunks).toString('utf8');
            const status = res.statusCode ?? 0;
            if (status >= 400) {
              reject(new Error(`HTTP ${status}: ${raw.substring(0, 300)}`));
              return;
            }
            try   { resolve(JSON.parse(raw) as T); }
            catch { resolve(raw as unknown as T); }
          });
        }
      );
      req.on('error', reject);
      if (bodyStr) { req.write(bodyStr); }
      req.end();
    });
  }

  private requestRaw(method: string, urlPath: string, body?: unknown, accept = 'application/x-ndjson'): Promise<string> {
    return new Promise((resolve, reject) => {
      const fullUrl = new URL(urlPath, this.baseUrl);
      const isHttps = fullUrl.protocol === 'https:';
      const bodyStr = body ? JSON.stringify(body) : undefined;

      const hdrs: Record<string, string> = {
        'Content-Type':  'application/json',
        'Accept':        accept,
        'Authorization': getAuthHeader(this.creds),
      };
      if (bodyStr) { hdrs['Content-Length'] = Buffer.byteLength(bodyStr).toString(); }

      const transport = isHttps ? https : http;
      const req = transport.request(
        {
          hostname: fullUrl.hostname,
          port:     fullUrl.port || (isHttps ? 443 : 80),
          path:     fullUrl.pathname + fullUrl.search,
          method,
          headers:  hdrs,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end',  () => {
            const raw = Buffer.concat(chunks).toString('utf8');
            const status = res.statusCode ?? 0;
            if (status >= 400) { reject(new Error(`HTTP ${status}: ${raw.substring(0, 300)}`)); return; }
            resolve(raw);
          });
        }
      );
      req.on('error', reject);
      if (bodyStr) { req.write(bodyStr); }
      req.end();
    });
  }

  // ── Auth ────────────────────────────────────────────────────────────────

  async login(email: string, password: string): Promise<string> {
    // POST /v1/login  →  { ok: true, access_key: "..." }
    const resp = await this.request<{ ok: boolean; access_key: string }>(
      'POST', '/v1/login',
      { user_email: email, user_password: password, tokenName: 'vscode-observe' }
    );
    if (!resp.ok || !resp.access_key) {
      throw new Error('Login failed — check your credentials');
    }
    return resp.access_key;
  }

  // ── Account info ────────────────────────────────────────────────────────

  getAccountInfo() {
    return Promise.resolve({
      customerId: this.creds.customerId,
      domain:     this.creds.domain,
      userEmail:  this.creds.userEmail,
      baseUrl:    this.baseUrl,
    });
  }

  // ── Datasets  (GET /v1/dataset) ─────────────────────────────────────────

  async listDatasets(): Promise<ObserveDataset[]> {
    const resp = await this.request<{ ok: boolean; data: ObserveDataset[] }>('GET', '/v1/dataset');
    return resp.data ?? [];
  }

  async getDataset(id: string): Promise<ObserveDataset | null> {
    const resp = await this.request<{ ok: boolean; data: ObserveDataset }>('GET', `/v1/dataset/${id}`);
    return resp.data ?? null;
  }

  // ── Monitors  (GET /v1/monitors) ────────────────────────────────────────

  async listMonitors(): Promise<ObserveMonitor[]> {
    // Returns a raw array, not wrapped in { data: [...] }
    const resp = await this.request<ObserveMonitor[] | { data?: ObserveMonitor[] }>('GET', '/v1/monitors');
    if (Array.isArray(resp)) { return resp; }
    return (resp as { data?: ObserveMonitor[] }).data ?? [];
  }

  async getMonitor(id: string | number): Promise<ObserveMonitor | null> {
    const resp = await this.request<ObserveMonitor>('GET', `/v1/monitors/${id}`);
    return resp ?? null;
  }

  // ── Alerts  (GET /v1/alerts) ────────────────────────────────────────────

  async listAlerts(limit = 200): Promise<ObserveAlert[]> {
    const resp = await this.request<{ alerts?: ObserveAlert[]; data?: ObserveAlert[] }>(
      'GET', `/v1/alerts?limit=${limit}`
    );
    return resp.alerts ?? resp.data ?? (Array.isArray(resp) ? resp as ObserveAlert[] : []);
  }

  async getAlert(id: string): Promise<ObserveAlert | null> {
    const resp = await this.request<ObserveAlert | { data?: ObserveAlert }>('GET', `/v1/alerts/${id}`);
    if ((resp as { data?: ObserveAlert }).data) {
      return (resp as { data: ObserveAlert }).data;
    }
    return resp as ObserveAlert;
  }

  // ── Reference Tables  (GET /v1/referencetables) ─────────────────────────

  async listReferenceTables(): Promise<ObserveReferenceTable[]> {
    const resp = await this.request<{ referenceTables?: ObserveReferenceTable[]; data?: ObserveReferenceTable[] }>(
      'GET', '/v1/referencetables'
    );
    return resp.referenceTables ?? resp.data ?? (Array.isArray(resp) ? resp as ObserveReferenceTable[] : []);
  }

  async getReferenceTable(id: string): Promise<ObserveReferenceTable | null> {
    const resp = await this.request<ObserveReferenceTable>('GET', `/v1/referencetables/${id}`);
    return resp ?? null;
  }

  // ── Service Accounts  (GET /v1/service-accounts) ────────────────────────

  async listServiceAccounts(): Promise<ObserveServiceAccount[]> {
    const resp = await this.request<{ serviceAccounts?: ObserveServiceAccount[]; data?: ObserveServiceAccount[] }>(
      'GET', '/v1/service-accounts'
    );
    return resp.serviceAccounts ?? resp.data ?? (Array.isArray(resp) ? resp as ObserveServiceAccount[] : []);
  }

  async getServiceAccount(id: string): Promise<ObserveServiceAccount | null> {
    const resp = await this.request<ObserveServiceAccount>('GET', `/v1/service-accounts/${id}`);
    return resp ?? null;
  }

  // ── OPAL query  (POST /v1/meta/export/query) ────────────────────────────

  async runOpalQuery(
    request: OpalQueryRequest,
    interval?: string, startTime?: string, endTime?: string
  ): Promise<OpalRow[]> {
    const qs = new URLSearchParams();
    if (interval)  { qs.set('interval',  interval);  }
    if (startTime) { qs.set('startTime', startTime); }
    if (endTime)   { qs.set('endTime',   endTime);   }
    const path = `/v1/meta/export/query${qs.toString() ? '?' + qs.toString() : ''}`;
    const raw  = await this.requestRaw('POST', path, request);
    if (!raw.trim()) { return []; }
    return raw.trim().split('\n').map(line => {
      try   { return JSON.parse(line) as OpalRow; }
      catch { return { _raw: line } as OpalRow; }
    });
  }
}
