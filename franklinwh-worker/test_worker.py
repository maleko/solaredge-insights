import asyncio
import hashlib
import json
import traceback

import httpx
import pytest
from franklinwh.client import HttpClientFactory
from temporalio.exceptions import ApplicationError

from worker import FranklinWHActivities, HistoryClient, read_credentials

EMAIL = "fake@example.test"
PASSWORD = "fake-password"
GATEWAY = "FAKE-GATEWAY"
TOKEN = "fake-token"
DAY = {"date": "2026-11-03"}
SECRETS = (EMAIL, PASSWORD, GATEWAY, TOKEN, hashlib.md5(PASSWORD.encode()).hexdigest())

LOGIN_OK = httpx.Response(200, json={"code": 200, "result": {"token": TOKEN}})
POWER = {
    "gatewayId": GATEWAY,
    "deviceTimeArray": ["2026-11-03 08:55:00", "2026-11-03 09:00:00"],
    "powerSolarHomeArray": [0.5, 1.5],
    "socArray": [98.0, 99.0],
}
TOTALS = {"deviceTimeArray": ["2026-11-03"], "kwhSuArray": [20.979], "kwhLoadArray": [42.461]}


def reply(result):
    return httpx.Response(200, json={"code": 200, "result": result})


@pytest.fixture
def activities(monkeypatch):
    def build(*replies, login=LOGIN_OK):
        remaining = list(replies)

        def handler(request):
            if request.url.path.endswith("appUserOrInstallerLogin"):
                return login
            answer = remaining.pop(0)
            if isinstance(answer, Exception):
                raise answer
            return answer

        monkeypatch.setattr(
            HttpClientFactory,
            "factory",
            lambda: httpx.AsyncClient(transport=httpx.MockTransport(handler)),
        )
        return FranklinWHActivities(HistoryClient(EMAIL, PASSWORD, GATEWAY))

    return build


def failure(call):
    with pytest.raises(ApplicationError) as caught:
        asyncio.run(call)
    return caught.value


def test_short_day_keeps_every_sample(activities):
    result = asyncio.run(activities(reply(POWER)).power_samples(DAY))
    assert [s["solar"] for s in result["samples"]] == [0.5, 1.5]


def test_totals_are_parsed(activities):
    result = asyncio.run(activities(reply(TOTALS)).daily_totals(DAY))
    assert (result["totals"]["solar"], result["totals"]["home"]) == (20.979, 42.461)


@pytest.mark.parametrize("empty", [None, {}, {"kwhSuArray": []}, {"kwhSuArray": [None]}])
def test_totals_are_null_without_energy(activities, empty):
    result = asyncio.run(activities(reply(empty)).daily_totals(DAY))
    assert result["totals"] is None


def test_result_is_json_serialisable(activities):
    result = asyncio.run(activities(reply(POWER)).power_samples(DAY))
    assert json.loads(json.dumps(result)) == result


def test_result_has_no_secret(activities):
    result = asyncio.run(activities(reply(POWER)).power_samples(DAY))
    assert not [s for s in SECRETS if s in json.dumps(result)]


def test_expired_token_is_renewed(activities):
    worker = activities(httpx.Response(200, json={"code": 401}), reply(POWER))
    assert len(asyncio.run(worker.power_samples(DAY))["samples"]) == 2


LOGIN_FAILURES = {
    "invalid credentials": httpx.Response(200, json={"code": 401, "message": EMAIL}),
    "locked account": httpx.Response(200, json={"code": 400, "message": EMAIL}),
    "http 403": httpx.Response(403),
}


@pytest.mark.parametrize("login", LOGIN_FAILURES.values(), ids=LOGIN_FAILURES)
def test_login_failure_is_non_retryable(activities, login):
    error = failure(activities(login=login).power_samples(DAY))
    assert (error.type, error.non_retryable) == ("FranklinWHLoginError", True)


