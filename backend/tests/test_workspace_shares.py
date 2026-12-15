"""Snapshot và thu hồi bằng ngữ liệu tự viết, không gọi AI."""

import base64
import io
import json
from copy import deepcopy
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from mach_backend.local_workspace import create_app
from mach_backend.share_snapshot import snapshot
from mach_backend.team_workspace import create_team_app

ORIGIN = {"Origin": "http://testserver"}
PASSWORD = "mat-khau-chi-dung-test"


def test_team_library_requires_login_and_owner_revoke(tmp_path, monkeypatch, exam):
    from mach_backend import workspace_shares

    def export_stub(body, directory, base):
        (directory / "view.html").write_text("<body>Đề thử</body>", encoding="utf-8")
        return {"filename": "view.html"}

    monkeypatch.setattr(workspace_shares, "export_file", export_stub)
    monkeypatch.setenv("MACH_TEAM_ADMIN_PASSWORD", PASSWORD)
    app = create_team_app(tmp_path)
    accounts = app.state.accounts
    member = accounts.create("teacher@example.test", PASSWORD, "Giáo viên", accounts.invite())
    with TestClient(app, headers=ORIGIN) as author, TestClient(app, headers=ORIGIN) as reader:
        author.post("/api/account/login", json={"email": "dev_test", "password": PASSWORD})
        reader.post("/api/account/login", json={"email": member["email"], "password": PASSWORD})
        seed(author, exam)
        result = author.post(
            "/api/share",
            json={
                "examId": exam["id"],
                "baseRevision": 3,
                "team": True,
                "allowCopy": True,
                "answers": True,
            },
        )
        assert result.status_code == 200, result.text
        token = result.json()["token"]
        assert reader.get("/api/team-exams").json()["exams"][0]["mine"] is False
        assert author.get("/api/team-exams?mine=true").json()["exams"][0]["mine"] is True
        assert reader.get("/api/community-exams").json()["exams"] == []
        assert reader.get("/s/" + token).status_code == 200
        clone = reader.post(f"/api/community-exams/{token}/clone", json={})
        assert clone.status_code == 201
        assert clone.json()["clonedExam"]["id"] != exam["id"]
        with TestClient(app, headers=ORIGIN) as guest:
            assert guest.get("/s/" + token).status_code == 401
            assert guest.get("/api/share/read/" + token).status_code == 401
            assert guest.get("/api/team-exams").status_code == 401
        assert reader.post("/api/share/revoke", json={"token": token}).status_code == 404
        assert author.post("/api/share/revoke", json={"token": token}).status_code == 200
        assert reader.get("/api/team-exams").json()["exams"] == []
        assert reader.get("/s/" + token).status_code == 404
        assert reader.post(f"/api/community-exams/{token}/clone", json={}).status_code == 410


@pytest.fixture
def exam():
    return {
        "id": str(uuid4()),
        "revision": 3,
        "title": "ĐỀ CHIA SẺ TỰ VIẾT",
        "subject": "Vật lí",
        "grade": "8",
        "minutes": 45,
        "chat": [{"text": "CHAT_KÍN"}],
        "history": ["LỊCH_SỬ_KÍN"],
        "docs": [{"text": "NGUỒN_RIÊNG_KÍN"}],
        "quote": {"text": "Một xe đi 60 km trong 2 giờ.", "versions": ["PHIÊN_BẢN_KÍN"]},
        "questions": [
            {
                "id": str(uuid4()),
                "v": 2,
                "type": "mcq",
                "stem": "Vận tốc xe bằng bao nhiêu?",
                "points": 2.5,
                "options": ["30 km/h", "40 km/h", "50 km/h", "60 km/h"],
                "answer": 0,
                "answerKnown": True,
                "explanation": "LỜI_GIẢI_KÍN: 60/2=30.",
                "rubric": [{"text": "BAREM_KÍN", "points": 2.5}],
                "check": {"notes": "KIỂM_KÍN"},
                "evidence": [{"quote": "DẪN_CHỨNG_KÍN"}],
                "approval": {"version": 2, "status": "approved", "name": "TÊN_RÀ_KÍN"},
                "richDoc": {
                    "type": "doc",
                    "private": "NODE_KÍN",
                    "content": [
                        {
                            "type": "paragraph",
                            "attrs": {"private": "ATTR_KÍN"},
                            "content": [
                                {
                                    "type": "text",
                                    "text": "Vận tốc xe bằng bao nhiêu?",
                                    "marks": [{"type": "bold", "attrs": {"private": "MARK_KÍN"}}],
                                }
                            ],
                        }
                    ],
                },
            }
        ],
    }


