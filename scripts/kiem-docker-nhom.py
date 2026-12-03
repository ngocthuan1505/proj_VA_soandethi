"""Kiểm qua HTTP bản Docker CI mới khởi tạo ở cổng loopback của runner."""

import json
import os
import sys
from http.cookiejar import CookieJar
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPCookieProcessor, ProxyHandler, Request, build_opener
from uuid import uuid4


def verify(base):
    if urlsplit(base).hostname != "127.0.0.1":
        raise ValueError("Chỉ kiểm container CI trên loopback.")
    client = build_opener(ProxyHandler({}), HTTPCookieProcessor(CookieJar()))

    def request(path, method="GET", data=None, headers=None):
        req = Request(
            base + path,
            method=method,
            headers={"Origin": base, "Content-Type": "application/json", **(headers or {})},
            data=None if data is None else json.dumps(data).encode(),
        )
        with client.open(req, timeout=10) as response:
            return response.read()

    try:
        request("/api/kv?key=state")
    except HTTPError as error:
        if error.code != 401:
            raise
    else:
        raise AssertionError("Kho đề cần yêu cầu đăng nhập.")
    request(
        "/api/account/login",
        "POST",
        {
            "email": "dev_test",
            "password": os.environ["MACH_TEAM_ADMIN_PASSWORD"],
        },
    )
    assert b"bootstrap.js" in request("/")
    exam_id = str(uuid4())
    exam = {
        "id": exam_id,
        "revision": 1,
        "subject": "Toán",
        "grade": 9,
        "questions": [],
        "matrixConfirmed": True,
        "matrix": [{"topic": "Vận tốc", "targets": [1, 0, 0]}],
    }
    request(
        "/api/kv",
        "PUT",
        {"key": "state", "value": {"exams": [exam], "prefs": []}},
        {"If-Match": "0"},
    )
    assert json.loads(request("/api/kv?key=state"))["value"]["exams"] == [exam]
    request(
        f"/api/exams/{exam_id}/matrix/approve",
        "POST",
        {
            "baseRevision": 1,
            "sourceName": "Ngữ liệu kiểm thử",
            "sourceText": "Vận tốc bằng quãng đường chia cho thời gian.",
        },
    )


if __name__ == "__main__":
    verify(sys.argv[1])
