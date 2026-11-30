import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyState, load, save, addEntry, removeEntry, replaceEntry, copyMeal, recentFoods, rememberFood,
  findFoodByBarcode, setWeight, exportBackup, importBackup, getDay, STORAGE_KEY,
} from '../src/store.js';

function memoryStorage() {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), keys: () => [...data.keys()] };
}

const food = { id: 'off:1', source: 'off', barcode: '1', name: 'Oats', per100g: { kcal: 380, p: 13, c: 60, f: 7 } };
const entry = (id) => ({ id, foodId: 'off:1', name: 'Oats', amount: 40, unit: 'g', kcal: 152, p: 5.2, c: 24, f: 2.8 });

test('saves and loads the same data', () => {
  const storage = memoryStorage();
  const state = emptyState();
  rememberFood(state, food);
  addEntry(state, '2026-11-30', 'breakfast', entry('a'));
  save(state, storage);
  assert.deepEqual(load(storage), state);
});

test('an unreadable save is kept aside, not overwritten', () => {
  const storage = memoryStorage();
  storage.setItem(STORAGE_KEY, '{broken');
  assert.deepEqual(load(storage), emptyState());
  assert.equal(storage.keys().filter((k) => k.includes(':unreadable:')).length, 1);
});

test('adding, editing and removing entries', () => {
  const state = emptyState();
  rememberFood(state, food);
  addEntry(state, '2026-11-30', 'lunch', entry('a'));
  addEntry(state, '2026-11-30', 'lunch', entry('b'));
  assert.equal(replaceEntry(state, '2026-11-30', 'lunch', 'a', { ...entry('a'), amount: 80 }), true);
  removeEntry(state, '2026-11-30', 'lunch', 'b');
  assert.deepEqual(getDay(state, '2026-11-30').lunch.map((e) => [e.id, e.amount]), [['a', 80]]);
  assert.deepEqual(recentFoods(state).map((f) => f.id), ['off:1']);
});

test('copying a meal makes new entries on the target day', () => {
  const state = emptyState();
  addEntry(state, '2026-11-29', 'dinner', entry('a'));
  assert.equal(copyMeal(state, '2026-11-29', '2026-11-30', 'dinner'), 1);
  const copied = getDay(state, '2026-11-30').dinner;
  assert.equal(copied.length, 1);
  assert.notEqual(copied[0].id, 'a');
  assert.equal(getDay(state, '2026-11-29').dinner.length, 1);
});

test('finds saved foods by barcode', () => {
  const state = emptyState();
  rememberFood(state, food);
  assert.equal(findFoodByBarcode(state, '1'), food);
  assert.equal(findFoodByBarcode(state, '2'), null);
});

test('weights can be set and cleared', () => {
  const state = emptyState();
  setWeight(state, '2026-11-30', 88.4);
  assert.equal(state.weights['2026-11-30'], 88.4);
  setWeight(state, '2026-11-30', null);
  assert.equal('2026-11-30' in state.weights, false);
});

test('backup round-trips and rejects other files', () => {
  const state = emptyState();
  addEntry(state, '2026-11-30', 'snacks', entry('a'));
  setWeight(state, '2026-11-30', 88);
  assert.deepEqual(importBackup(exportBackup(state)), state);
  assert.throws(() => importBackup('not json'), /isn't a calorie tracker backup/);
  assert.throws(() => importBackup('{"hello":1}'), /isn't a calorie tracker backup/);
  assert.throws(() => importBackup('null'), /isn't a calorie tracker backup/);
});

test('import drops malformed days and weights', () => {
  const text = JSON.stringify({ version: 1, days: { 'not-a-date': {}, '2026-11-30': { breakfast: [] } }, weights: { '2026-11-30': -5, '2026-11-29': 80 } });
  const state = importBackup(text);
  assert.deepEqual(Object.keys(state.days), ['2026-11-30']);
  assert.deepEqual(getDay(state, '2026-11-30').dinner, []);
  assert.deepEqual(state.weights, { '2026-11-29': 80 });
});
