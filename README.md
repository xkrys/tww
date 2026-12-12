# [TWW] TheWickedWonders — Static Alliance Hub & Bear Trap Calculator

Zero-login, mobile-first static web application replacing the `KingShot-TWW-Tracker` spreadsheet for Kingdom #2406 (`[TWW]`).

## Project Structure

```text
tww-tracker/
├── index.html                   # 5-tab SPA (BT Calculator, Roster, Hive Map, BT Schedule, BT Records)
├── styles.css                   # Dark-mode responsive UI
├── app.js                       # Client-side state, sorting/filtering, hive grid, and Bear Trap math
├── data/
│   ├── roster.json              # Master member directory, stats, coordinates, and medians
│   ├── hive.json                # Hive grid offsets, landmarks (HQ, Traps, Banners), and assigned slots
│   ├── bt_schedule.json         # Weighted Bear Trap #1 & #2 timeslot scores
│   └── bt_records.json          # Historical BT#1 and BT#2 podiums and damage logs
├── scripts/
│   └── xlsx_to_json.py          # Converts KingShot-TWW-Tracker.xlsx -> data/*.json
└── .github/workflows/
    └── deploy.yml               # Automatic GitHub Pages deployment on push to main
```

## Updating Data

1. Export `KingShot-TWW-Tracker` as `.xlsx` (or update your pipeline to emit the JSON files directly).
2. Run:
   ```bash
   pip install openpyxl
   python scripts/xlsx_to_json.py KingShot-TWW-Tracker.xlsx
   ```
3. Commit and push `data/*.json` — GitHub Pages automatically redeploys in ~15 seconds.

## Hosting

- **GitHub Pages:** Push to a public GitHub repo (`main` branch); `.github/workflows/deploy.yml` publishes automatically.
- **Cloudflare Pages / Netlify:** Connect a private or public repo with build command empty and output directory `/`.
