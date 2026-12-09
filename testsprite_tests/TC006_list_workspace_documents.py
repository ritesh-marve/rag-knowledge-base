import os

import requests


def test_list_workspace_documents():
    base_url = os.getenv("BASE_URL", "http://localhost:3000").rstrip("/")
    endpoint = f"{base_url}/api/v1/documents"
    timeout = 30

    valid_token = os.getenv("VALID_TOKEN")
    workspace_id = os.getenv("ACTIVE_ORGANIZATION_ID")
    no_org_token = os.getenv("NO_ACTIVE_ORG_TOKEN")
    insufficient_access_token = os.getenv("INSUFFICIENT_WORKSPACE_ACCESS_TOKEN")

    assert valid_token, "Set VALID_TOKEN to a valid Clerk token with an active organization"
    assert workspace_id, "Set ACTIVE_ORGANIZATION_ID to the organization ID in VALID_TOKEN"
    assert no_org_token, "Set NO_ACTIVE_ORG_TOKEN to a valid Clerk token without an active organization"
    assert insufficient_access_token, "Set INSUFFICIENT_WORKSPACE_ACCESS_TOKEN to a valid token without workspace access"

    def assert_auth_error(response, expected_status):
        assert response.status_code == expected_status, (
            f"Expected HTTP {expected_status}, got {response.status_code}: {response.text}"
        )
        body = response.json()
        assert isinstance(body, dict) and isinstance(body.get("error"), dict)
        expected_code = "UNAUTHENTICATED" if expected_status == 401 else "FORBIDDEN"
        assert body["error"].get("code") == expected_code
        assert body["error"].get("requestId")

    try:
        response = requests.get(
            endpoint,
            headers={"Authorization": f"Bearer {valid_token}", "Accept": "application/json"},
            timeout=timeout,
        )
        assert response.status_code == 200, (
            f"Expected HTTP 200, got {response.status_code}: {response.text}"
        )
        body = response.json()
        assert isinstance(body, dict)
        documents = body.get("documents")
        assert isinstance(documents, list)

        for document in documents:
            assert isinstance(document, dict)
            status = document.get("status")
            if status is not None:
                assert str(status).lower() not in {"deleting", "deleted", "inactive"}

            workspace_fields = ("workspaceId", "organizationId", "orgId")
            document_workspace = next(
                (document[field] for field in workspace_fields if field in document),
                None,
            )
            assert document_workspace is not None, (
                f"Document does not identify its workspace: {document}"
            )
            assert str(document_workspace) == str(workspace_id), (
                f"Document belongs to {document_workspace}, not workspace {workspace_id}"
            )

        response = requests.get(endpoint, headers={"Accept": "application/json"}, timeout=timeout)
        assert_auth_error(response, 401)

        response = requests.get(
            endpoint,
            headers={"Authorization": "Bearer invalid-token", "Accept": "application/json"},
            timeout=timeout,
        )
        assert_auth_error(response, 401)

        response = requests.get(
            endpoint,
            headers={"Authorization": f"Bearer {no_org_token}", "Accept": "application/json"},
            timeout=timeout,
        )
        assert_auth_error(response, 403)

        response = requests.get(
            endpoint,
            headers={
                "Authorization": f"Bearer {insufficient_access_token}",
                "Accept": "application/json",
            },
            timeout=timeout,
        )
        assert_auth_error(response, 403)
    except requests.RequestException as exc:
        raise AssertionError(f"Request to {endpoint} failed: {exc}") from exc


if __name__ == "__main__":
    test_list_workspace_documents()