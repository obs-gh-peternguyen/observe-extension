import { loadCredentials, Credentials } from './credentialStore';
import { ObserveClient } from '../api/observeClient';

// Thin helpers used by panels that need the current client.
// Auth state is now owned by SidebarProvider (login form is embedded in the sidebar).

export function getCredentials(): Credentials | null {
  return loadCredentials();
}

export function isLoggedIn(): boolean {
  return loadCredentials() !== null;
}

// Returns a fresh client from persisted credentials, or null if not logged in.
export function getClient(): ObserveClient | null {
  const creds = loadCredentials();
  if (!creds) { return null; }
  return new ObserveClient(creds);
}