def seed(client, exam):
    client.put(
        "/api/kv",
        json={
            "key": "state",
            "value": {"exams": [exam], "prefs": [], "current": exam["id"]},
        },
    ).raise_for_status()


def create(client, exam, **flags):
    return client.post(
        "/api/share",
        json={
            "examId": exam["id"],
            "baseRevision": exam["revision"],
            **flags,
        },
    )


def test_student_snapshot_is_whitelisted_and_independent(exam):
    selected = snapshot(exam, False)
    raw = json.dumps(selected, ensure_ascii=False)
    assert "_KÍN" not in raw and "60 km" in selected["quote"]["text"]
    assert selected["questions"][0]["answer"] is None
    assert not selected["questions"][0]["answerKnown"]
    exam["questions"][0]["options"][0] = "ĐÃ SỬA"
    assert selected["questions"][0]["options"][0] == "30 km/h"
    assert (
        selected["questions"][0]["richDoc"]["content"][0]["content"][0]["marks"][0]["type"]
        == "bold"
    )


def test_teacher_snapshot_only_adds_selected_teacher_content(exam):
    selected = snapshot(exam, True)
    raw = json.dumps(selected, ensure_ascii=False)
    assert "LỜI_GIẢI_KÍN" in raw and "BAREM_KÍN" in raw
    assert all(
        word not in raw
        for word in ["CHAT_KÍN", "NGUỒN_RIÊNG_KÍN", "KIỂM_KÍN", "TÊN_RÀ_KÍN", "NODE_KÍN"]
    )
    assert selected["questions"][0]["approval"] == {"version": 2, "status": "approved"}


def test_rich_private_attributes_on_supported_marks_are_not_copied(exam):
    leaf = exam["questions"][0]["richDoc"]["content"][0]["content"][0]
    leaf["marks"] = [{"type": "bold", "attrs": {"href": "ĐƯỜNG_DẪN_KÍN", "color": "MÀU_KÍN"}}]
    raw = json.dumps(snapshot(exam, False), ensure_ascii=False)
    assert "ĐƯỜNG_DẪN_KÍN" not in raw and "MÀU_KÍN" not in raw


def test_geometry_dependent_label_positions_are_retained(exam):
    exam["questions"][0]["figure"] = {
        "points": {"A": "free", "B": "free"},
        "constraints": ["H=midpoint(A,B)"],
        "objects": ["segment(A,H)"],
        "labels": {"A": "above", "H": "left"},
    }
    assert snapshot(exam, False)["questions"][0]["figure"]["labels"]["H"] == "left"


def test_bad_style_is_reported_without_internal_error_or_link(tmp_path, exam):
    leaf = exam["questions"][0]["richDoc"]["content"][0]["content"][0]
    leaf["marks"] = [{"type": "textStyle", "attrs": {"color": True}}]
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        seed(client, exam)
        response = create(client, exam)
        assert response.status_code == 409 and response.json()["code"] == "invalid_document"
        assert client.get("/api/share", params={"examId": exam["id"]}).json()["shares"] == []


def test_legacy_runs_are_normalized_to_visible_document(exam):
    q = exam["questions"][0]
    q.pop("richDoc")
    q["runs"] = [{"text": q["stem"], "bold": True, "private": "RUN_KÍN"}]
    selected = snapshot(exam, False)["questions"][0]
    assert "runs" not in selected and "RUN_KÍN" not in json.dumps(selected, ensure_ascii=False)
    assert selected["richDoc"]["content"][0]["content"][0]["marks"] == [{"type": "bold"}]


def test_snapshot_keeps_displayed_data_dependency_without_internal_solver(exam):
    exam["questions"][0]["rule"] = "difference"
    exam["data"] = [
        {"id": "a", "label": "A", "value": 120},
        {"id": "b", "label": "B", "value": 240},
    ]
    selected = snapshot(exam, False)
    assert selected["questions"][0]["dataLinked"] is True
    assert "rule" not in selected["questions"][0]
    assert selected["data"] == exam["data"]


def test_snapshot_does_not_send_unused_data(exam):
    exam["data"] = [{"label": "DỮ_KIỆN_KHÔNG_HIỂN_THỊ_KÍN", "value": 120}]
    assert snapshot(exam, False)["data"] == []


