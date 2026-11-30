# Calorie Tracker

A personal calorie tracker that runs as a web app on your phone. Add it to your iPhone home screen and it opens full-screen like an app.

**Your diary never leaves your phone.** There is no account and no server. Everything is saved in the browser on your phone. Use **Goals → Save backup** now and then.

## Features

- **Diary**: daily calorie goal, food eaten and calories remaining. Protein, carbs and fat bars. Breakfast, lunch, dinner and snacks.
- **Add food**: search the free [Open Food Facts](https://world.openfoodfacts.org) database, scan a barcode with the camera, re-add recent foods, quick-add calories, or create your own foods. Log by grams or servings.
- **Copy yesterday's meal** in one tap.
- **Goals**: works out a daily calorie target (Mifflin-St Jeor formula) from your age, height, weight, activity and weekly weight goal, with adjustable protein/carbs/fat percentages.
- **Progress**: weight log with a chart (1 week to 1 year) and a smoothed trend line, plus the last 14 days of calories.
- Works offline once loaded (food search and barcode lookups need the internet).

## Put it on your iPhone

1. Open the app's address in **Safari**.
2. Tap **Share** → **Add to Home Screen** → **Add**.
3. Open it from the new home-screen icon. The first time you scan a barcode, allow camera access.

## Notes

- Food data comes from Open Food Facts, a crowd-sourced database (ODbL licence). Entries can be wrong, so check the label if a number looks off.
- Open Food Facts limits searches to about 10 a minute, so the app searches when you press **Search**, not as you type.
- Barcode scanning uses the browser's built-in detector where available, otherwise the bundled [barcode-detector](https://github.com/Sec-ant/barcode-detector) (MIT, ZXing). Its decoder file loads from the jsDelivr CDN the first time you scan.
- Calorie estimates are a guide, not medical advice.

## Development

No build step: plain HTML, CSS and JavaScript modules.

```sh
npm test        # runs the unit tests (Node 22+)
npm start       # serves the app at http://127.0.0.1:8765
```
