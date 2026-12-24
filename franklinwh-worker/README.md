# FranklinWH worker

A Temporal activity worker that pulls FranklinWH battery history: 5-minute power samples and daily kWh totals. It polls the `franklinwh` task queue and only returns data; the TypeScript server calls the activities and stores the results.

FranklinWH has no official API for owners. The worker uses the unofficial [`franklinwh`](https://github.com/richo/franklinwh-python) library, pinned to a commit because the history methods are not in a PyPI release.

## Start the worker

Requires [uv](https://docs.astral.sh/uv/) and a running Temporal server.

| Variable | Value |
|---|---|
| `FRANKLINWH_EMAIL` | FranklinWH app email |
| `FRANKLINWH_PASSWORD` | FranklinWH app password (ASCII only) |
| `FRANKLINWH_GATEWAY_ID` | The SN under More → Site Address in the app |
| `TEMPORAL_ADDRESS` | Optional, default `localhost:7233` |
| `TEMPORAL_NAMESPACE` | Optional, default `default` |

Set the variables in `../solaredge-insights-server/.env`. Put the password in single quotes, because `uv` expands `$` and cuts the value at ` #` without them: `FRANKLINWH_PASSWORD='pa$$ #word'`. Then:

```sh
uv sync
uv run --env-file ../solaredge-insights-server/.env worker.py
```

## Run the tests

The tests make no network calls.

```sh
uv run pytest
```
