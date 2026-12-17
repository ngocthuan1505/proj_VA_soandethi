"""Phản hồi tương thích cho chức năng đã gỡ, không mở kho dữ liệu cũ."""


def retired_room_response(path: str):
    """Đóng lối vào chức năng đã gỡ; giữ nguyên dữ liệu phòng thi trên đĩa."""
    from fastapi.responses import JSONResponse, RedirectResponse

    if any(
        path == prefix or path.startswith(prefix + "/")
        for prefix in ("/api/rooms", "/api/campaigns")
    ):
        return JSONResponse(
            {"error": "Chức năng phòng thi / chiến dịch đã được gỡ.", "code": "feature_removed"},
            status_code=410,
            headers={"Cache-Control": "no-store"},
        )
    if (
        path == "/phong-thi"
        or path.startswith("/phong-thi/")
        or path in {"/assets/exam-room.html", "/assets/exam-room.js", "/exam-rooms.js"}
    ):
        return RedirectResponse("/#home", status_code=303, headers={"Cache-Control": "no-store"})
    return None
