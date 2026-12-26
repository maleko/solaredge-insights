# Home Energy Insights

Just a fun analysis of how much you have saved from installing a SolarEdge PV system and a FranklinWH battery.

# What you need

- Node 24 or later
- The [Temporal CLI](https://github.com/temporalio/cli/#installation)
- Your SolarEdge login as the owner of the site, and the site ID from https://monitoring.solaredge.com
- Electric Rates - Get them from your bill
- Only for a FranklinWH battery: [uv](https://docs.astral.sh/uv/) and your FranklinWH app login

The application is an [AdonisJS](https://adonisjs.com) application in `solaredge-insights-server/`. Readings, rates and bills are stored in one SQLite file. Run every command below from `solaredge-insights-server/`, unless it says otherwise.

# Setup

```bash
npm install
cp .env.example .env
node ace generate:key
```

Set these values in `.env`:

| Variable | Value |
|---|---|
| `SITE_ID` | Your SolarEdge site |
| `SOLAREDGE_CLIENT_ID`, `SOLAREDGE_CLIENT_SECRET` | From your SolarEdge application, see [below](#connecting-to-solaredge) |
| `SITE_TIMEZONE` | The [time zone](https://en.wikipedia.org/wiki/List_of_tz_database_time_zones) of the site, for example `Australia/Melbourne` |
| `DB_PATH` | The SQLite file. A relative path starts at the application root |
| `FRANKLINWH_*` | Only for a FranklinWH battery. Keep the password in single quotes |

The application checks the variables when it starts and names one that is missing. Then create the database. It is safe to run this again:

```bash
node ace migration:run
```

## Connecting to SolarEdge

SolarEdge gives the owner of a site access through OAuth. The old API keys stopped working when Monitoring API V1 was retired on 3 November 2026.

1. Sign in at https://developer.solaredge.com with your SolarEdge login and complete the developer profile. The free tier is enough.
2. Create an application with the Monitoring API, **Site Access**, the scopes `SITE_DATA` and `DEVICE_DATA`, the origin URL `http://localhost:8080` and the redirect URI `http://localhost:8080/oauth/callback`.
3. Put the client ID and the client secret in `.env`.
4. Run this command, open the address that it prints in a browser on the same computer, and approve the access:

```bash
node ace solaredge:connect
```

The tokens are stored in the SQLite file, encrypted with `APP_KEY`, and renewed when a run needs them. The sign-in expires after 14 days without a run that requests readings. Connect again when a run says so. Run only one `npm start` worker at a time, because each renewal makes the previous token invalid.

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
- For hours that apply only to some days, add `"days": "weekdays"` or `"days": "weekends"` to the entry. Weekdays are Monday to Friday, public holidays included. An entry past midnight applies to each hour by the calendar day of that hour.
- When a plan has more than three prices, or a feed-in price that changes during the day, add `"costInDollars"` or `"feedInCostInDollars"` to an entry. That price replaces the price of the rate for the hours of the entry.
- The hours are local clock time. If the times on your bill are standard time all year, use a separate rate for the daylight saving months, with the hours one later.

It doesn't handle rates with usage blocks. A run fails with a message when a day has no matching rate.

# Execution

Temporal runs locally. Use `--db-filename`, otherwise the workflow history is lost when the server stops.

1. `temporal server start-dev --db-filename temporal.db` to start the Temporal server
2. `npm start` to start the worker, or `npm run start.watch` to restart it when the code changes
3. In another shell, start a run:

```bash
npm run workflow -- --start 2026-10-01 --end 2026-11-30
```

The result looks like this:

```json
{"startDate":"2026-10-01","endDate":"2026-11-30","feedInCost":170.63,"selfConsumptionCost":481.79,"totalCostSavings":652.42,"batteryDays":0,"daysWithoutReadings":[]}
```

`daysWithoutReadings` lists the days with no feed-in or no self-consumption readings. The totals do not include their missing readings. `batteryDays` is the number of days that were priced with the [battery readings](#savings-with-a-battery).

Add `--refresh` to request days that are already stored. To see the current totals of a run, use its start date or its workflow ID:

```bash
npm run query -- 2026-10-01
```

The `status` in the reply is `COMPLETED` when the totals are final. With any other status they cover only the months that are done.

The Temporal UI at http://localhost:8233 shows each run, and any activity that failed or is retrying.

## Dashboard

`npm run serve` starts the application. Open http://localhost:3333 to see where the electricity of your home came from, where your solar energy went, what you saved, and how that relates to your bills. Select a bar to go from a year to a month, a day and its hours.

Set `SYSTEM_COST_IN_DOLLARS` in `.env` to what you paid for the panels and the battery, after rebates, to see an estimated break-even date. The estimate continues the average saving of the last 365 days. It includes the estimated savings below, but not price changes, wear of the battery or the other days without readings.

### Estimated savings

Some days have daily totals but no readings by the hour. FranklinWH can refuse the 5-minute readings of old days, and SolarEdge deletes hourly readings after one year. The dashboard estimates the savings of such a day: it keeps the measured totals and spreads them over the hours like the ten most similar days that have readings, with a preference for the same season.

A day before the battery is compared with the other days before the battery. If its plan has free hours, it is compared with the battery days that have free hours, calculated as if there were no battery, because a home uses energy differently when it is free. Run `node ace solaredge:pull --totals` to get the totals of SolarEdge.

The savings at the top of the page include the estimates and say how much of the total is estimated. A card of their own shows the estimates and their accuracy. For the accuracy, the dashboard uses the same method on the measured days that have the same electric rates, without the 15 days before and after each one, and compares the result with the real savings.

The dashboard shows the readings that are stored. It names the days that have no readings or no rate, because the energy totals do not include them. FranklinWH does not say where each kWh went, so on a battery day the home is assumed to take solar energy first, then the battery, then the grid. The total saving does not depend on this.

### Importing bills

```bash
cp data/bills.example.json data/bills.json
node ace bills:import data/bills.json
```

`data/bills.json` is git-ignored. An import replaces all the stored bills. `amountInDollars` is the charge for the period with the feed-in credit subtracted, and is negative for a net credit. It is not the balance of the account. Use `null` for a value that the bill does not state. Both days of the period are included, and bills must not overlap.

## HTTP API

`npm run serve` (`node ace serve --hmr`) starts the API on http://localhost:3333. The worker must also be running for `/runs`. The API has no authentication, so keep `HOST` on `localhost`.

```bash
curl -X POST localhost:3333/runs -H 'Content-Type: application/json' -d '{"startDate":"2026-10-01","endDate":"2026-11-30"}'
```

This returns the workflow ID. `GET /runs/<workflow ID>` returns the current totals and the `status` of the run.

`GET /insights` returns the data of the dashboard for all the stored readings. Add `?period=2022`, `?period=2022-03` or `?period=2022-03-14` for a year, a month or a day.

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

FranklinWH has only the daily totals for some days, mostly the first months after an installation. The run stores the totals, continues, and lists these days in `daysWithoutSamples`. They are not priced with the FranklinWH data, because the price of energy depends on the hour.

## Zappi car charger

Set `MYENERGI_HUB_SERIAL` and `MYENERGI_API_KEY` in `.env`, restart the worker, then pull the history:

```bash
node ace zappi:pull --start 2023-01-25 --end 2026-11-30
```

It stores the energy into the car, and the grid and solar energy that the Zappi measured, for each hour. The reply with the values of each minute is stored too. myenergi has no official API for owners, so this uses the [community notes](https://github.com/twonk/MyEnergi-App-Api). A day that is already stored is not requested again.

The dashboard shows what the car charging cost, and what the same energy would cost at the price at 18:00 of the same day. Grid energy costs the price of its hour. Energy from the panels or the battery costs the feed-in credit that it did not earn. The car takes the grid energy of an hour first, because without the car that energy would not be bought. This saving answers a different question from the solar and battery savings and overlaps with them, so it is not part of the total.

To compare the charging with a petrol car, copy `data/petrol.example.json` to `data/petrol.json`, set `PETROL_FILE=data/petrol.json` in `.env` and restart the dashboard. The file has the consumption of both cars and the petrol price of each month in dollars per litre. A month without a price uses the last earlier one. The consumption of the electric car must include the losses of charging, as the official (WLTP) value does, because the Zappi measures the energy before those losses. The comparison covers the energy only, not servicing, and only charging at home.

## Keeping the readings

SolarEdge keeps hourly data for one year, so pull the readings regularly. On macOS, `scripts/daily.sh` starts the services that are not running, pulls the days that are missing from both sources, and writes a copy of the database to `~/Energy-Readings-Backup` (or `BACKUP_DIR`), one file for each month. The copy has no SolarEdge sign-in. Run the script once a day, for example with launchd. It shows a notification when a step fails. When the computer was asleep, launchd runs the script after it wakes, and the script pulls every day that was missed: SolarEdge for up to one year, FranklinWH from the last complete day, and older FranklinWH gaps for 30 days.

`node ace solaredge:pull --start 2026-11-01 --end 2026-11-30` pulls the SolarEdge readings only. It needs no rate. With `--totals` it pulls the energy of each day instead. SolarEdge keeps those totals for the life of the site, and one month takes two requests.

A later reply never replaces a stored SolarEdge value with an empty one, or the FranklinWH samples of a day with fewer samples.

## Savings with a battery

A day with complete battery readings is priced with the FranklinWH data only. Every other day is priced with the SolarEdge readings only. No energy is counted twice, because the two sources are never mixed in one day.

For each hour of a battery day:

    saving = (home use - grid import) x price of the hour + grid export x feed-in price

So solar energy that charges the battery saves nothing until the battery returns it, at the price of that hour. Energy that charges the battery from the grid is a cost at the price of the hour in which it charges. Energy from a generator or a car is not a saving, so it is subtracted from the home use.

An example with peak 0.30, shoulder 0.20, off-peak 0.10 and feed-in 0.05:

| Time | What happens | Saving |
|---|---|---|
| 12:00, shoulder | The panels send 2 kWh to the home, 5 kWh to the battery and 3 kWh to the grid | 2 x 0.20 + 3 x 0.05 = 0.55 |
| 18:00, peak | The battery sends 5 kWh to the home | 5 x 0.30 = 1.50 |
| 02:00, off-peak | The home uses 1 kWh from the grid | (1 - 1) x 0.10 = 0 |
| 03:00, off-peak | The battery charges 4 kWh from the grid | (0 - 4) x 0.10 = -0.40 |

FranklinWH reports the power every 5 minutes as an instant value in kW, and the energy of each day in kWh. The power values give the shape of the day, and the daily energy gives the amount.

# How readings are retrieved

- Hourly feed-in is the exported energy of the SolarEdge meters. Self-consumption is the production of the site minus that export. The site needs a SolarEdge meter at the grid connection.
- **SolarEdge keeps hourly data for one year only.** A run cannot retrieve an older day, and lists it in `daysWithoutReadings` unless it is stored. Run it at least once a year to keep your history.
- One request covers 24 hours, so each day takes two requests. The free tier has 2,000 a month and 10 a minute. A full year takes about 730 requests and more than an hour, because the run waits when SolarEdge asks for it.
- A run makes no request for days that are already stored. A day is requested again until it has been retrieved at least two days later with no missing hours, because an inverter can upload its readings late. A gap that is still there after 14 days is accepted. Use `--refresh` when readings changed after that.

The limits are from the SolarEdge documents: [Site Meter Telemetry](https://api-docs.solaredge.com/docs/basic-monitoring-api/gnpjkjq2e43cg-site-meter-telemetry), [Site Energy](https://api-docs.solaredge.com/docs/basic-monitoring-api/jauqhott7zjpo-site-energy), [Tiers and Rate Limits](https://api-docs.solaredge.com/docs/developer-platform/pwh8p4k2wtajh-tiers-and-rate-limits) and [Homeowner Guide](https://api-docs.solaredge.com/docs/developer-platform/df8kx5j4z9vi0-homeowner-and-self-access-guide).

# Development

```bash
npm test                # unit and functional tests; needs no network and no Temporal
npm run test.workflows  # workflow tests; starts a temporary Temporal server with the Temporal CLI
npm run lint
npm run build
```