@pytest.mark.parametrize(
    "refusal", [httpx.Response(401), httpx.Response(200, json={"code": 401})], ids=["http", "json"]
)
def test_refusal_after_new_login_is_non_retryable(activities, refusal):
    error = failure(activities(refusal, refusal).daily_totals(DAY))
    assert (error.type, error.non_retryable) == ("FranklinWHLoginError", True)


REQUEST_FAILURES = {
    "http 503": httpx.Response(503),
    "http 429": httpx.Response(429),
    "error code": httpx.Response(200, json={"code": 500, "message": GATEWAY, "result": None}),
    "not json": httpx.Response(200, text="<html>"),
    "network": httpx.ConnectError(GATEWAY),
}


@pytest.mark.parametrize("answer", REQUEST_FAILURES.values(), ids=REQUEST_FAILURES)
def test_request_failure_is_retryable(activities, answer):
    error = failure(activities(answer).daily_totals(DAY))
    assert (error.type, error.non_retryable) == ("FranklinWHRequestError", False)


def test_login_503_is_retryable(activities):
    error = failure(activities(login=httpx.Response(503)).power_samples(DAY))
    assert error.non_retryable is False


@pytest.mark.parametrize("answer", REQUEST_FAILURES.values(), ids=REQUEST_FAILURES)
def test_request_error_has_no_secret(activities, answer):
    text = "".join(traceback.format_exception(failure(activities(answer).power_samples(DAY))))
    assert not [s for s in SECRETS if s in text]


@pytest.mark.parametrize("login", LOGIN_FAILURES.values(), ids=LOGIN_FAILURES)
def test_login_error_has_no_secret(activities, login):
    text = "".join(traceback.format_exception(failure(activities(login=login).power_samples(DAY))))
    assert not [s for s in SECRETS if s in text]


@pytest.mark.parametrize("day", [None, "", "2026-02-30", "20261103", "2026-1-3"])
def test_malformed_date_is_non_retryable(activities, day):
    assert failure(activities().power_samples({"date": day})).non_retryable is True


def test_missing_variables_are_named(monkeypatch):
    monkeypatch.setenv("FRANKLINWH_EMAIL", EMAIL)
    monkeypatch.delenv("FRANKLINWH_PASSWORD", raising=False)
    monkeypatch.delenv("FRANKLINWH_GATEWAY_ID", raising=False)
    with pytest.raises(SystemExit, match="FRANKLINWH_PASSWORD, FRANKLINWH_GATEWAY_ID$"):
        read_credentials()


def test_non_ascii_password_is_not_printed(monkeypatch):
    monkeypatch.setenv("FRANKLINWH_EMAIL", EMAIL)
    monkeypatch.setenv("FRANKLINWH_PASSWORD", "fäke")
    monkeypatch.setenv("FRANKLINWH_GATEWAY_ID", GATEWAY)
    with pytest.raises(SystemExit) as caught:
        read_credentials()
    assert "fäke" not in str(caught.value)


def test_missing_total_is_null(activities):
    result = asyncio.run(activities(reply({"kwhSuArray": [20.9], "kwhLoadArray": [None]})).daily_totals(DAY))
    assert result["totals"]["home"] is None


def test_zero_total_stays_zero(activities):
    result = asyncio.run(activities(reply({"kwhSuArray": [20.9], "kwhGenArray": [0.0]})).daily_totals(DAY))
    assert result["totals"]["generator"] == 0.0


def test_missing_sample_value_is_null(activities):
    result = asyncio.run(activities(reply({**POWER, "socArray": [None, 99.0]})).power_samples(DAY))
    assert [s["battery_soc"] for s in result["samples"]] == [None, 99.0]


@pytest.mark.parametrize("body", [{"code": 10009, "result": None}, {"code": 200, "result": {"token": None}}, {}])
def test_login_reply_without_token_is_non_retryable(activities, body):
    error = failure(activities(login=httpx.Response(200, json=body)).power_samples(DAY))
    assert error.non_retryable


def test_login_reply_that_is_not_json_is_retryable(activities):
    error = failure(activities(login=httpx.Response(200, text="<html>")).power_samples(DAY))
    assert not error.non_retryable
