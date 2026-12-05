import { AsyncLocalStorage } from "async_hooks";

const storage = new AsyncLocalStorage<{ refresh?: string }>();

export function runWithSessionRefresh<T>(fn: () => Promise<T>) {
  return storage.run({}, fn);
}

export function proposeSessionRefresh(token: string) {
  const store = storage.getStore();
  if (store) store.refresh = token;
}

export function takeSessionRefresh() {
  return storage.getStore()?.refresh;
}
