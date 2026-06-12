import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

export interface Credentials {
  customerId: string;
  domain: string;
  token: string;
  userEmail?: string;
}

const OBSERVE_DIR = path.join(os.homedir(), '.observe');
const CREDS_FILE = path.join(OBSERVE_DIR, 'credentials.json');

export function loadCredentials(): Credentials | null {
  try {
    if (!fs.existsSync(CREDS_FILE)) {
      return null;
    }
    const raw = fs.readFileSync(CREDS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Credentials;
    if (!parsed.customerId || !parsed.token) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveCredentials(creds: Credentials): void {
  if (!fs.existsSync(OBSERVE_DIR)) {
    fs.mkdirSync(OBSERVE_DIR, { recursive: true, mode: 0o700 });
  }
  const json = JSON.stringify(creds, null, 2);
  fs.writeFileSync(CREDS_FILE, json, { encoding: 'utf8', mode: 0o600 });
}

export function clearCredentials(): void {
  try {
    if (fs.existsSync(CREDS_FILE)) {
      fs.unlinkSync(CREDS_FILE);
    }
  } catch {
    // ignore
  }
}

export function getBaseUrl(creds: Credentials): string {
  return `https://${creds.customerId}.${creds.domain}`;
}

export function getAuthHeader(creds: Credentials): string {
  return `Bearer ${creds.customerId} ${creds.token}`;
}