def test_local_share_is_fixed_and_revoked_across_reload(tmp_path, exam):
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        seed(client, exam)
        response = create(client, exam, allowCopy=True)
        response.raise_for_status()
        share = response.json()
        body = client.get("/s/" + share["token"])
        assert body.status_code == 200 and "_KÍN" not in body.text
        assert body.headers["cache-control"] == "no-store"
        assert body.headers["referrer-policy"] == "no-referrer"
        before = client.get("/api/share/read/" + share["token"]).json()
        assert before["exam"]["questions"][0]["answer"] is None
        exam["revision"] += 1
        exam["questions"][0]["stem"] = "ĐỀ GỐC ĐÃ SỬA"
        exam["questions"][0].pop("richDoc")
        seed(client, exam)
        assert client.get("/api/share/read/" + share["token"]).json() == before
    with TestClient(create_app(tmp_path), headers=ORIGIN) as reloaded:
        assert reloaded.get("/s/" + share["token"]).status_code == 200
        assert len(reloaded.get("/api/share", params={"examId": exam["id"]}).json()["shares"]) == 1
        reloaded.post("/api/share/revoke", json={"token": share["token"]}).raise_for_status()
        assert reloaded.get("/s/" + share["token"]).status_code == 404
        assert reloaded.get("/api/share/read/" + share["token"]).status_code == 404
        assert reloaded.get("/api/share", params={"examId": exam["id"]}).json()["shares"] == []


def test_stale_and_invalid_rich_do_not_create_links(tmp_path, exam):
    app = create_app(tmp_path)
    with TestClient(app, headers=ORIGIN) as client:
        seed(client, exam)
        stale = deepcopy(exam)
        stale["revision"] -= 1
        assert create(client, stale).status_code == 409
        exam["questions"][0]["stem"] += " sửa nhưng chưa cập nhật rich"
        seed(client, exam)
        assert create(client, exam).status_code == 409
        assert client.get("/api/share", params={"examId": exam["id"]}).json()["shares"] == []
        assert client.get("/api/kv?key=state").json()["value"]["exams"][0] == exam


def test_no_copy_does_not_expose_json_and_teacher_flag_is_explicit(tmp_path, exam):
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        seed(client, exam)
        created = create(client, exam, answers=True, allowCopy=False).json()
        data = client.get("/api/share/read/" + created["token"]).json()
        assert data["allowCopy"] is False and "exam" not in data
        body = client.get("/s/" + created["token"]).text
        assert "LỜI_GIẢI_KÍN" in body and "BAREM_KÍN" in body
        assert "Tạo bản sao riêng" not in body


def test_team_owner_guest_and_other_owner_permissions(tmp_path, exam):
    app = create_team_app(tmp_path)
    accounts = app.state.accounts
    owner = accounts.create("a@example.test", PASSWORD, "A", accounts.invite(bootstrap=True))
    member = accounts.create("b@example.test", PASSWORD, "B", accounts.invite())
    with (
        TestClient(app, headers=ORIGIN) as first,
        TestClient(app, headers=ORIGIN) as second,
        TestClient(app, headers=ORIGIN) as guest,
    ):
        for client, account in ((first, owner), (second, member)):
            client.post(
                "/api/account/login", json={"email": account["email"], "password": PASSWORD}
            ).raise_for_status()
        seed(first, exam)
        response = create(first, exam, allowCopy=True)
        response.raise_for_status()
        token = response.json()["token"]
        assert guest.get("/s/" + token).status_code == 200
        assert guest.get("/api/share/read/" + token).json()["allowCopy"]
        assert guest.get("/api/kv?key=state").status_code == 401
        assert create(guest, exam).status_code == 401
        assert create(second, exam).status_code == 404
        assert second.post("/api/share/revoke", json={"token": token}).status_code == 404
        assert second.get("/api/share", params={"examId": exam["id"]}).json()["shares"] == []
        assert second.get("/api/community-exams").json()["exams"] == []
        assert guest.get("/api/community-exams").status_code == 401
        assert (
            create(first, exam, community=True, answers=True, consentPublic=False).status_code
            == 400
        )
        listed = create(first, exam, community=True, allowCopy=True).raise_for_status().json()
        assert listed["community"]
        public_token = listed["token"]
        query = {"q": "de chia se", "subject": "vat li", "grade": "8"}
        results = second.get("/api/community-exams", params=query).raise_for_status().json()
        assert [item["token"] for item in results["exams"]] == [public_token]
        assert not results["hasMore"]
        assert (
            second.get("/api/community-exams", params={**query, "grade": "9"}).json()["exams"] == []
        )
        assert second.get("/api/community-exams", params={**query, "page": 2}).json()["exams"] == []
        public = second.get("/api/share/read/" + public_token).json()
        assert public["allowCopy"] and "_KÍN" not in json.dumps(public, ensure_ascii=False)
        assert public["exam"]["questions"][0]["answer"] is None
        assert second.post("/api/share/revoke", json={"token": public_token}).status_code == 404
        first.post("/api/share/revoke", json={"token": public_token}).raise_for_status()
        assert second.get("/api/community-exams", params=query).json()["exams"] == []
        assert second.get("/s/" + public_token).status_code == 404
        target = guest.get("/?copy=" + token, follow_redirects=False).headers["location"]
        assert target == "/login?copy=" + token
        first.post("/api/share/revoke", json={"token": token}).raise_for_status()
        assert guest.get("/s/" + token).status_code == 404


