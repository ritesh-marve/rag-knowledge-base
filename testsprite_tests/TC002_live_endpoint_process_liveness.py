import requests


def test_live_endpoint_process_liveness():
    url = "http://localhost:3000/health/live"

    try:
        response = requests.get(url, timeout=30)
    except requests.RequestException as exc:
        raise AssertionError(f"Request to {url} failed: {exc}") from exc

    assert response.status_code == 200, (
        f"Expected HTTP 200, received {response.status_code}: {response.text}"
    )

    try:
        data = response.json()
    except ValueError as exc:
        raise AssertionError("Response did not contain valid JSON") from exc

    assert isinstance(data, dict), "Expected a JSON object response"
    assert data.get("status") == "ok", (
        f"Expected successful liveness status 'ok', received {data.get('status')!r}"
    )
    assert isinstance(data.get("service"), str) and data["service"].strip(), (
        "Expected a non-empty service name"
    )


if __name__ == "__main__":
    test_live_endpoint_process_liveness()