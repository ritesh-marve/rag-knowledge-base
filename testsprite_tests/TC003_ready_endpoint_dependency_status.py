import requests


def test_ready_endpoint_dependency_status():
    url = "http://localhost:3000/health/ready"

    try:
        response = requests.get(url, timeout=30)
    except requests.RequestException as exc:
        raise AssertionError(f"GET {url} failed: {exc}") from exc

    assert response.status_code in (200, 503), (
        f"Expected HTTP 200 or 503, got {response.status_code}: {response.text}"
    )

    try:
        body = response.json()
    except ValueError as exc:
        raise AssertionError("Readiness endpoint did not return valid JSON") from exc

    assert isinstance(body, dict), "Response body must be a JSON object"
    assert isinstance(body.get("status"), str) and body["status"], (
        "Response must include a non-empty status string"
    )

    checks = body.get("checks")
    assert isinstance(checks, dict), "Response must include a checks object"
    assert isinstance(checks.get("database"), str), (
        "checks.database must be a string"
    )
    assert isinstance(checks.get("redis"), str), "checks.redis must be a string"

    healthy_values = {"healthy", "ok", "up", "ready", "connected", "available"}
    unhealthy_values = {
        "unhealthy",
        "error",
        "down",
        "not_ready",
        "not-ready",
        "disconnected",
        "unavailable",
        "failed",
        "unreachable",
    }

    dependency_statuses = {
        "database": checks["database"].strip().lower(),
        "redis": checks["redis"].strip().lower(),
    }

    if response.status_code == 200:
        assert all(
            status in healthy_values for status in dependency_statuses.values()
        ), f"HTTP 200 requires healthy database and Redis checks: {checks}"
    else:
        assert any(
            status in unhealthy_values for status in dependency_statuses.values()
        ), f"HTTP 503 must identify an unhealthy dependency: {checks}"


if __name__ == "__main__":
    test_ready_endpoint_dependency_status()