# Baseline — NBA Score Projections

Baseline is a mobile-first React/Vite/TypeScript site backed by a static JSON snapshot. GitHub Actions fetches the SofaScore NBA schedule and TeamRankings season/Last 3 efficiency and pace tables; GitHub Pages serves the resulting site. The browser only reads `./data/nba_data.json`. The bundled fixture is marked `fallback_demo` and is illustrative, not live NBA information.

## Local setup

Requirements: Node.js 22+, Python 3.10+, and pip.

```sh
npm install
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
npm run dev
```

Run the formula and data-pipeline tests:

```sh
npm test
python scripts/validate_data.py public/data/nba_data.json
```

Build the static site with `npm run build`; the deploy workflow publishes `dist/`.

## GitHub setup

Push this repository to GitHub. Under **Settings → Pages**, set **Build and deployment → Source** to **GitHub Actions**. The `deploy-pages.yml` workflow builds on pushes to `main` and can also be started manually.

The scheduled data workflow needs **Settings → Actions → General → Workflow permissions → Read and write permissions** (equivalent to `contents: write`). The workflow declares that permission and commits only a validated JSON snapshot. Enable repository Actions if they are disabled. `update-nba-data.yml` runs every four hours and can also be started from **Actions → Update NBA data → Run workflow**.

The scraper requests the previous, current, and next Europe/Istanbul dates. Provider failures or malformed tables keep the last valid team/game data, set a cached/demo source status, and expose provider errors in the site. Unmatched team names are logged and surfaced on matchup cards rather than assigned guessed statistics. The `SPORTS_API_KEY` GitHub secret is an optional extension point for a future authenticated provider adapter; the current adapters do not require it.

## Projections and local tools

Each split uses `((team OEff × team Poss) + (opponent DEff × team Poss)) / 2`. Efficiency values greater than 10 are divided by 100 first. The detail view can switch to each team's own pace or a blended game pace, blend season and recent projections, edit statistics in browser local storage, and import local backup data as CSV or pasted TeamRankings tables. The importer accepts CSV columns `team,split,oeff,deff,poss` (`split` is `2026` or `last3`) and pasted metric sections headed `OEff`, `DEff`, or `Poss`, each with tabular `Team`, `2026`, and `Last 3` columns.
