import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bmr, calorieGoal, macroGrams, entryNutrients, unitsFor, dayTotals, weightTrend } from '../src/nutrition.js';

const profile = { sex: 'male', age: 35, heightCm: 180, weightKg: 90, activity: 'light', ratePerWeekKg: -0.5 };

test('bmr follows Mifflin-St Jeor for both sexes', () => {
  // 10*90 + 6.25*180 - 5*35 = 1850, then +5 (male) or -161 (female)
  assert.equal(bmr(profile), 1855);
  assert.equal(bmr({ ...profile, sex: 'female' }), 1689);
});

test('calorie goal subtracts the weekly deficit from daily burn', () => {
  const goal = calorieGoal(profile);
  assert.equal(goal.tdee, 2551); // 1855 * 1.375
  assert.equal(goal.kcal, 2000); // 2550.6 - (0.5 * 7700 / 7 = 550) = 2000.6, to the nearest 10
  assert.equal(goal.floored, false);
});

test('calorie goal never drops below the safety floor', () => {
  const goal = calorieGoal({ ...profile, sex: 'female', weightKg: 50, heightCm: 150, activity: 'sedentary', ratePerWeekKg: -1 });
  assert.equal(goal.kcal, 1200);
  assert.equal(goal.floored, true);
});

test('macro grams come from calorie percentages', () => {
  assert.deepEqual(macroGrams({ kcal: 2000, proteinPct: 30, carbsPct: 40, fatPct: 30 }), { p: 150, c: 200, f: 67 });
});

const cereal = { per100g: { kcal: 380, p: 10, c: 70, f: 5 }, perServing: null, serving: { label: '1 bowl (40 g)', grams: 40 } };

test('a food logs by grams or by serving', () => {
  assert.deepEqual(unitsFor(cereal), ['serving', 'g']);
  assert.deepEqual(entryNutrients(cereal, 60, 'g'), { kcal: 228, p: 6, c: 42, f: 3 });
  assert.deepEqual(entryNutrients(cereal, 1.5, 'serving'), { kcal: 228, p: 6, c: 42, f: 3 });
});

test('a per-serving food without a gram weight logs by serving only', () => {
  const bar = { per100g: null, perServing: { kcal: 200, p: 20, c: 15, f: 7 }, serving: null };
  assert.deepEqual(unitsFor(bar), ['serving']);
  assert.equal(entryNutrients(bar, 100, 'g'), null);
  assert.deepEqual(entryNutrients(bar, 2, 'serving'), { kcal: 400, p: 40, c: 30, f: 14 });
});

test('zero or missing amounts log nothing', () => {
  assert.equal(entryNutrients(cereal, 0, 'g'), null);
  assert.equal(entryNutrients(cereal, Number.NaN, 'g'), null);
});

test('day totals add every meal', () => {
  const day = {
    breakfast: [{ kcal: 300, p: 10, c: 40, f: 8 }],
    lunch: [{ kcal: 500, p: 30, c: 50, f: 15 }],
    dinner: [],
    snacks: [{ kcal: 120.4, p: 1.04, c: 20, f: 3 }],
  };
  assert.deepEqual(dayTotals(day), { kcal: 920, p: 41, c: 110, f: 26 });
});

test('weight trend smooths daily swings in date order', () => {
  const trend = weightTrend({ '2026-11-03': 89, '2026-11-01': 90, '2026-11-02': 91 });
  assert.deepEqual(trend.map((t) => t.date), ['2026-11-01', '2026-11-02', '2026-11-03']);
  assert.equal(trend[0].trend, 90);
  assert.equal(trend[1].trend, 90.1);
  assert.equal(trend[2].trend, 89.99);
});
