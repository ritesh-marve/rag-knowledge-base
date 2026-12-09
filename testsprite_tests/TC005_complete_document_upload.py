import os
import uuid
from urllib.parse import quote

import requests


def test_complete_document_upload():
    base_url = os.getenv("BASE_URL", "http://localhost:3000").rstrip("/")
    owner_token = os.getenv("OWNER_TOKEN")
    other_workspace_token = os.getenv("OTHER_WORKSPACE_OWNER_TOKEN")

    if not owner_token:
        raise RuntimeError("Set OWNER_TOKEN to a valid owner Clerk JWT.")

    owner_headers = {
        "Authorization": f"Bearer {owner_token}",
        "Content-Type": "application/json",
    }

    document_ids = []

    def assert_error(response, expected_status, expected_code):
        assert response.status_code == expected_status, (
            f"Expected HTTP {expected_status}, received {response.status_code}: "
            f"{response.text}"
        )
        body = response.json()
        assert body.get("error", {}).get("code") == expected_code, body

    def create_upload_intent():
        content = b"%PDF-1.4\n% test document\n%%EOF\n"
        response = requests.post(
            f"{base_url}/api/v1/documents/upload-intents",
            headers=owner_headers,
            json={
                "filename": f"tc005-{uuid.uuid4().hex}.pdf",
                "contentType": "application/pdf",
                "sizeBytes": len(content),
            },
            timeout=30,
        )
        assert response.status_code == 201, (
            f"Failed to create upload intent: {response.status_code} {response.text}"
        )
        body = response.json()
        document_id = body.get("documentId")
        assert document_id, body
        document_ids.append(document_id)
        return document_id, body, content

    def upload_object(upload_details, content):
        upload_url = (
            upload_details.get("signedUrl")
            or upload_details.get("url")
            or upload_details.get("signedURL")
        )

        if upload_url:
            if upload_url.startswith("/"):
                storage_base = os.getenv("SUPABASE_URL", base_url).rstrip("/")
                upload_url = f"{storage_base}{upload_url}"
        else:
            storage_base = os.getenv("SUPABASE_URL")
            bucket = upload_details.get("bucket")
            path = upload_details.get("path")
            token = upload_details.get("token")
            if not all((storage_base, bucket, path, token)):
                raise RuntimeError(
                    "Upload intent did not provide a signed URL. Set SUPABASE_URL "
                    "and ensure the response includes bucket, path, and token."
                )
            upload_url = (
                f"{storage_base.rstrip('/')}/storage/v1/object/upload/sign/"
                f"{quote(str(bucket), safe='')}/{quote(str(path), safe='/')}"
            )
            upload_url = f"{upload_url}?token={quote(str(token), safe='')}"

        response = requests.put(
            upload_url,
            data=content,
            headers={
                "Content-Type": "application/pdf",
                "x-upsert": "false",
            },
            timeout=30,
        )
        assert response.status_code in (200, 201), (
            f"Failed to upload object to storage: {response.status_code} "
            f"{response.text}"
        )

    try:
        confirmed_id, confirmed_intent, content = create_upload_intent()
        assert confirmed_intent.get("status") in ("pending", "pending_upload"), (
            confirmed_intent
        )
        upload_details = confirmed_intent.get("upload")
        assert isinstance(upload_details, dict), confirmed_intent
        upload_object(upload_details, content)

        complete_response = requests.post(
            f"{base_url}/api/v1/documents/{confirmed_id}/complete",
            headers=owner_headers,
            timeout=30,
        )
        assert complete_response.status_code == 202, (
            f"Expected HTTP 202, received {complete_response.status_code}: "
            f"{complete_response.text}"
        )
        complete_body = complete_response.json()
        assert complete_body.get("documentId") == confirmed_id, complete_body
        assert complete_body.get("status") == "queued", complete_body

        malformed_response = requests.post(
            f"{base_url}/api/v1/documents/not-a-valid-document-id/complete",
            headers=owner_headers,
            timeout=30,
        )
        assert_error(malformed_response, 400, "VALIDATION_ERROR")

        missing_id = str(uuid.uuid4())
        missing_response = requests.post(
            f"{base_url}/api/v1/documents/{missing_id}/complete",
            headers=owner_headers,
            timeout=30,
        )
        assert_error(missing_response, 404, "DOCUMENT_NOT_FOUND")

        if other_workspace_token:
            inaccessible_response = requests.post(
                f"{base_url}/api/v1/documents/{confirmed_id}/complete",
                headers={
                    "Authorization": f"Bearer {other_workspace_token}",
                    "Content-Type": "application/json",
                },
                timeout=30,
            )
            assert_error(inaccessible_response, 404, "DOCUMENT_NOT_FOUND")

        unconfirmed_id, _, _ = create_upload_intent()
        unconfirmed_response = requests.post(
            f"{base_url}/api/v1/documents/{unconfirmed_id}/complete",
            headers=owner_headers,
            timeout=30,
        )
        assert_error(unconfirmed_response, 409, "UPLOAD_NOT_CONFIRMED")

    finally:
        for document_id in document_ids:
            try:
                requests.delete(
                    f"{base_url}/api/v1/documents/{document_id}",
                    headers=owner_headers,
                    timeout=30,
                )
            except requests.RequestException:
                pass


if __name__ == "__main__":
    test_complete_document_upload()