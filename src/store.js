// All data lives in this device's localStorage. Nothing is sent anywhere.
import { MEALS } from './nutrition.js';
import { isDateKey } from './dates.js';

export const STORAGE_KEY = 'calorie-tracker:v1';
const MAX_RECENT = 40;

export function emptyState() {
  return { version: 1, profile: null, goals: null, days: {}, foods: {}, recent: [], weights: {} };
}

export function emptyDay() {
  return Object.fromEntries(MEALS.map((m) => [m.id, []]));
}

export function newId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// Accept a parsed object and return a well-formed state, or throw if it isn't this app's data.
export function validateState(data) {
  if (!isObject(data) || data.version !== 1 || !isObject(data.days) || !isObject(data.weights)) {
    throw new Error("This file isn't a calorie tracker backup.");
  }
  const state = { ...emptyState(), ...data };
  state.foods = isObject(state.foods) ? state.foods : {};
  state.recent = Array.isArray(state.recent) ? state.recent.filter((id) => typeof id === 'string') : [];
  for (const key of Object.keys(state.days)) {
    if (!isDateKey(key) || !isObject(state.days[key])) {
      delete state.days[key];
      continue;
    }
    state.days[key] = { ...emptyDay(), ...state.days[key] };
  }
  for (const [key, kg] of Object.entries(state.weights)) {
    if (!isDateKey(key) || !(typeof kg === 'number' && kg > 0)) delete state.weights[key];
  }
  return state;
}

export function load(storage = globalThis.localStorage) {
  const raw = storage?.getItem(STORAGE_KEY);
  if (!raw) return emptyState();
  try {
    return validateState(JSON.parse(raw));
  } catch {
    // Keep the unreadable copy rather than overwrite it silently.
    storage.setItem(`${STORAGE_KEY}:unreadable:${Date.now()}`, raw);
    return emptyState();
  }
}

export function save(state, storage = globalThis.localStorage) {
  storage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function getDay(state, dateKey) {
  return state.days[dateKey] ?? emptyDay();
}

function ensureDay(state, dateKey) {
  state.days[dateKey] ??= emptyDay();
  return state.days[dateKey];
}

export function rememberFood(state, food) {
  state.foods[food.id] = food;
}

function touchRecent(state, foodId) {
  state.recent = [foodId, ...state.recent.filter((id) => id !== foodId)].slice(0, MAX_RECENT);
}

export function addEntry(state, dateKey, meal, entry) {
  ensureDay(state, dateKey)[meal].push(entry);
  if (entry.foodId) touchRecent(state, entry.foodId);
}

export function replaceEntry(state, dateKey, meal, entryId, entry) {
  const list = ensureDay(state, dateKey)[meal];
  const i = list.findIndex((e) => e.id === entryId);
  if (i === -1) return false;
  list[i] = entry;
  return true;
}

export function findEntry(state, dateKey, meal, entryId) {
  return getDay(state, dateKey)[meal]?.find((e) => e.id === entryId) ?? null;
}

export function removeEntry(state, dateKey, meal, entryId) {
  const day = ensureDay(state, dateKey);
  day[meal] = day[meal].filter((e) => e.id !== entryId);
}

// Copy one meal's entries from one day to another; returns how many were copied.
export function copyMeal(state, fromKey, toKey, meal) {
  const source = getDay(state, fromKey)[meal] ?? [];
  const target = ensureDay(state, toKey)[meal];
  for (const entry of source) target.push({ ...entry, id: newId() });
  return source.length;
}

export function recentFoods(state) {
  return state.recent.map((id) => state.foods[id]).filter(Boolean);
}

export function findFoodByBarcode(state, barcode) {
  return Object.values(state.foods).find((f) => f.barcode && f.barcode === barcode) ?? null;
}

export function setWeight(state, dateKey, kg) {
  if (kg > 0) state.weights[dateKey] = kg;
  else delete state.weights[dateKey];
}

export function exportBackup(state, now = new Date()) {
  return JSON.stringify({ ...state, exportedAt: now.toISOString() }, null, 2);
}

export function importBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("This file isn't a calorie tracker backup.");
  }
  const { exportedAt, ...rest } = data ?? {};
  return validateState(rest);
}