def test_change_during_render_is_not_published(tmp_path, exam, monkeypatch):
    from mach_backend import workspace_shares

    app = create_app(tmp_path)
    export = workspace_shares.export_file

    def render_and_change(*args):
        result = export(*args)
        value = app.state.store.get("state")["value"]
        value["exams"][0]["revision"] += 1
        app.state.store.put("state", value)
        return result

    monkeypatch.setattr(workspace_shares, "export_file", render_and_change)
    with TestClient(app, headers=ORIGIN) as client:
        seed(client, exam)
        assert create(client, exam).status_code == 409
        assert client.get("/api/share", params={"examId": exam["id"]}).json()["shares"] == []


@pytest.mark.parametrize("token", ["bad", "A" * 43, "A" * 44])
def test_unknown_or_malformed_link_returns_404(tmp_path, token):
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        assert client.get("/s/" + token).status_code == 404


@pytest.mark.parametrize(
    "kind,fields,label",
    [
        ("short", {"answerText": "DAP_AN_NGAN_42"}, "DAP_AN_NGAN_42"),
        (
            "truefalse",
            {"truthValues": [True, False, True, False]},
            "1. Đúng · 2. Sai · 3. Đúng · 4. Sai",
        ),
    ],
)
def test_teacher_snapshot_keeps_split_answers_but_student_cannot_read_them(
    exam, kind, fields, label
):
    from mach_backend.ai_questions import saved_answer_label

    q = exam["questions"][0]
    q.update(type=kind, answer=0, **fields)
    teacher = snapshot(exam, True)["questions"][0]
    assert saved_answer_label(teacher) == label
    student = snapshot(exam, False)["questions"][0]
    assert "answerText" not in student and "truthValues" not in student
    assert student["answer"] is None and not student["answerKnown"]


