import asyncio
import json
import logging
import os
import signal
from dataclasses import asdict
from datetime import date
from urllib.parse import urlsplit

import httpx
from franklinwh.client import (
    AccountLockedException,
    Client,
    InvalidCredentialsException,
    TokenFetcher,
)
from temporalio import activity
from temporalio.client import Client as TemporalClient
from temporalio.exceptions import ApplicationError
from temporalio.worker import Worker

TASK_QUEUE = "franklinwh"
REQUIRED_ENV = ("FRANKLINWH_EMAIL", "FRANKLINWH_PASSWORD", "FRANKLINWH_GATEWAY_ID")
LOGIN_PATH = "/hes-gateway/terminal/initialize/appUserOrInstallerLogin"

# These loggers print the login token or the gateway ID below WARNING.
for name in ("franklinwh", "httpx", "httpcore", "hpack"):
    logging.getLogger(name).setLevel(logging.WARNING)


def login_error(reason: str) -> ApplicationError:
    return ApplicationError(
        f"FranklinWH login failed: {reason}",
        type="FranklinWHLoginError",
        non_retryable=True,
    )


def request_error(path: str, reason: str) -> ApplicationError:
    return ApplicationError(
        f"FranklinWH request to {path} failed: {reason}", type="FranklinWHRequestError"
    )


class HistoryClient(Client):
    """Raises on the error replies that the library parses as an empty day."""

    def __init__(self, email: str, password: str, gateway: str) -> None:
        super().__init__(TokenFetcher(email, password), gateway)
        self.last_result: dict = {}

    # The library's exceptions carry the server's message or the request URL, so none is chained.
    async def refresh_token(self) -> None:
        try:
            await super().refresh_token()
        except InvalidCredentialsException:
            raise login_error("invalid credentials") from None
        except AccountLockedException:
            raise login_error("account locked") from None
        except httpx.HTTPStatusError as error:
            status = error.response.status_code
            if status in (401, 403):
                raise login_error(f"HTTP {status}") from None
            raise request_error(LOGIN_PATH, f"HTTP {status}") from None
        except httpx.HTTPError as error:
            raise request_error(LOGIN_PATH, type(error).__name__) from None
        except (ValueError, KeyError, TypeError):
            raise request_error(LOGIN_PATH, "unexpected reply") from None

    async def _get(self, url: str, params: dict | None = None) -> dict:
        path = urlsplit(url).path
        query = {**(params or {}), "gatewayId": self.gateway, "lang": "en_US"}
        if not self.token:
            await self.refresh_token()
        response = await self._send(url, path, query)
        if self._refused(response, path):
            await self.refresh_token()
            response = await self._send(url, path, query)
            if self._refused(response, path):
                raise login_error(f"{path} refused a new token")
        if response.status_code != 200:
            raise request_error(path, f"HTTP {response.status_code}")

        body = self._body(response, path)
        if body.get("code") != 200:
            raise request_error(path, f"code {body.get('code')}")
        result = body.get("result") or {}
        if not isinstance(result, dict):
            raise request_error(path, "unexpected result")
        self.last_result = result
        return body

    async def _send(self, url: str, path: str, query: dict) -> httpx.Response:
        try:
            return await self.session.get(
                url, params=query, headers={"loginToken": self.token}, timeout=30
            )
        except httpx.HTTPError as error:
            raise request_error(path, type(error).__name__) from None

    def _refused(self, response: httpx.Response, path: str) -> bool:
        if response.status_code in (401, 403):
            return True
        return response.status_code == 200 and self._body(response, path).get("code") == 401

    def _body(self, response: httpx.Response, path: str) -> dict:
        private = (self.gateway, self.fetcher.username, self.token)
        try:
            body = json.loads(
                response.content,
                object_hook=lambda o: {k: v for k, v in o.items() if str(v) not in private},
            )
        except ValueError:
            raise request_error(path, "reply is not JSON") from None
        if not isinstance(body, dict):
            raise request_error(path, "unexpected reply")
        return body


def parse_day(request: dict) -> str:
    day = request.get("date")
    try:
        if date.fromisoformat(day).isoformat() == day:
            return day
    except (TypeError, ValueError):
        pass
    raise ApplicationError(
        "date must be a valid YYYY-MM-DD date", type="InvalidDateError", non_retryable=True
    )


def has_energy(result: dict) -> bool:
    return any(
        value is not None
        for key, values in result.items()
        if key.startswith("kwh") and isinstance(values, list)
        for value in values
    )


class FranklinWHActivities:
    def __init__(self, client: HistoryClient) -> None:
        self.client = client

    @activity.defn(name="fetch_franklinwh_power_samples")
    async def power_samples(self, request: dict) -> dict:
        day = parse_day(request)
        power = await self.client.get_power_by_day(day)
        return {
            "date": day,
            "samples": [asdict(sample) for sample in power.samples],
            "raw": self.client.last_result,
        }

    @activity.defn(name="fetch_franklinwh_daily_totals")
    async def daily_totals(self, request: dict) -> dict:
        day = parse_day(request)
        totals = await self.client.get_electric_daily(day)
        raw = self.client.last_result
        return {"date": day, "totals": asdict(totals) if has_energy(raw) else None, "raw": raw}


def read_credentials() -> tuple[str, ...]:
    missing = [name for name in REQUIRED_ENV if not os.environ.get(name)]
    if missing:
        raise SystemExit(f"Missing environment variables: {', '.join(missing)}")
    if not os.environ["FRANKLINWH_PASSWORD"].isascii():
        raise SystemExit("FRANKLINWH_PASSWORD must contain only ASCII characters")
    return tuple(os.environ[name] for name in REQUIRED_ENV)


async def main() -> None:
    logging.basicConfig(level=logging.INFO)
    activities = FranklinWHActivities(HistoryClient(*read_credentials()))
    temporal = await TemporalClient.connect(
        os.environ.get("TEMPORAL_ADDRESS") or "localhost:7233",
        namespace=os.environ.get("TEMPORAL_NAMESPACE") or "default",
    )
    stop = asyncio.Event()
    for signum in (signal.SIGINT, signal.SIGTERM):
        asyncio.get_running_loop().add_signal_handler(signum, stop.set)
    async with Worker(
        temporal,
        task_queue=TASK_QUEUE,
        activities=[activities.power_samples, activities.daily_totals],
        # The shared client keeps one token and one last_result, so activities run one at a time.
        max_concurrent_activities=1,
    ):
        logging.info("Worker started on task queue %s", TASK_QUEUE)
        await stop.wait()
    logging.info("Worker stopped")


if __name__ == "__main__":
    asyncio.run(main())
