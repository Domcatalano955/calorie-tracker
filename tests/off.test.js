import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProduct, lookupBarcode, searchFoods, FoodDatabaseError } from '../src/off.js';

const vegemite = {
  code: '9300650658417',
  product_name: 'Vegemite',
  brands: 'Kraft',
  serving_size: '5 g',
  serving_quantity: 5,
  countries_tags: ['en:australia'],
  nutriments: { 'energy-kcal_100g': 174.24, proteins_100g: 25.9, carbohydrates_100g: 11.1, fat_100g: 1 },
};

function fakeFetch(status, body) {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    return { status, ok: status >= 200 && status < 300, json: async () => body };
  };
  fn.calls = calls;
  return fn;
}

test('normalizes a product with a serving size', () => {
  const food = normalizeProduct(vegemite);
  assert.equal(food.id, 'off:9300650658417');
  assert.equal(food.brand, 'Kraft');
  assert.deepEqual(food.per100g, { kcal: 174.24, p: 25.9, c: 11.1, f: 1 });
  assert.deepEqual(food.serving, { label: '5 g', grams: 5 });
  assert.equal(food.australian, true);
});

test('falls back to kilojoules when kcal is missing', () => {
  const food = normalizeProduct({ code: '1', product_name: 'X', nutriments: { energy_100g: 418.4 } });
  assert.equal(Math.round(food.per100g.kcal), 100);
});

test('drops products with no energy value', () => {
  assert.equal(normalizeProduct({ code: '1', product_name: 'X', nutriments: {} }), null);
});

test('search brands arrive as tagged arrays', () => {
  assert.equal(normalizeProduct({ ...vegemite, brands: ['xx:arnott-s'] }).brand, "Arnott's");
  assert.equal(normalizeProduct({ ...vegemite, brands: ['sanitarium'] }).brand, 'Sanitarium');
  assert.equal(normalizeProduct({ ...vegemite, brands: ['xx:Mondelez International'] }).brand, 'Mondelez International');
});

test('barcode lookup reports found, missing and no-nutrition', async () => {
  const found = await lookupBarcode('9300650658417', fakeFetch(200, { code: '9300650658417', product: vegemite }));
  assert.equal(found.status, 'found');
  assert.equal(found.food.name, 'Vegemite');

  const missing = await lookupBarcode('0000000000017', fakeFetch(404, {}));
  assert.equal(missing.status, 'not_found');

  const bare = await lookupBarcode('123', fakeFetch(200, { code: '123', product: { product_name: 'Mystery', nutriments: {} } }));
  assert.deepEqual(bare, { status: 'no_nutrition', barcode: '123', name: 'Mystery' });
});

test('rate limiting becomes a friendly error', async () => {
  await assert.rejects(lookupBarcode('123', fakeFetch(429, {})), FoodDatabaseError);
  await assert.rejects(searchFoods('milk', fakeFetch(503, {})), /busy/);
});

test('search puts Australian products first and drops ones without energy', async () => {
  const hits = [
    { code: '1', product_name: 'Milk UK', countries_tags: ['en:united-kingdom'], nutriments: { 'energy-kcal_100g': 64 } },
    { code: '2', product_name: 'No data', nutriments: {} },
    { code: '3', product_name: 'Milk AU', countries_tags: ['en:australia'], nutriments: { 'energy-kcal_100g': 66 } },
  ];
  const fetchImpl = fakeFetch(200, { hits });
  const foods = await searchFoods('milk', fetchImpl);
  assert.deepEqual(foods.map((f) => f.name), ['Milk AU', 'Milk UK']);
  assert.match(fetchImpl.calls[0], /^https:\/\/search\.openfoodfacts\.org\/search\?q=milk&/);
});
