# SolarEdge Insights

Just a fun analysis of how much you have saved from installing a SolarEdge PV system.

> **SolarEdge retired Monitoring API V1 on 3 November 2026.** This project uses V1, so SolarEdge now answers each request for readings with HTTP 410 and a run that needs new readings fails. Costs can still be calculated from readings that are already stored. Retrieving new readings needs a move to the V2 API, which uses a different sign-in. The FranklinWH readings are not affected.

# What you need

- Node 24 or later
- The [Temporal CLI](https://github.com/temporalio/cli/#installation)
- API Key and Site ID from https://monitoring.solaredge.com
- Electric Rates - Get them from your bill
- Only for a FranklinWH battery: [uv](https://docs.astral.sh/uv/) and your FranklinWH app login

The application is an [AdonisJS](https://adonisjs.com) API in `solaredge-insights-server/`. Readings and rates are stored in one SQLite file. Run every command below from `solaredge-insights-server/`, unless it says otherwise.

# Setup

```bash
npm install
cp .env.example .env
node ace generate:key
```

Set these values in `.env`:

| Variable | Value |
|---|---|
| `SITE_ID`, `API_KEY` | Your SolarEdge site and key |
| `SITE_TIMEZONE` | The [time zone](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones) of the site, for example `Australia/Melbourne` |
| `DB_PATH` | The SQLite file. A relative path starts at the application root |
| `FRANKLINWH_*` | Only for a FranklinWH battery. Keep the password in single quotes |

The application checks the variables when it starts and names one that is missing. Then create the database. It is safe to run this again:

```bash
node ace migration:run
```

## Importing rates

```bash
cp data/rates.example.json data/rates.json
node ace rates:import data/rates.json
```

`data/rates.json` is git-ignored. An import replaces all the stored rates. Each rate has a period, with both days included, and a price per band. Its `schedule` says which hours are in which band:

```json
"schedule": [
  { "band": "peak", "from": 15, "to": 22 },
  { "band": "shoulder", "from": 8, "to": 15 },
  { "band": "shoulder", "from": 22, "to": 23 },
  { "band": "offPeak", "from": 23, "to": 8 }
]
```

- The bands are `peak`, `shoulder` and `offPeak`.
- `from` is included and `to` is not: `15` to `22` is 15:00 to 21:59, in site-local time. A range can pass midnight.
- Every hour must be in exactly one band. An import rejects a gap, an overlap, and rate periods that overlap.
- For a flat rate, use one entry from `0` to `24`.

It doesn't handle rates with usage blocks. A run fails with a message when a day has no matching rate.

# Execution

Temporal runs locally. Use `--db-filename`, otherwise the workflow history is lost when the server stops.

1. `temporal server start-dev --db-filename temporal.db` to start the Temporal server
2. `npm start` to start the worker, or `npm run start.watch` to restart it when the code changes
3. In another shell, start a run:

```bash
npm run workflow -- --start 2019-08-19 --end 2019-12-31
```

The result looks like this:

```json
{"startDate":"2019-08-19","endDate":"2019-12-31","feedInCost":170.63,"selfConsumptionCost":481.79,"totalCostSavings":652.42,"daysWithoutReadings":[]}
```

`daysWithoutReadings` lists the days for which SolarEdge sent no feed-in or no self-consumption readings. The totals do not include their missing readings.

Add `--refresh` to request days that are already stored. To see the current totals of a run, use its start date or its workflow ID:

```bash
npm run query -- 2019-08-19
```

The `status` in the reply is `COMPLETED` when the totals are final. With any other status they cover only the months that are done.

The Temporal UI at http://localhost:8233 shows each run, and any activity that failed or is retrying.

## HTTP API

`npm run serve` (`node ace serve --hmr`) starts the API on http://localhost:3333. The worker must also be running. The API has no authentication, so keep `HOST` on `localhost`.

```bash
curl -X POST localhost:3333/runs -H 'Content-Type: application/json' -d '{"startDate":"2019-08-19","endDate":"2019-12-31"}'
```

This returns the workflow ID. `GET /runs/<workflow ID>` returns the current totals and the `status` of the run.

## FranklinWH battery readings

A Python activity worker in [`franklinwh-worker/`](franklinwh-worker/README.md) pulls the readings from the FranklinWH cloud, and the TypeScript worker stores them. With the Temporal server and `npm start` running, start the Python worker from `franklinwh-worker/`:

```bash
uv run --env-file ../solaredge-insights-server/.env worker.py
```

Then, from `solaredge-insights-server/`:

```bash
node ace franklinwh:pull --start 2026-11-01 --end 2026-11-30
```

A day that was pulled before it ended is incomplete until you pull it again: its `retrieved_on` in `franklin_days` is not later than its `day`.

The readings are stored only. They don't change the savings yet.

# How readings are retrieved

- SolarEdge allows 300 API requests a day, and one month per request at hourly resolution ([Monitoring API V1 document, "Site Energy – Detailed"](https://web.archive.org/web/20240320220740/https://knowledge-center.solaredge.com/sites/kc/files/se_monitoring_api.pdf)). A run makes one request per calendar month, so a full year takes 12.
- A run makes no request for days that are already stored. A day is requested again until it has been retrieved at least two days later with no missing hours, because an inverter can upload its readings late. Use `--refresh` when readings changed after that.

# Development

```bash
npm test                # unit and functional tests; needs no network and no Temporal
npm run test.workflows  # workflow tests; starts a temporary Temporal server with the Temporal CLI
npm run lint
npm run build
```

# Things to improve

- Move to SolarEdge Monitoring API V2
- Include the battery in the cost calculation
- Add a UI so it's prettier to convince your better half
