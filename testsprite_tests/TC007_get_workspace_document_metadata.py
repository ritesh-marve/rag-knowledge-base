import os
import uuid

import requests


def test_get_workspace_document_metadata():
    base_url = os.getenv("BASE_ENDPOINT", "http://localhost:3000").rstrip("/")
    owner_token = os.getenv("OWNER_TOKEN")
    cross_workspace_document_id = os.getenv("CROSS_WORKSPACE_DOCUMENT_ID")

    assert owner_token, "Set OWNER_TOKEN to a valid owner token for the workspace."
    assert cross_workspace_document_id, (
        "Set CROSS_WORKSPACE_DOCUMENT_ID to a document ID belonging to another workspace."
    )

    headers = {
        "Authorization": f"Bearer {owner_token}",
        "Accept": "application/json",
        "Content-Type": "application/json",
    }

    document_id = None

    try:
        create_response = requests.post(
            f"{base_url}/api/v1/documents/upload-intents",
            headers=headers,
            json={
                "filename": "metadata-test.md",
                "contentType": "text/markdown",
                "sizeBytes": 128,
            },
            timeout=30,
        )
        assert create_response.status_code == 201, (
            f"Upload intent creation failed: HTTP {create_response.status_code}: "
            f"{create_response.text}"
        )

        create_body = create_response.json()
        document_id = create_body.get("documentId")
        assert document_id, f"Upload intent response omitted documentId: {create_body}"
        assert create_body.get("status") in {"pending", "pending_upload"}, create_body
        upload = create_body.get("upload")
        assert isinstance(upload, dict), f"Upload details are missing: {create_body}"
        assert all(upload.get(key) for key in ("bucket", "path", "token")), (
            f"Signed upload details are incomplete: {upload}"
        )

        metadata_response = requests.get(
            f"{base_url}/api/v1/documents/{document_id}",
            headers=headers,
            timeout=30,
        )
        assert metadata_response.status_code == 200, (
            f"Expected HTTP 200 for document metadata, got "
            f"HTTP {metadata_response.status_code}: {metadata_response.text}"
        )

        metadata_body = metadata_response.json()
        document = metadata_body.get("document")
        assert isinstance(document, dict), (
            f"Expected a document object in response: {metadata_body}"
        )

        forbidden_keys = {
            "bucket",
            "content",
            "contenttext",
            "extractedcontent",
            "extractedtext",
            "filecontent",
            "objectkey",
            "objectpath",
            "path",
            "rawcontent",
            "rawtext",
            "signedurl",
            "storagekey",
            "storagepath",
            "text",
            "token",
            "upload",
            "uploadtoken",
            "url",
        }

        def check_safe_metadata(value, location="document"):
            if isinstance(value, dict):
                for key, nested_value in value.items():
                    normalized_key = "".join(
                        character.lower() for character in str(key)
                        if character.isalnum()
                    )
                    assert normalized_key not in forbidden_keys, (
                        f"Unsafe metadata field exposed at {location}.{key}"
                    )
                    check_safe_metadata(nested_value, f"{location}.{key}")
            elif isinstance(value, list):
                for index, nested_value in enumerate(value):
                    check_safe_metadata(nested_value, f"{location}[{index}]")

        check_safe_metadata(document)

        malformed_response = requests.get(
            f"{base_url}/api/v1/documents/not-a-valid-id",
            headers=headers,
            timeout=30,
        )
        assert malformed_response.status_code == 400, (
            f"Expected HTTP 400 for malformed document ID, got "
            f"HTTP {malformed_response.status_code}: {malformed_response.text}"
        )
        malformed_body = malformed_response.json()
        assert malformed_body.get("error", {}).get("code") == "VALIDATION_ERROR", (
            f"Expected VALIDATION_ERROR for malformed ID: {malformed_body}"
        )
        assert malformed_body.get("error", {}).get("requestId"), malformed_body

        missing_document_id = str(uuid.uuid4())
        missing_response = requests.get(
            f"{base_url}/api/v1/documents/{missing_document_id}",
            headers=headers,
            timeout=30,
        )
        assert missing_response.status_code == 404, (
            f"Expected HTTP 404 for missing document, got "
            f"HTTP {missing_response.status_code}: {missing_response.text}"
        )
        missing_body = missing_response.json()
        assert missing_body.get("error", {}).get("code") == "DOCUMENT_NOT_FOUND", (
            f"Expected DOCUMENT_NOT_FOUND for missing document: {missing_body}"
        )
        assert missing_body.get("error", {}).get("requestId"), missing_body

        cross_workspace_response = requests.get(
            f"{base_url}/api/v1/documents/{cross_workspace_document_id}",
            headers=headers,
            timeout=30,
        )
        assert cross_workspace_response.status_code == 404, (
            f"Expected HTTP 404 for cross-workspace document, got "
            f"HTTP {cross_workspace_response.status_code}: "
            f"{cross_workspace_response.text}"
        )
        cross_workspace_body = cross_workspace_response.json()
        assert cross_workspace_body.get("error", {}).get("code") == "DOCUMENT_NOT_FOUND", (
            f"Expected DOCUMENT_NOT_FOUND for cross-workspace document: "
            f"{cross_workspace_body}"
        )
        assert cross_workspace_body.get("error", {}).get("requestId"), cross_workspace_body

    except requests.RequestException as exc:
        raise AssertionError(f"HTTP request failed: {exc}") from exc
    finally:
        if document_id:
            try:
                cleanup_response = requests.delete(
                    f"{base_url}/api/v1/documents/{document_id}",
                    headers=headers,
                    timeout=30,
                )
                assert cleanup_response.status_code in {202, 404}, (
                    f"Document cleanup failed: HTTP {cleanup_response.status_code}: "
                    f"{cleanup_response.text}"
                )
            except requests.RequestException as exc:
                raise AssertionError(f"Document cleanup request failed: {exc}") from exc


if __name__ == "__main__":
    test_get_workspace_document_metadata()