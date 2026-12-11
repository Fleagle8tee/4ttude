# 4TTUDE

Personal gym tracker (installable web app). Successor to IronLog. Version 0.1.0.

## What it does
Log sessions with previous performance shown per exercise, set types (warm-up / drop / failure), RPE and set notes, supersets, plate calculator. Routines with progression rules (rep ceiling + kg step). Charts of estimated 1RM, top weight and volume. Body tab: weight trend, measurements, photos. Trophies and levels. Data lives in IndexedDB on the phone; backup/import is a JSON file.

## Files
index.html, style.css, app.js (screens), logic.js (pure logic, tested), db.js (IndexedDB), sw.js (offline cache), manifest.json, icons.

## Test
node test.js [path-to-IronLog-backup.json]  (falls back to a made-up backup if none is found; put the real one in testdata\ironlog-backup.json)

## Run locally
node tools\serve.js  then open http://localhost:5173 (stop it afterwards)

## Install on a phone
Needs hosting over https (GitHub Pages). Then Chrome > menu > Install app. First run offers to import IronLog data stored on the same address (github.io), or use Settings > Import.

## Logs
No log file: errors show in the browser console only.

## Change log
- 0.1.0  First build: library, PRs from est. 1RM, set types, supersets, plates, routines with rules, charts, body tab, backup.