def test_community_consent_filters_clone_and_revoke_audit(tmp_path, exam):
    exam["series"] = "Kết nối tri thức"
    exam["chapter"] = "Động học cơ bản"
    image_buf = io.BytesIO()
    Image.new("RGB", (2, 2), "white").save(image_buf, format="PNG")
    image_id = str(uuid4())
    exam["questions"][0]["images"] = [
        {
            "id": image_id,
            "data": "data:image/png;base64," + base64.b64encode(image_buf.getvalue()).decode(),
            "caption": "Hình minh họa",
        }
    ]

    app = create_team_app(tmp_path)
    accounts = app.state.accounts
    author = accounts.create(
        "author@example.test", PASSWORD, "Tác giả", accounts.invite(bootstrap=True)
    )
    cloner = accounts.create("cloner@example.test", PASSWORD, "Người sao", accounts.invite())

    with (
        TestClient(app, headers=ORIGIN) as author_client,
        TestClient(app, headers=ORIGIN) as cloner_client,
        TestClient(app, headers=ORIGIN) as guest,
    ):
        for client, acc in ((author_client, author), (cloner_client, cloner)):
            client.post(
                "/api/account/login", json={"email": acc["email"], "password": PASSWORD}
            ).raise_for_status()
        seed(author_client, exam)

        # Từ chối nếu consentPublic=False khi công bố cộng đồng
        denied = create(
            author_client,
            exam,
            community=True,
            allowCopy=True,
            consentPublic=False,
        )
        assert denied.status_code == 400
        assert denied.json()["code"] == "consent_required"

        # Công bố cộng đồng kèm series/chapter
        pub = create(
            author_client,
            exam,
            community=True,
            allowCopy=True,
            consentPublic=True,
            series="Kết nối tri thức",
            chapter="Động học cơ bản",
        )
        pub.raise_for_status()
        token = pub.json()["token"]

        # Công bố không allowCopy -> clone bị chặn 403 copy_forbidden
        no_copy = create(author_client, exam, community=True, allowCopy=False).raise_for_status()
        assert (
            cloner_client.post(f"/api/community-exams/{no_copy.json()['token']}/clone").status_code
            == 403
        )

        # Lọc theo series và chapter trên GET /api/community-exams
        found = cloner_client.get(
            "/api/community-exams",
            params={"series": "ket noi tri thuc", "chapter": "dong hoc"},
        )
        assert found.status_code == 200
        items = found.json()["exams"]
        assert len(items) == 1
        assert items[0]["token"] == token
        assert items[0]["series"] == "Kết nối tri thức"
        assert items[0]["chapter"] == "Động học cơ bản"

        # Guest chưa đăng nhập bị chặn 401
        assert guest.post(f"/api/community-exams/{token}/clone").status_code == 401
        assert guest.get("/api/community-exams/clones").status_code == 401

        # Clone cấp mới toàn bộ UUID & giữ clonedFrom, không rò bí mật
        cloned_res = cloner_client.post(f"/api/community-exams/{token}/clone")
        assert cloned_res.status_code == 201, cloned_res.text
        cloned_payload = cloned_res.json()
        cloned_exam = cloned_payload["clonedExam"]
        clone_id = cloned_payload["cloneRecord"]["clone_id"]
        assert cloned_exam["id"] != exam["id"]
        assert cloned_exam["revision"] == 1
        assert cloned_exam["clonedFrom"] == {
            "token": token,
            "authorId": author["id"],
            "sourceExamId": exam["id"],
            "revision": exam["revision"],
        }
        assert cloned_exam["questions"][0]["id"] != exam["questions"][0]["id"]
        assert cloned_exam["questions"][0]["images"][0]["id"] != image_id
        assert "_KÍN" not in json.dumps(cloned_exam, ensure_ascii=False)

        # Chỉ tác giả được revoke (cloner nhận 404); sau revoke không clone mới được (410)
        assert cloner_client.post("/api/share/revoke", json={"token": token}).status_code == 404
        author_client.post("/api/share/revoke", json={"token": token}).raise_for_status()
        revoked_clone = cloner_client.post(f"/api/community-exams/{token}/clone")
        assert revoked_clone.status_code == 410
        assert revoked_clone.json()["code"] == "item_revoked"

        # Bản đã clone trước đó trong community_clone_audit vẫn nguyên vẹn
        kept = cloner_client.get(f"/api/community-exams/clones/{clone_id}")
        assert kept.status_code == 200
        assert kept.json()["clonedExam"]["id"] == cloned_exam["id"]
        assert len(cloner_client.get("/api/community-exams/clones").json()["clones"]) == 1


def test_community_search_content_scope_matches_unaccented_stem_without_leaking_answers(
    tmp_path, exam
):
    exam["questions"][0]["stem"] = "Tính tổng hai phân số khác mẫu trong đoạn văn."
    exam["questions"][0].pop("richDoc", None)
    app = create_team_app(tmp_path)
    accounts = app.state.accounts
    author = accounts.create(
        "tacgia@example.com", PASSWORD, "Tác giả", accounts.invite(bootstrap=True)
    )
    reader = accounts.create("docgia@example.com", PASSWORD, "Đọc giả", accounts.invite())
    with (
        TestClient(app, headers=ORIGIN) as author_c,
        TestClient(app, headers=ORIGIN) as reader_c,
    ):
        for client, acc in ((author_c, author), (reader_c, reader)):
            client.post(
                "/api/account/login", json={"email": acc["email"], "password": PASSWORD}
            ).raise_for_status()
        seed(author_c, exam)
        pub = (
            create(author_c, exam, community=True, allowCopy=True, consentPublic=True)
            .raise_for_status()
            .json()
        )
        # scope=title không thấy từ khóa nằm trong thân câu hỏi
        by_title = reader_c.get(
            "/api/community-exams", params={"q": "phan so khac mau", "scope": "title"}
        ).json()
        assert by_title["exams"] == []
        # scope=content chuẩn hóa NFD không dấu tìm đúng thân câu, không khớp đáp án bí mật
        by_content = reader_c.get(
            "/api/community-exams", params={"q": "phan so khac mau", "scope": "content"}
        ).json()
        assert [item["token"] for item in by_content["exams"]] == [pub["token"]]
        secret = reader_c.get(
            "/api/community-exams", params={"q": "_KÍN", "scope": "content"}
        ).json()
        assert secret["exams"] == []


