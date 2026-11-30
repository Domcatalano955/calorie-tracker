// Open Food Facts client. Data © Open Food Facts contributors, ODbL.
// Barcode lookups use the v3 product API; text search uses search-a-licious
// (the v2 API has no free-text search). Both allow browser (CORS) requests.
import { KJ_PER_KCAL } from './nutrition.js';

const PRODUCT_URL = 'https://world.openfoodfacts.org/api/v3/product/';
const SEARCH_URL = 'https://search.openfoodfacts.org/search';
const FIELDS = 'code,product_name,product_name_en,brands,quantity,serving_size,serving_quantity,nutriments,countries_tags';

export class FoodDatabaseError extends Error {}

function num(value) {
  const n = typeof value === 'string' ? Number.parseFloat(value) : value;
  return Number.isFinite(n) ? n : null;
}

function firstBrand(brands) {
  const raw = Array.isArray(brands) ? brands[0] : typeof brands === 'string' ? brands.split(',')[0] : null;
  if (!raw) return '';
  const name = raw.replace(/^[a-z]{2}:/, '').replace(/-s\b/g, "'s").replace(/-/g, ' ').trim();
  // Search returns lower-case brand tags; make them look like names.
  return name === name.toLowerCase() ? name.replace(/(^|\s)\S/g, (c) => c.toUpperCase()) : name;
}

// Turn an Open Food Facts product into the app's food shape, or null when it has no energy value.
export function normalizeProduct(product, code = product?.code) {
  if (!product) return null;
  const n = product.nutriments ?? {};
  const kj = num(n['energy-kj_100g']) ?? num(n['energy_100g']);
  const kcal = num(n['energy-kcal_100g']) ?? (kj !== null ? kj / KJ_PER_KCAL : null);
  if (kcal === null) return null;
  const grams = num(product.serving_quantity);
  const servingLabel = typeof product.serving_size === 'string' && product.serving_size.trim() ? product.serving_size.trim() : null;
  const name = (product.product_name || product.product_name_en || '').trim() || 'Unnamed product';
  return {
    id: `off:${code}`,
    source: 'off',
    barcode: String(code),
    name,
    brand: firstBrand(product.brands),
    per100g: {
      kcal,
      p: num(n.proteins_100g) ?? 0,
      c: num(n.carbohydrates_100g) ?? 0,
      f: num(n.fat_100g) ?? 0,
    },
    perServing: null,
    serving: grams > 0 ? { label: servingLabel ?? `${grams} g`, grams } : null,
    australian: Array.isArray(product.countries_tags) && product.countries_tags.includes('en:australia'),
  };
}

function busyError(status) {
  if (status === 429 || status === 503) {
    return new FoodDatabaseError('The food database is busy. Wait a minute and try again.');
  }
  return new FoodDatabaseError(`The food database had a problem (error ${status}). Try again shortly.`);
}

async function request(url, fetchImpl) {
  try {
    return await fetchImpl(url, { headers: { Accept: 'application/json' } });
  } catch {
    throw new FoodDatabaseError("Couldn't reach the food database. Check your internet connection.");
  }
}

export async function lookupBarcode(code, fetchImpl = fetch) {
  const clean = String(code).replace(/\D/g, '');
  if (!clean) return { status: 'not_found' };
  const res = await request(`${PRODUCT_URL}${clean}.json?fields=${FIELDS}`, fetchImpl);
  if (res.status === 404) return { status: 'not_found', barcode: clean };
  if (!res.ok) throw busyError(res.status);
  const body = await res.json();
  if (!body.product) return { status: 'not_found', barcode: clean };
  const food = normalizeProduct(body.product, body.code ?? clean);
  if (!food) return { status: 'no_nutrition', barcode: clean, name: body.product.product_name || '' };
  return { status: 'found', food };
}

export async function searchFoods(query, fetchImpl = fetch) {
  const q = query.trim();
  if (!q) return [];
  const url = `${SEARCH_URL}?q=${encodeURIComponent(q)}&page_size=30&fields=${FIELDS}`;
  const res = await request(url, fetchImpl);
  if (!res.ok) throw busyError(res.status);
  const body = await res.json();
  const foods = (body.hits ?? []).map((hit) => normalizeProduct(hit, hit.code)).filter(Boolean);
  // Australian products first, otherwise keep the database's relevance order.
  return foods.map((food, i) => ({ food, i })).sort((a, b) => b.food.australian - a.food.australian || a.i - b.i).map((x) => x.food);
}
