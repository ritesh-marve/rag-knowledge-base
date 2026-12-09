import requests


BASE_URL = "http://localhost:3000"


def test_health_endpoint_process_status():
    try:
        response = requests.get(f"{BASE_URL}/health", timeout=30)
    except requests.RequestException as exc:
        raise AssertionError(f"GET /health request failed: {exc}") from exc

    assert response.status_code == 200, (
        f"Expected HTTP 200, got {response.status_code}: {response.text}"
    )

    try:
        body = response.json()
    except ValueError as exc:
        raise AssertionError("GET /health did not return valid JSON") from exc

    assert isinstance(body, dict), "Expected the health response to be a JSON object"
    assert body.get("status") == "ok", (
        f"Expected successful status 'ok', got {body.get('status')!r}"
    )
    assert isinstance(body.get("service"), str) and body["service"].strip(), (
        f"Expected a non-empty service name, got {body.get('service')!r}"
    )


if __name__ == "__main__":
    test_health_endpoint_process_status()