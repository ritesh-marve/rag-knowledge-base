import os
import uuid

import requests


def test_create_document_upload_intent():
    base_url = os.getenv("API_BASE_URL", "http://localhost:3000").rstrip("/")
    url = f"{base_url}/api/v1/documents/upload-intents"
    owner_token = os.getenv("OWNER_TOKEN")
    member_token = os.getenv("MEMBER_TOKEN")
    assert owner_token, "Set OWNER_TOKEN to a valid workspace owner Clerk token."
    assert member_token, "Set MEMBER_TOKEN to a valid workspace member Clerk token."

    owner_headers = {
        "Authorization": f"Bearer {owner_token}",
        "Content-Type": "application/json",
    }
    member_headers = {
        "Authorization": f"Bearer {member_token}",
        "Content-Type": "application/json",
    }
    created_document_ids = []

    def assert_error(response, expected_status, expected_code):
        assert response.status_code == expected_status, (
            f"Expected HTTP {expected_status}, received {response.status_code}: "
            f"{response.text}"
        )
        body = response.json()
        assert body.get("error", {}).get("code") == expected_code, body

    try:
        valid_payload = {
            "filename": f"tc004-{uuid.uuid4().hex}.pdf",
            "contentType": "application/pdf",
            "sizeBytes": 1024,
        }
        response = requests.post(
            url, json=valid_payload, headers=owner_headers, timeout=30
        )
        assert response.status_code == 201, (
            f"Expected HTTP 201, received {response.status_code}: {response.text}"
        )
        body = response.json()
        document_id = body.get("documentId")
        assert isinstance(document_id, str) and document_id
        created_document_ids.append(document_id)
        assert body.get("status") in {"pending", "pending_upload"}
        upload = body.get("upload")
        assert isinstance(upload, dict)
        for field in ("bucket", "path", "token"):
            assert isinstance(upload.get(field), str) and upload[field]

        invalid_metadata_payload = {
            "filename": "",
            "contentType": "application/pdf",
            "sizeBytes": 0,
        }
        invalid_response = requests.post(
            url, json=invalid_metadata_payload, headers=owner_headers, timeout=30
        )
        assert_error(invalid_response, 400, "VALIDATION_ERROR")

        unsupported_type_payload = {
            "filename": f"tc004-{uuid.uuid4().hex}.jpg",
            "contentType": "image/jpeg",
            "sizeBytes": 1024,
        }
        unsupported_response = requests.post(
            url, json=unsupported_type_payload, headers=owner_headers, timeout=30
        )
        assert_error(unsupported_response, 400, "VALIDATION_ERROR")

        unauthenticated_response = requests.post(
            url, json=valid_payload, timeout=30
        )
        assert_error(unauthenticated_response, 401, "UNAUTHENTICATED")

        forbidden_response = requests.post(
            url,
            json={
                "filename": f"tc004-member-{uuid.uuid4().hex}.pdf",
                "contentType": "application/pdf",
                "sizeBytes": 1024,
            },
            headers=member_headers,
            timeout=30,
        )
        assert_error(forbidden_response, 403, "FORBIDDEN")

        quota_reached = False
        for _ in range(51):
            quota_payload = {
                "filename": f"tc004-quota-{uuid.uuid4().hex}.pdf",
                "contentType": "application/pdf",
                "sizeBytes": 1024,
            }
            quota_response = requests.post(
                url, json=quota_payload, headers=owner_headers, timeout=30
            )
            if quota_response.status_code == 409:
                assert_error(quota_response, 409, "DOCUMENT_LIMIT_REACHED")
                quota_reached = True
                break
            assert quota_response.status_code == 201, (
                f"Expected HTTP 201 or 409 while reaching quota, received "
                f"{quota_response.status_code}: {quota_response.text}"
            )
            quota_body = quota_response.json()
            quota_document_id = quota_body.get("documentId")
            assert isinstance(quota_document_id, str) and quota_document_id
            created_document_ids.append(quota_document_id)

        assert quota_reached, "Document quota was not reached after 51 upload intents."
    finally:
        for created_id in created_document_ids:
            try:
                requests.delete(
                    f"{base_url}/api/v1/documents/{created_id}",
                    headers=owner_headers,
                    timeout=30,
                )
            except requests.RequestException:
                pass


if __name__ == "__main__":
    test_create_document_upload_intent()