def test_share_view_only_link_succeeds_when_exam_has_empty_question_or_empty_text_node(tmp_path):
    """Lỗi 9: Tệp -> Chia sẻ -> Tạo liên kết chỉ xem không bị 409 khi đề có câu trống."""
    exam_id = str(uuid4())
    exam_with_empty_q = {
        "id": exam_id,
        "revision": 2,
        "title": "Đề kiểm tra có câu trống",
        "subject": "Toán",
        "grade": "10",
        "minutes": 45,
        "questions": [
            {
                "id": str(uuid4()),
                "v": 1,
                "type": "mcq",
                "stem": "Tính $1 + 1$.",
                "points": 1.0,
                "options": ["2", "3", "4", "5"],
                "answer": 0,
                "answerKnown": True,
                "explanation": "1 + 1 = 2.",
            },
            {
                "id": str(uuid4()),
                "v": 1,
                "type": "essay",
                "stem": "",
                "points": 1.0,
                "options": [],
                "explanation": "",
                "rubric": [],
                "richDoc": {
                    "type": "doc",
                    "content": [{"type": "paragraph", "content": [{"type": "text", "text": ""}]}],
                },
            },
            {
                "id": str(uuid4()),
                "v": 1,
                "type": "short",
                "stem": "",
                "points": 1.0,
                "options": [],
            },
        ],
    }
    app = create_app(tmp_path)
    with TestClient(app, headers=ORIGIN) as client:
        seed(client, exam_with_empty_q)
        res = create(client, exam_with_empty_q, answers=False, allowCopy=False)
        assert res.status_code == 200, res.text
        token = res.json()["token"]
        page = client.get("/s/" + token)
        assert page.status_code == 200
        assert "Đề kiểm tra có câu trống" in page.text


def test_community_library_owner_filters_sort_and_revoke(tmp_path, monkeypatch, exam):
    from mach_backend import workspace_shares

    def export_stub(body, directory, base):
        (directory / "view.html").write_text("<body>Đề thử</body>", encoding="utf-8")
        return {"filename": "view.html"}

    monkeypatch.setattr(workspace_shares, "export_file", export_stub)
    monkeypatch.setenv("MACH_TEAM_ADMIN_PASSWORD", PASSWORD)
    app = create_team_app(tmp_path)
    accounts = app.state.accounts
    member = accounts.create("community@example.test", PASSWORD, "Giáo viên", accounts.invite())
    with TestClient(app, headers=ORIGIN) as author, TestClient(app, headers=ORIGIN) as reader:
        author.post(
            "/api/account/login", json={"email": "dev_test", "password": PASSWORD}
        ).raise_for_status()
        reader.post(
            "/api/account/login", json={"email": member["email"], "password": PASSWORD}
        ).raise_for_status()
        tokens = []
        for client, count in ((author, 1), (reader, 3)):
            item = deepcopy(exam)
            item["id"] = str(uuid4())
            item["title"] = f"Cộng đồng thử {count}"
            item["questions"] = [
                dict(deepcopy(exam["questions"][0]), id=str(uuid4())) for _ in range(count)
            ]
            seed(client, item)
            response = create(client, item, community=True, consentPublic=True, allowCopy=True)
            response.raise_for_status()
            tokens.append(response.json()["token"])
        mine = author.get("/api/community-exams?mine=true").raise_for_status().json()["exams"]
        assert [row["token"] for row in mine] == [tokens[0]]
        assert mine[0]["mine"] is True and "owner" not in mine[0]
        ordered = (
            author.get("/api/community-exams?sort=questions").raise_for_status().json()["exams"]
        )
        assert [row["questions"] for row in ordered] == [3, 1]
        assert ordered[0]["mine"] is False
        found = (
            author.get(
                "/api/community-exams", params={"scope": "content", "q": "van toc", "mine": "true"}
            )
            .raise_for_status()
            .json()["exams"]
        )
        assert [row["token"] for row in found] == [tokens[0]]
        assert reader.post("/api/share/revoke", json={"token": tokens[0]}).status_code in (403, 404)
        author.post("/api/share/revoke", json={"token": tokens[0]}).raise_for_status()
        assert author.get("/api/community-exams?mine=true").json()["exams"] == []
        assert author.get("/api/community-exams?sort=invalid").status_code == 422


