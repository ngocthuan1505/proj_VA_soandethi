"""Chủ đề ngân hàng đi theo môn, độc lập với phân trang và bộ lọc chủ đề."""

from fastapi.testclient import TestClient

from mach_backend.local_workspace import create_app


def test_topics_follow_subject_across_pages_and_other_filters(tmp_path):
    with TestClient(create_app(tmp_path), headers={"Origin": "http://testserver"}) as client:
        for subject, topic in [
            ("Lịch sử", "Cách mạng tháng Tám"),
            ("Lịch sử", "Lịch sử thế giới"),
            ("Toán", "Đạo hàm"),
            ("Toán", "Hàm số"),
        ]:
            response = client.post(
                "/api/question-bank",
                json={
                    "subject": subject,
                    "grade": "12",
                    "topic": topic,
                    "question": {
                        "type": "mcq",
                        "stem": f"Câu hỏi về {topic}?",
                        "options": ["A", "B", "C", "D"],
                        "answer": 0,
                        "points": 0.25,
                    },
                },
            )
            assert response.status_code == 201, response.text
        history = client.get("/api/question-bank", params={"subject": "lich su", "limit": 1}).json()
        assert history["total"] == 2 and len(history["items"]) == 1
        assert set(history["facets"]["topics"]) == {"Cách mạng tháng Tám", "Lịch sử thế giới"}
        assert set(history["facets"]["subjects"]) == {"Lịch sử", "Toán"}
        filtered = client.get(
            "/api/question-bank", params={"subject": "Toán", "topic": "Đạo hàm"}
        ).json()
        assert filtered["total"] == 1
        assert set(filtered["facets"]["topics"]) == {"Đạo hàm", "Hàm số"}
        empty = client.get("/api/question-bank", params={"subject": "Hóa học"}).json()
        assert empty["facets"]["topics"] == [] and empty["total"] == 0
        all_subjects = client.get("/api/question-bank").json()
        assert len(all_subjects["facets"]["topics"]) == 4
