// Pure nutrition maths. No browser APIs here, so it runs under `node --test`.

export const MEALS = [
  { id: 'breakfast', label: 'Breakfast' },
  { id: 'lunch', label: 'Lunch' },
  { id: 'dinner', label: 'Dinner' },
  { id: 'snacks', label: 'Snacks' },
];

export const ACTIVITY = {
  sedentary: { label: 'Mostly sitting', factor: 1.2 },
  light: { label: 'Light exercise 1–3 days a week', factor: 1.375 },
  moderate: { label: 'Exercise 3–5 days a week', factor: 1.55 },
  very: { label: 'Hard exercise 6–7 days a week', factor: 1.725 },
};

// Weekly weight change options in kg (negative = lose).
export const RATES = [
  { value: -1, label: 'Lose 1 kg a week' },
  { value: -0.75, label: 'Lose 0.75 kg a week' },
  { value: -0.5, label: 'Lose 0.5 kg a week' },
  { value: -0.25, label: 'Lose 0.25 kg a week' },
  { value: 0, label: 'Stay the same' },
  { value: 0.25, label: 'Gain 0.25 kg a week' },
  { value: 0.5, label: 'Gain 0.5 kg a week' },
];

export const MACRO_PRESETS = [
  { id: 'balanced', label: 'Balanced', proteinPct: 30, carbsPct: 40, fatPct: 30 },
  { id: 'protein', label: 'Higher protein', proteinPct: 40, carbsPct: 30, fatPct: 30 },
  { id: 'lowcarb', label: 'Lower carb', proteinPct: 35, carbsPct: 25, fatPct: 40 },
];

export const KCAL_PER_KG = 7700; // Approximate energy in 1 kg of body fat.
export const KJ_PER_KCAL = 4.184;
const MIN_KCAL = { male: 1500, female: 1200 }; // Common safety floor for self-set goals.

// Mifflin-St Jeor resting energy estimate, kcal/day.
export function bmr({ sex, age, heightCm, weightKg }) {
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  return sex === 'male' ? base + 5 : base - 161;
}

export function calorieGoal(profile) {
  const activity = ACTIVITY[profile.activity] ?? ACTIVITY.sedentary;
  const tdee = bmr(profile) * activity.factor;
  const raw = tdee + (profile.ratePerWeekKg * KCAL_PER_KG) / 7;
  const floor = MIN_KCAL[profile.sex] ?? MIN_KCAL.female;
  const rounded = Math.round(raw / 10) * 10;
  return { tdee: Math.round(tdee), kcal: Math.max(floor, rounded), floored: rounded < floor, floor };
}

export function macroGrams({ kcal, proteinPct, carbsPct, fatPct }) {
  return {
    p: Math.round((kcal * proteinPct) / 100 / 4),
    c: Math.round((kcal * carbsPct) / 100 / 4),
    f: Math.round((kcal * fatPct) / 100 / 9),
  };
}

function scale(n, factor) {
  return { kcal: n.kcal * factor, p: n.p * factor, c: n.c * factor, f: n.f * factor };
}

function round(n) {
  return {
    kcal: Math.round(n.kcal),
    p: Math.round(n.p * 10) / 10,
    c: Math.round(n.c * 10) / 10,
    f: Math.round(n.f * 10) / 10,
  };
}

export function per100g(food) {
  if (food.per100g) return food.per100g;
  if (food.perServing && food.serving?.grams > 0) return scale(food.perServing, 100 / food.serving.grams);
  return null;
}

export function perServing(food) {
  if (food.perServing) return food.perServing;
  if (food.per100g && food.serving?.grams > 0) return scale(food.per100g, food.serving.grams / 100);
  return null;
}

// Which amount units a food can be logged in, preferred first.
export function unitsFor(food) {
  const units = [];
  if (perServing(food)) units.push('serving');
  if (per100g(food)) units.push('g');
  return units;
}

export function entryNutrients(food, amount, unit) {
  if (!(amount > 0)) return null;
  if (unit === 'g') {
    const base = per100g(food);
    return base ? round(scale(base, amount / 100)) : null;
  }
  if (unit === 'serving') {
    const base = perServing(food);
    return base ? round(scale(base, amount)) : null;
  }
  return null;
}

export function sumNutrients(items) {
  const total = items.reduce(
    (acc, n) => ({ kcal: acc.kcal + (n.kcal || 0), p: acc.p + (n.p || 0), c: acc.c + (n.c || 0), f: acc.f + (n.f || 0) }),
    { kcal: 0, p: 0, c: 0, f: 0 },
  );
  return round(total);
}

export function dayTotals(day) {
  return sumNutrients(MEALS.flatMap((m) => day?.[m.id] ?? []));
}

// Smoothed weight trend (exponential moving average), so daily water swings don't hide the direction.
export function weightTrend(weights, alpha = 0.1) {
  const points = Object.entries(weights)
    .filter(([, kg]) => kg > 0)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  let trend = null;
  return points.map(([date, kg]) => {
    trend = trend === null ? kg : trend + alpha * (kg - trend);
    return { date, kg, trend: Math.round(trend * 100) / 100 };
  });
}