def test_community_content_search_stops_after_page_and_lookahead(tmp_path, monkeypatch, exam):
    from mach_backend import workspace_shares

    def export_stub(body, directory, base):
        (directory / "view.html").write_text("<body>Đề thử</body>", encoding="utf-8")
        return {"filename": "view.html"}

    monkeypatch.setattr(workspace_shares, "export_file", export_stub)
    monkeypatch.setattr(workspace_shares, "PAGE_SIZE", 1)
    original_search = workspace_shares._snapshot_search_blob
    calls = []

    def count_search(raw):
        calls.append(1)
        return original_search(raw)

    monkeypatch.setattr(workspace_shares, "_snapshot_search_blob", count_search)
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        seed(client, exam)
        for _ in range(4):
            create(client, exam, community=True, consentPublic=True).raise_for_status()
        result = (
            client.get("/api/community-exams", params={"q": "van toc", "scope": "content"})
            .raise_for_status()
            .json()
        )
        assert len(result["exams"]) == 1 and result["hasMore"] is True
        assert len(calls) == 2
        second = (
            client.get(
                "/api/community-exams", params={"q": "van toc", "scope": "content", "page": 2}
            )
            .raise_for_status()
            .json()
        )
        assert second["exams"][0]["token"] != result["exams"][0]["token"]
        assert second["hasMore"] is True


def test_share_reads_single_exam_without_deserializing_full_workspace_state(
    tmp_path, monkeypatch, exam
):
    from mach_backend import workspace_shares
    from mach_backend.ai_contract import AIError
    from mach_backend.workspace_store import WorkspaceStore

    def export_stub(body, directory, base):
        (directory / "view.html").write_text("<body>Đề thử</body>", encoding="utf-8")
        return {"filename": "view.html"}

    monkeypatch.setattr(workspace_shares, "export_file", export_stub)

    empty_store = WorkspaceStore(tmp_path / "empty")
    with pytest.raises(AIError) as empty_err:
        empty_store.read_single_exam(exam["id"])
    assert empty_err.value.code == "exam_not_found"

    app = create_app(tmp_path)
    other_exam = deepcopy(exam)
    other_exam["id"] = str(uuid4())
    other_exam["title"] = "Đề lớn kèm lịch sử"
    other_exam["history"] = [{"blob": "X" * 200_000}]

    with TestClient(app, headers=ORIGIN) as client:
        client.put(
            "/api/kv",
            json={
                "key": "state",
                "value": {"exams": [other_exam, exam], "prefs": [], "current": other_exam["id"]},
            },
        ).raise_for_status()

        original_get = app.state.store.get

        def forbid_full_state_get(key, db=None):
            if key == "state":
                raise AssertionError("POST /api/share không được giải mã toàn bộ kv['state']")
            return original_get(key, db)

        monkeypatch.setattr(app.state.store, "get", forbid_full_state_get)
        res = create(client, exam, community=True, consentPublic=True, allowCopy=True)
        assert res.status_code == 200, res.text
        assert res.json()["community"] is True

        with pytest.raises(AIError) as missing_err:
            app.state.store.read_single_exam(str(uuid4()))
        assert missing_err.value.code == "exam_not_found"


@pytest.mark.parametrize("allow_copy", [True, False])
def test_shared_preview_without_copy_permission(tmp_path, monkeypatch, exam, allow_copy):
    from mach_backend import workspace_shares

    def export_stub(body, directory, base):
        (directory / "view.html").write_text("<body>Đề thử</body>", encoding="utf-8")
        return {"filename": "view.html"}

    monkeypatch.setattr(workspace_shares, "export_file", export_stub)
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        seed(client, exam)
        shared = (
            create(
                client, exam, community=True, consentPublic=True, allowCopy=allow_copy, answers=True
            )
            .raise_for_status()
            .json()
        )
        token = shared["token"]
        preview = client.get(f"/api/share/preview/{token}").raise_for_status().json()["exam"]
        assert preview["title"] == exam["title"]
        assert len(preview["questions"]) == min(4, len(exam["questions"]))
        assert all(set(q) <= {"id", "stem", "options"} for q in preview["questions"])
        if not allow_copy:
            assert "exam" not in client.get(f"/api/share/read/{token}").json()
        assert client.get(f"/api/share/stats/{token}").json() == {"views": 0, "uses": 0}
        client.get(f"/s/{token}").raise_for_status()
        assert client.get(f"/api/share/stats/{token}").json()["views"] == 1
        if allow_copy:
            client.post(f"/api/community-exams/{token}/clone", json={}).raise_for_status()
            assert client.get(f"/api/share/stats/{token}").json()["uses"] == 1
        client.post("/api/share/revoke", json={"token": token}).raise_for_status()
        assert client.get(f"/api/share/preview/{token}").status_code == 404


