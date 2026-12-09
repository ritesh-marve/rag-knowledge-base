import os
import uuid

import requests


def test_delete_workspace_document():
    base_url = os.getenv("API_BASE_URL", "http://localhost:3000").rstrip("/")
    owner_token = os.getenv("OWNER_TOKEN")
    member_token = os.getenv("MEMBER_TOKEN")

    assert owner_token, "Set OWNER_TOKEN to a valid workspace owner token"
    assert member_token, "Set MEMBER_TOKEN to a valid workspace member token"

    owner_headers = {
        "Authorization": f"Bearer {owner_token}",
        "Content-Type": "application/json",
    }
    member_headers = {
        "Authorization": f"Bearer {member_token}",
        "Content-Type": "application/json",
    }

    try:
        create_response = requests.post(
            f"{base_url}/api/v1/documents/upload-intents",
            headers=owner_headers,
            json={
                "filename": f"tc008-{uuid.uuid4().hex}.md",
                "contentType": "text/markdown",
                "sizeBytes": 128,
            },
            timeout=30,
        )
    except requests.RequestException as exc:
        raise AssertionError(f"Failed to create a document for the test: {exc}") from exc

    assert create_response.status_code == 201, (
        f"Expected upload intent creation to return 201, got "
        f"{create_response.status_code}: {create_response.text}"
    )
    created = create_response.json()
    document_id = created.get("documentId")
    assert document_id, f"Upload intent response did not contain documentId: {created}"

    owner_deleted = False
    try:
        malformed_response = requests.delete(
            f"{base_url}/api/v1/documents/not-a-valid-document-id",
            headers=owner_headers,
            timeout=30,
        )
        assert malformed_response.status_code == 400, (
            f"Expected malformed document ID to return 400, got "
            f"{malformed_response.status_code}: {malformed_response.text}"
        )
        malformed_body = malformed_response.json()
        assert malformed_body.get("error", {}).get("code") == "VALIDATION_ERROR", (
            f"Expected VALIDATION_ERROR for malformed ID, got: {malformed_body}"
        )

        missing_id = str(uuid.uuid4())
        missing_response = requests.delete(
            f"{base_url}/api/v1/documents/{missing_id}",
            headers=owner_headers,
            timeout=30,
        )
        assert missing_response.status_code == 404, (
            f"Expected nonexistent document to return 404, got "
            f"{missing_response.status_code}: {missing_response.text}"
        )
        missing_body = missing_response.json()
        assert missing_body.get("error", {}).get("code") == "DOCUMENT_NOT_FOUND", (
            f"Expected DOCUMENT_NOT_FOUND for nonexistent document, got: {missing_body}"
        )

        member_response = requests.delete(
            f"{base_url}/api/v1/documents/{document_id}",
            headers=member_headers,
            timeout=30,
        )
        assert member_response.status_code == 403, (
            f"Expected member deletion to return 403, got "
            f"{member_response.status_code}: {member_response.text}"
        )
        member_body = member_response.json()
        assert member_body.get("error", {}).get("code") == "FORBIDDEN", (
            f"Expected FORBIDDEN for member deletion, got: {member_body}"
        )

        delete_response = requests.delete(
            f"{base_url}/api/v1/documents/{document_id}",
            headers=owner_headers,
            timeout=30,
        )
        assert delete_response.status_code == 202, (
            f"Expected owner deletion to return 202, got "
            f"{delete_response.status_code}: {delete_response.text}"
        )
        delete_body = delete_response.json()
        assert delete_body.get("documentId") == document_id, (
            f"Expected response documentId {document_id}, got: {delete_body}"
        )
        assert delete_body.get("status") == "deleting", (
            f"Expected deleting status, got: {delete_body}"
        )
        owner_deleted = True
    finally:
        if not owner_deleted:
            try:
                cleanup_response = requests.delete(
                    f"{base_url}/api/v1/documents/{document_id}",
                    headers=owner_headers,
                    timeout=30,
                )
                assert cleanup_response.status_code in (202, 404), (
                    f"Cleanup failed with status {cleanup_response.status_code}: "
                    f"{cleanup_response.text}"
                )
            except requests.RequestException as exc:
                raise AssertionError(f"Failed to clean up test document: {exc}") from exc


if __name__ == "__main__":
    test_delete_workspace_document()