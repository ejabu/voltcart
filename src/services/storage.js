// Thin, safe wrapper around localStorage. All keys are namespaced so
// several apps on localhost:5173 don't read each other's data.
const PREFIX = 'voltcart:';

export function load(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Storage full or unavailable (private mode): the app still works in memory.
  }
}