def test_shared_student_teacher_modes_and_student_cache(tmp_path, monkeypatch, exam):
    from mach_backend import workspace_shares

    exported = []

    def export_stub(body, directory, base):
        exported.append(body)
        text = "TEACHER_CONTENT" if body["teacher"] else "STUDENT_CONTENT"
        (directory / "view.html").write_text("<body>" + text + "</body>", encoding="utf-8")
        return {"filename": "view.html"}

    monkeypatch.setattr(workspace_shares, "export_file", export_stub)
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        seed(client, exam)
        shared = create(client, exam, community=True, answers=True, consentPublic=True).json()
        token = shared["token"]
        assert "TEACHER_CONTENT" in client.get(f"/s/{token}?mode=teacher").text
        student = client.get(f"/s/{token}?mode=student").raise_for_status().text
        assert "STUDENT_CONTENT" in student and "TEACHER_CONTENT" not in student
        assert exported[-1]["teacher"] is False
        assert exported[-1]["exam"]["questions"][0]["stem"] == exam["questions"][0]["stem"]
        for q in exported[-1]["exam"]["questions"]:
            assert q["answer"] is None and q["answerKnown"] is False
            assert not q["explanation"] and not q["solutionSteps"] and not q["rubric"]
        listing = client.get("/api/community-exams").json()["exams"]
        assert next(e for e in listing if e["token"] == token)["answers"] is True
        calls = len(exported)
        client.get(f"/s/{token}?mode=student").raise_for_status()
        assert len(exported) == calls
        plain = create(client, exam, answers=False).json()["token"]
        assert "TEACHER_CONTENT" not in client.get(f"/s/{plain}?mode=teacher").text
        client.post("/api/share/revoke", json={"token": token}).raise_for_status()
        assert client.get(f"/s/{token}?mode=student").status_code == 404


def test_state_for_campaigns_caches_by_revision_and_seed_status_uses_sql_count(
    tmp_path, monkeypatch, exam
):
    from mach_backend import workshop_seed
    from mach_backend.workspace_store import WorkspaceStore

    store = WorkspaceStore(tmp_path)
    heavy_exam = deepcopy(exam)
    heavy_exam["history"] = [{"id": "h1", "snapshot": "X" * 50_000}]
    heavy_exam["undo"] = [{"id": "u1", "snapshot": "Y" * 50_000}]
    rev1 = store.put(
        "state",
        {
            "version": 1,
            "current": heavy_exam["id"],
            "exams": [heavy_exam],
            "trash": [{"id": "trashed-1", "title": "Old"}],
        },
    )
    assert rev1 == 1

    first = store.state_for_campaigns()
    assert len(first["exams"]) == 1
    assert "history" not in first["exams"][0]
    assert "undo" not in first["exams"][0]
    assert first["trash"] == [{"id": "trashed-1"}]

    def fail_get(*_args, **_kwargs):
        raise AssertionError("state_for_campaigns must hit revision cache when rev is unchanged")

    orig_get = store.get
    monkeypatch.setattr(store, "get", fail_get)
    cached = store.state_for_campaigns()
    assert cached == first
    monkeypatch.setattr(store, "get", orig_get)

    second_exam = deepcopy(exam)
    second_exam["id"] = str(uuid4())
    store.put(
        "state",
        {"version": 1, "current": heavy_exam["id"], "exams": [heavy_exam, second_exam]},
        base=rev1,
    )
    updated = store.state_for_campaigns()
    assert len(updated["exams"]) == 2

    orig_kv_get = workshop_seed._kv_get

    def guard_kv_get(db, key):
        if key == "state":
            raise AssertionError("get_workshop_seed_status must not load full kv['state']")
        return orig_kv_get(db, key)

    monkeypatch.setattr(workshop_seed, "_kv_get", guard_kv_get)
    status = workshop_seed.get_workshop_seed_status(store, "local")
    assert status["counts"]["exams"] == 2

