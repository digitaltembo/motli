/** Remembered settings; storage may be unavailable (private windows), which is fine */
export function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null) {
      return fallback;
    }
    const value = JSON.parse(raw);
    // settings objects keep defaults for fields added since they were saved
    return typeof fallback === "object" && fallback != null
      ? { ...fallback, ...value }
      : (value as T);
  } catch {
    return fallback;
  }
}

export function store(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // not remembered
  }
}
