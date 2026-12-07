// out23: tiny localStorage JSON helpers for phone community layout (favourites, pins, read marks, last community).
export const readLS = (key, fallback) => { try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; } };
export const writeLS = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };
