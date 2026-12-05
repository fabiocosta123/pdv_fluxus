import { STORE_DEFAULTS } from "@/modules/settings/defaults";
import type { StoreSettings } from "@/modules/settings/types";

const KEY = "fluxus-store-settings";
const MAX_AGE_MS = 12 * 60 * 60 * 1000;

type StoredSettings = {
  savedAt: number;
  settings: StoreSettings;
};

function readable(value: unknown): value is StoreSettings {
  if (!value || typeof value !== "object") return false;
  const settings = value as StoreSettings;
  return typeof settings.tradeName === "string" && typeof settings.printWidth === "string";
}

export function readStoreSettings() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw) as StoredSettings;
    if (!readable(stored.settings) || Date.now() - stored.savedAt > MAX_AGE_MS) return null;
    return stored.settings;
  } catch {
    return null;
  }
}

export function rememberStoreSettings(settings: StoreSettings) {
  localStorage.setItem(KEY, JSON.stringify({ savedAt: Date.now(), settings }));
}

export async function loadStoreSettings() {
  const cached = readStoreSettings();
  if (cached) return cached;

  const response = await fetch("/api/settings");
  const data = await response.json().catch(() => null);
  if (!response.ok || !readable(data)) return null;
  rememberStoreSettings(data);
  return data;
}

export function fallbackStoreSettings() {
  return readStoreSettings() ?? STORE_DEFAULTS;
}
