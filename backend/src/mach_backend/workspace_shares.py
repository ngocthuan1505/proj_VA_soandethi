"""Bản chia sẻ cố định, đọc theo token và chỉ chủ sở hữu được thu hồi."""

import asyncio
import base64
import binascii
import html
import json
import re
import secrets
import tempfile
import time
import unicodedata
from copy import deepcopy
from pathlib import Path
from typing import Any, Literal
from uuid import UUID, uuid4

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response
from pydantic import BaseModel, ConfigDict, Field

from mach_backend.ai_contract import AIError
from mach_backend.local_documents import export_file
from mach_backend.share_snapshot import snapshot

TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")
FILE_ID_RE = re.compile(r"[A-Za-z0-9_-]{1,128}")
PAGE_SIZE = 20
_SHARED_HTML_HEADERS: dict[str, str] = {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
    "X-Content-Type-Options": "nosniff",
}
_SHARED_HEAD_LINKS = (
    '<link rel="icon" href="/assets/exam-icon.svg" type="image/svg+xml">'
    '<link rel="stylesheet" href="/assets/shared-view.css">'
)


def _wants_html_response(request: Request) -> bool:
    """Trả True khi trình duyệt yêu cầu `text/html` và không ưu tiên `application/json`."""
    accept = str(request.headers.get("accept") or "").lower()
    if "text/html" not in accept:
        return False
    best_html = -1.0
    best_json = -1.0
    for item in accept.split(","):
        parts = [part.strip() for part in item.split(";")]
        mime = parts[0]
        if mime not in {"text/html", "application/json"}:
            continue
        q = 1.0
        for param in parts[1:]:
            if param.startswith("q="):
                try:
                    q = float(param[2:])
                except ValueError:
                    q = 0.0
        if mime == "text/html":
            best_html = max(best_html, q)
        else:
            best_json = max(best_json, q)
    return best_html > 0 and best_html >= best_json


def _inject_shared_head_and_bar(raw_html: str, bar_html: str) -> str:
    """Chèn `_SHARED_HEAD_LINKS` vào `<head>` (trước `<body>`) và đặt `.shared-bar` đầu `<body>`."""
    if "</head>" in raw_html:
        with_head = raw_html.replace("</head>", _SHARED_HEAD_LINKS + "</head>", 1)
        if "<body>" in with_head:
            return with_head.replace("<body>", "<body>" + bar_html, 1)
        return with_head + bar_html
    if "<body>" in raw_html:
        return raw_html.replace("<body>", _SHARED_HEAD_LINKS + "<body>" + bar_html, 1)
    return _SHARED_HEAD_LINKS + bar_html + raw_html


def _shared_error_html(status_code: int, detail: str) -> str:
    """Dựng trang HTML thân thiện bằng tiếng Việt khi liên kết chia sẻ lỗi 401/404."""
    if status_code == 401:
        title = "Cần đăng nhập để xem bản chia sẻ"
        hint = (
            "Bản chia sẻ này thuộc kho chung của nhóm giáo viên. "
            "Hãy đăng nhập tài khoản được cấp quyền rồi mở lại liên kết."
        )
    else:
        title = "Không tìm thấy bản chia sẻ"
        hint = (
            "Liên kết có thể đã bị tác giả thu hồi hoặc địa chỉ bị thiếu ký tự. "
            "Thầy cô hãy kiểm tra lại liên kết hoặc quay về trang chính."
        )
    safe_detail = html.escape(detail or title, quote=True)
    return (
        '<!doctype html><html lang="vi"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        f"<title>{title} · Soạn đề thi</title>"
        f"{_SHARED_HEAD_LINKS}"
        "<style>"
        ".shared-error-card{max-width:560px;margin:48px auto;padding:24px;"
        "border:1px solid #dbe6f2;border-radius:12px;background:#ffffff;"
        'font:15px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1a2b3c}'
        ".shared-error-card h1{margin:0 0 8px;font-size:20px;color:#0f1e2e}"
        ".shared-error-card p{margin:0 0 12px;color:#334155}"
        ".shared-error-card .shared-error-hint{font-size:14px;color:#4b6075}"
        ".shared-error-actions{margin-top:16px}"
        ".shared-error-actions a{display:inline-block;padding:9px 14px;border-radius:8px;"
        "background:#0f4c81;color:#ffffff;text-decoration:none;font-weight:600}"
        "</style></head><body>"
        '<main class="shared-error-card" role="main">'
        f"<h1>{title}</h1>"
        f"<p><strong>{safe_detail}</strong></p>"
        f'<p class="shared-error-hint">{hint}</p>'
        '<div class="shared-error-actions"><a href="/">Quay về Soạn đề thi</a></div>'
        "</main></body></html>"
    )


def _collect_audio_ids(exam: dict) -> list[str]:
    seen: list[str] = []

    def _add(raw):
        items = raw if isinstance(raw, list) else [raw]
        for item in items:
            if not isinstance(item, dict):
                continue
            fid = item.get("fileId")
            if isinstance(fid, str) and FILE_ID_RE.fullmatch(fid) and fid not in seen:
                seen.append(fid)

    _add(exam.get("audio"))
    for p in exam.get("passages") or []:
        if isinstance(p, dict):
            _add(p.get("audio"))
    for q in exam.get("questions") or []:
        if isinstance(q, dict):
            _add(q.get("audio"))
            _add(q.get("passageAudio"))
    return seen


def _decode_audio_data_url(value: str) -> tuple[str, bytes] | None:
    if not isinstance(value, str):
        return None
    m = re.fullmatch(r"data:([^;,]*)(?:;[^,]*)?;base64,([A-Za-z0-9+/=\s]+)", value.strip())
    if not m:
        return None
    mime = m.group(1).strip().lower()
    if not (mime.startswith("audio/") or mime == "application/ogg"):
        return None
    try:
        raw = base64.b64decode(re.sub(r"\s+", "", m.group(2)), validate=True)
    except (binascii.Error, ValueError):
        return None
    if not raw:
        return None
    return mime, raw


def search_text(value: str) -> str:
    normalized = unicodedata.normalize("NFD", value.casefold().replace("đ", "d"))
    return " ".join("".join(c for c in normalized if not unicodedata.combining(c)).split())


def _exam_search_blob(exam: dict[str, Any]) -> str:
    parts = [str(exam.get("title") or ""), str((exam.get("quote") or {}).get("text") or "")]
    for question in exam.get("questions") or []:
        if isinstance(question, dict):
            parts.append(str(question.get("stem") or ""))
            parts.extend(str(opt or "") for opt in (question.get("options") or []))
    return search_text(" ".join(parts))


def _snapshot_search_blob(snapshot_json: str) -> str:
    try:
        exam = json.loads(snapshot_json)
    except ValueError:
        return ""
    if not isinstance(exam, dict):
        return ""
    return _exam_search_blob(exam)


class ShareRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    examId: UUID
    baseRevision: int = Field(ge=1)
    answers: bool = False
    allowCopy: bool = False
    community: bool = False
    team: bool = False
    consentPublic: bool | None = None
    series: str = Field(default="", max_length=150)
    chapter: str = Field(default="", max_length=200)


class RevokeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    token: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")


def _remap_cloned_ids(cloned_exam: dict[str, Any], files_map: dict[str, str]) -> dict[str, str]:
    """Cấp lại passageId (giữ nguyên 'exam-listening') và fileId audio khi nhân bản snapshot."""
    passage_id_map: dict[str, str] = {}
    audio_id_map: dict[str, str] = {}

    def remap_audio(audio_obj: Any) -> None:
        if isinstance(audio_obj, list):
            for item in audio_obj:
                remap_audio(item)
            return
        if not isinstance(audio_obj, dict):
            return
        old_fid = str(audio_obj.get("fileId") or "").strip()
        if old_fid:
            new_fid = audio_id_map.setdefault(old_fid, f"aud-{uuid4()}")
            audio_obj["fileId"] = new_fid

    remap_audio(cloned_exam.get("audio"))
    raw_passages = cloned_exam.get("passages")
    if isinstance(raw_passages, list):
        for p in raw_passages:
            if not isinstance(p, dict):
                continue
            pid = str(p.get("id") or "").strip()
            if pid and pid != "exam-listening":
                new_pid = passage_id_map.setdefault(pid, str(uuid4()))
                p["id"] = new_pid
            remap_audio(p.get("audio"))
    elif isinstance(raw_passages, dict):
        remapped_passages: dict[str, Any] = {}
        for key, item in raw_passages.items():
            key_str = str(key).strip()
            if isinstance(item, dict):
                pid = str(item.get("id") or key_str).strip()
                if pid and pid != "exam-listening":
                    new_pid = passage_id_map.setdefault(pid, str(uuid4()))
                    item["id"] = new_pid
                    if key_str and key_str != "exam-listening":
                        passage_id_map.setdefault(key_str, new_pid)
                    remapped_key = new_pid
                else:
                    remapped_key = key_str
                remap_audio(item.get("audio"))
                remapped_passages[remapped_key] = item
            else:
                if key_str and key_str != "exam-listening":
                    remapped_key = passage_id_map.setdefault(key_str, str(uuid4()))
                else:
                    remapped_key = key_str
                remapped_passages[remapped_key] = item
        cloned_exam["passages"] = remapped_passages

    for question in cloned_exam.get("questions", []):
        if not isinstance(question, dict):
            continue
        raw_pid = question.get("passageId")
        pid = str(raw_pid).strip() if raw_pid is not None and str(raw_pid).strip() else ""
        if pid and pid != "exam-listening":
            question["passageId"] = passage_id_map.setdefault(pid, str(uuid4()))
        remap_audio(question.get("audio"))
        remap_audio(question.get("passageAudio"))

    return {
        audio_id_map.get(old_fid) or f"aud-{uuid4()}": data for old_fid, data in files_map.items()
    }


def install_shares(
    app: FastAPI, connect, owner, read_exam, *, read_file=None, clock=time.time, team_enabled=False
):
    rendering = asyncio.Semaphore(1)
    if AIError not in app.exception_handlers:

        async def ai_error(_request, error):
            return JSONResponse(
                {"error": str(error), "code": error.code},
                error.http_status or (404 if error.code == "exam_not_found" else 409),
            )

        app.add_exception_handler(AIError, ai_error)
    with connect() as db:
        db.execute("""CREATE TABLE IF NOT EXISTS shared_snapshots(
            token TEXT PRIMARY KEY, owner TEXT NOT NULL, exam_id TEXT NOT NULL,
            revision INTEGER NOT NULL, created INTEGER NOT NULL, revoked INTEGER NOT NULL,
            answers INTEGER NOT NULL, allow_copy INTEGER NOT NULL,
            snapshot TEXT NOT NULL, html TEXT NOT NULL)""")
        db.execute("""CREATE TABLE IF NOT EXISTS shared_snapshot_files(
            token TEXT NOT NULL, file_id TEXT NOT NULL, data TEXT NOT NULL,
            PRIMARY KEY (token, file_id))""")
        db.execute("CREATE INDEX IF NOT EXISTS shares_owner ON shared_snapshots(owner,exam_id)")
        if "team_only" not in {r[1] for r in db.execute("PRAGMA table_info(shared_snapshots)")}:
            db.execute(
                "ALTER TABLE shared_snapshots ADD COLUMN team_only INTEGER NOT NULL DEFAULT 0"
            )
        db.execute("""CREATE TABLE IF NOT EXISTS community_listings(
            token TEXT PRIMARY KEY, title TEXT NOT NULL, subject TEXT NOT NULL,
            grade TEXT NOT NULL, question_count INTEGER NOT NULL,
            search_title TEXT NOT NULL, search_subject TEXT NOT NULL,
            series TEXT NOT NULL DEFAULT '', chapter TEXT NOT NULL DEFAULT '',
            search_series TEXT NOT NULL DEFAULT '', search_chapter TEXT NOT NULL DEFAULT ''
        )""")
        existing_cols = {
            row[1] for row in db.execute("PRAGMA table_info(community_listings)").fetchall()
        }
        for col in ("series", "chapter", "search_series", "search_chapter"):
            if col not in existing_cols:
                db.execute(
                    f"ALTER TABLE community_listings ADD COLUMN {col} TEXT NOT NULL DEFAULT ''"
                )
        db.execute(
            "CREATE TABLE IF NOT EXISTS shared_view_counts( token TEXT PRIMARY KEY, "
            "views INTEGER NOT NULL DEFAULT 0)"
        )
        db.execute(
            "CREATE TABLE IF NOT EXISTS shared_student_html("
            "token TEXT PRIMARY KEY, html TEXT NOT NULL)"
        )
        db.execute("""CREATE TABLE IF NOT EXISTS community_clone_audit(
            clone_id TEXT PRIMARY KEY, source_token TEXT NOT NULL,
            source_exam_id TEXT NOT NULL, author_id TEXT NOT NULL,
            source_revision INTEGER NOT NULL, cloner_id TEXT NOT NULL,
            cloned_exam_id TEXT NOT NULL, cloned_at INTEGER NOT NULL,
            cloned_snapshot TEXT NOT NULL
        )""")
        db.execute(
            "CREATE INDEX IF NOT EXISTS community_clones_owner "
            "ON community_clone_audit(cloner_id, cloned_at DESC)"
        )

    def authorize_team(token, request):
        with connect() as db:
            row = db.execute(
                "SELECT team_only FROM shared_snapshots WHERE token=?", (token,)
            ).fetchone()
        if row and row[0]:
            owner(request)

    def read(token, request):
        authorize_team(token, request)
        if not TOKEN.fullmatch(token):
            raise HTTPException(404, "Liên kết không tồn tại hoặc đã thu hồi.")
        with connect() as db:
            row = db.execute(
                "SELECT snapshot,html,answers,allow_copy,revision FROM shared_snapshots "
                "WHERE token=? AND revoked=0",
                (token,),
            ).fetchone()
        if not row:
            raise HTTPException(404, "Liên kết không tồn tại hoặc đã thu hồi.")
        return row

    def create_snapshot(body, request):
        user_id = owner(request)
        if body.team and not team_enabled:
            raise HTTPException(400, "Kho chung cần chế độ có tài khoản.")
        if body.team and body.community:
            raise HTTPException(400, "Chọn kho chung hoặc kho cộng đồng.")
        if body.community and (
            body.consentPublic is False or (body.answers and body.consentPublic is not True)
        ):
            raise AIError(
                "consent_required",
                "Cần xác nhận đồng ý công bố công khai trước khi đăng lên kho cộng đồng.",
                http_status=400,
            )
        _, exam = read_exam(request, str(body.examId))
        if exam.get("revision") != body.baseRevision:
            raise AIError("stale_snapshot", "Đề đã thay đổi. Mở lại Chia sẻ để chọn bản mới.")
        selected = snapshot(exam, body.answers)
        token = secrets.token_urlsafe(32)
        audio_files: dict[str, str] = {}
        if read_file is not None:
            for fid in _collect_audio_ids(selected):
                raw_data = read_file(request, fid)
                if isinstance(raw_data, str) and _decode_audio_data_url(raw_data) is not None:
                    audio_files[fid] = raw_data
        audio_urls = {fid: f"/api/share/audio/{token}/{fid}" for fid in audio_files}
        # Chỉ lưu sau khi dựng thành công toàn bộ ảnh/công thức; không giữ liên kết dở.
        with tempfile.TemporaryDirectory(prefix="exam-share-") as temp:
            output = export_file(
                {
                    "type": "exam",
                    "format": "html",
                    "teacher": body.answers,
                    "exam": selected,
                    **({"audioUrls": audio_urls} if audio_urls else {}),
                },
                Path(temp),
                "",
            )
            content = (Path(temp) / output["filename"]).read_text(encoding="utf-8")
        _, latest = read_exam(request, str(body.examId))
        if (
            latest.get("revision") != body.baseRevision
            or snapshot(latest, body.answers) != selected
        ):
            raise AIError("stale_snapshot", "Đề vừa thay đổi trong khi tạo bản chia sẻ. Thử lại.")
        created = int(clock() * 1000)
        with connect() as db:
            db.execute(
                "INSERT INTO shared_snapshots "
                "(token,owner,exam_id,revision,created,revoked,answers,allow_copy,snapshot,html) "
                "VALUES(?,?,?,?,?,0,?,?,?,?)",
                (
                    token,
                    user_id,
                    str(body.examId),
                    body.baseRevision,
                    created,
                    int(body.answers),
                    int(body.allowCopy),
                    json.dumps(selected, ensure_ascii=False),
                    content,
                ),
            )
            if body.team:
                db.execute("UPDATE shared_snapshots SET team_only=1 WHERE token=?", (token,))
            for fid, data_uri in audio_files.items():
                db.execute(
                    "INSERT INTO shared_snapshot_files(token,file_id,data) VALUES(?,?,?)",
                    (token, fid, data_uri),
                )
            if body.community:
                title = str(selected.get("title") or "Đề thi")[:240]
                subject = str(selected.get("subject") or "")[:80]
                grade = str(selected.get("grade") or "")[:16]
                series = str(body.series or selected.get("series") or "").strip()[:150]
                chapter = str(body.chapter or selected.get("chapter") or "").strip()[:200]
                db.execute(
                    "INSERT INTO community_listings VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                    (
                        token,
                        title,
                        subject,
                        grade,
                        len(selected["questions"]),
                        search_text(title),
                        search_text(subject),
                        series,
                        chapter,
                        search_text(series),
                        search_text(chapter),
                    ),
                )
        return {
            "token": token,
            "url": str(request.base_url) + "s/" + token,
            "revision": body.baseRevision,
            "created": created,
            "community": body.community,
            "team": body.team,
        }

    @app.get("/api/team-exams")
    def team_exams(
        request: Request,
        q: str = Query("", max_length=120),
        subject: str = "",
        grade: str = "",
        page: int = Query(1, ge=1),
        mine: bool = False,
    ):
        current = owner(request)
        if not team_enabled:
            raise HTTPException(400, "Kho chung cần chế độ có tài khoản.")
        with connect() as db:
            rows = db.execute(
                "SELECT token,owner,snapshot,created,allow_copy,answers FROM shared_snapshots "
                "WHERE team_only=1 AND revoked=0 ORDER BY created DESC,token"
            ).fetchall()
        needle = search_text(q)
        subject_needle = search_text(subject) if subject else ""
        grade_clean = grade.strip()
        offset = (page - 1) * PAGE_SIZE
        limit_needed = offset + PAGE_SIZE + 1
        exams = []
        for token, author, raw, created, allow_copy, answers in rows:
            if mine and author != current:
                continue
            exam = json.loads(raw)
            if subject_needle and subject_needle != search_text(str(exam.get("subject") or "")):
                continue
            exam_grade = str(exam.get("grade") or "").strip()
            if grade_clean and exam_grade != grade_clean:
                continue
            if needle and needle not in _exam_search_blob(exam):
                continue
            exams.append(
                {
                    "token": token,
                    "title": exam.get("title", "Đề thi"),
                    "subject": exam.get("subject", ""),
                    "grade": exam.get("grade") if exam.get("grade") is not None else "",
                    "questions": len(exam.get("questions", [])),
                    "created": created,
                    "allowCopy": bool(allow_copy),
                    "answers": bool(answers),
                    "mine": author == current,
                }
            )
            if len(exams) >= limit_needed:
                break
        return {
            "exams": exams[offset : offset + PAGE_SIZE],
            "page": page,
            "hasMore": len(exams) > offset + PAGE_SIZE,
        }

    @app.post("/api/share")
    async def create(body: ShareRequest, request: Request):
        async with rendering:
            return await asyncio.to_thread(create_snapshot, body, request)

    @app.get("/api/share")
    def listing(examId: UUID, request: Request):
        user_id = owner(request)
        with connect() as db:
            rows = db.execute(
                "SELECT s.token,s.revision,s.created,s.answers,s.allow_copy,c.token IS NOT NULL,"
                "s.team_only "
                "FROM shared_snapshots s LEFT JOIN community_listings c ON s.token=c.token "
                "WHERE s.owner=? AND s.exam_id=? AND s.revoked=0 ORDER BY s.created DESC",
                (user_id, str(examId)),
            ).fetchall()
        return {
            "shares": [
                {
                    "token": r[0],
                    "url": str(request.base_url) + "s/" + r[0],
                    "revision": r[1],
                    "created": r[2],
                    "answers": bool(r[3]),
                    "allowCopy": bool(r[4]),
                    "community": bool(r[5]),
                    "team": bool(r[6]),
                }
                for r in rows
            ]
        }

    def file_catalog():
        root = Path(__file__).resolve().parents[3] / ".data" / "community-files"
        manifest = root / "catalog.json"
        return root, json.loads(manifest.read_text(encoding="utf-8")) if manifest.exists() else []

    @app.get("/api/community-files")
    def community_files(request: Request):
        owner(request)
        _, items = file_catalog()
        return {"exams": items}

    @app.get("/api/community-files/{file_id}")
    def community_file(file_id: str, request: Request):
        owner(request)
        root, items = file_catalog()
        item = next((item for item in items if item["token"] == file_id), None)
        if not item:
            raise HTTPException(404, "Không tìm thấy tài liệu.")
        path = root / item["filename"]
        if path.resolve().parent != root.resolve() or not path.is_file():
            raise HTTPException(404, "Không tìm thấy tài liệu.")
        return FileResponse(
            path, media_type=item["mime"], headers={"Cache-Control": "private, max-age=3600"}
        )

    @app.get("/api/community-exams")
    def community_exams(
        request: Request,
        q: str = Query("", max_length=120),
        subject: str = Query("", max_length=80),
        grade: str = Query("", max_length=16),
        series: str = Query("", max_length=150),
        chapter: str = Query("", max_length=200),
        scope: Literal["title", "content"] = Query("title"),
        page: int = Query(1, ge=1, le=10000),
        mine: bool = False,
        sort: Literal["newest", "oldest", "questions"] = Query("newest"),
    ):
        viewer = owner(request)
        needle = search_text(q)
        offset = (page - 1) * PAGE_SIZE
        content_search = scope == "content" and bool(needle)
        ordering = {
            "newest": "s.created DESC,c.token",
            "oldest": "s.created ASC,c.token",
            "questions": "c.question_count DESC,s.created DESC,c.token",
        }[sort]
        with connect() as db:
            # Không tải snapshot khi chỉ xem danh sách; tìm nội dung đọc từng dòng,
            # dừng ngay khi đủ trang và một dòng kiểm tra hasMore.
            extra = ",s.snapshot" if content_search else ""
            author_sql = (
                "COALESCE((SELECT name FROM users WHERE id=s.owner), 'Tài khoản đã xóa')"
                if team_enabled
                else "'Người dùng tại máy'"
            )
            sql = (
                "SELECT c.token,c.title,c.subject,c.grade,c.question_count,"
                "s.created,s.allow_copy,c.series,c.chapter,s.owner,c.search_title,"
                + author_sql
                + ",s.answers"
                + extra
                + " FROM community_listings c JOIN shared_snapshots s ON c.token=s.token "
                "WHERE s.revoked=0 AND s.team_only=0 "
                "AND (? = 0 OR s.owner = ?) "
                "AND (? = '' OR c.search_subject = ?) AND (? = '' OR c.grade = ?) "
                "AND (? = '' OR instr(c.search_series, ?) > 0) "
                "AND (? = '' OR instr(c.search_chapter, ?) > 0) "
                "AND instr(c.search_title, ?) > 0 ORDER BY " + ordering
            )
            params = (
                mine,
                viewer,
                subject.strip(),
                search_text(subject),
                grade.strip(),
                grade.strip(),
                series.strip(),
                search_text(series),
                chapter.strip(),
                search_text(chapter),
                "" if content_search else needle,
            )
            if content_search:
                rows = []
                matched = 0
                for row in db.execute(sql, params):
                    if needle not in row[10] and needle not in _snapshot_search_blob(row[13]):
                        continue
                    if matched >= offset:
                        rows.append(row)
                    matched += 1
                    if len(rows) > PAGE_SIZE:
                        break
            else:
                rows = db.execute(
                    sql + " LIMIT ? OFFSET ?", (*params, PAGE_SIZE + 1, offset)
                ).fetchall()
        return JSONResponse(
            {
                "exams": [
                    {
                        "token": r[0],
                        "title": r[1],
                        "subject": r[2],
                        "grade": r[3],
                        "series": r[7],
                        "chapter": r[8],
                        "questions": r[4],
                        "created": r[5],
                        "allowCopy": bool(r[6]),
                        "mine": r[9] == viewer,
                        "author": r[11],
                        "answers": bool(r[12]),
                    }
                    for r in rows[:PAGE_SIZE]
                ],
                "page": page,
                "hasMore": len(rows) > PAGE_SIZE,
            },
            headers={"Cache-Control": "no-store"},
        )

    @app.get("/api/community-exams/clones")
    def list_community_clones(request: Request):
        cloner_id = owner(request)
        with connect() as db:
            rows = db.execute(
                "SELECT clone_id,source_token,source_exam_id,author_id,"
                "source_revision,cloner_id,cloned_exam_id,cloned_at "
                "FROM community_clone_audit WHERE cloner_id=? ORDER BY cloned_at DESC, rowid DESC",
                (cloner_id,),
            ).fetchall()
        return {
            "clones": [
                {
                    "clone_id": r[0],
                    "token": r[1],
                    "source_exam_id": r[2],
                    "author_id": r[3],
                    "source_revision": r[4],
                    "cloner_id": r[5],
                    "cloned_exam_id": r[6],
                    "cloned_at": r[7],
                }
                for r in rows
            ]
        }

    @app.get("/api/community-exams/clones/{clone_id}")
    def get_community_clone(clone_id: str, request: Request):
        cloner_id = owner(request)
        with connect() as db:
            row = db.execute(
                "SELECT clone_id,source_token,source_exam_id,author_id,"
                "source_revision,cloner_id,cloned_exam_id,cloned_at,cloned_snapshot "
                "FROM community_clone_audit WHERE clone_id=? AND cloner_id=?",
                (clone_id, cloner_id),
            ).fetchone()
        if not row:
            raise HTTPException(404, "Không tìm thấy bản sao thuộc quyền sở hữu của bạn.")
        return {
            "clonedExam": json.loads(row[8]),
            "cloneRecord": {
                "clone_id": row[0],
                "token": row[1],
                "source_exam_id": row[2],
                "author_id": row[3],
                "source_revision": row[4],
                "cloner_id": row[5],
                "cloned_exam_id": row[6],
                "cloned_at": row[7],
            },
        }

    @app.post("/api/community-exams/{token}/clone", status_code=201)
    def clone_community_exam(token: str, request: Request):
        cloner_id = owner(request)
        if not TOKEN.fullmatch(token):
            raise HTTPException(404, "Liên kết cộng đồng không tồn tại.")
        with connect() as db:
            row = db.execute(
                "SELECT owner,exam_id,revision,revoked,allow_copy,snapshot,answers "
                "FROM shared_snapshots WHERE token=?",
                (token,),
            ).fetchone()
            if not row:
                raise HTTPException(404, "Liên kết cộng đồng không tồn tại.")
            (
                author_id,
                source_exam_id,
                source_revision,
                revoked,
                allow_copy,
                raw_snapshot,
                raw_answers,
            ) = row
            if revoked:
                raise AIError(
                    "item_revoked",
                    "Đề cộng đồng đã được tác giả thu hồi nên không thể sao chép mới.",
                    http_status=410,
                )
            if not allow_copy:
                raise AIError(
                    "copy_forbidden",
                    "Tác giả chưa cho phép sao chép đề cộng đồng này.",
                    http_status=403,
                )
            cloned_exam = deepcopy(json.loads(raw_snapshot))
            cloned_exam["id"] = str(uuid4())
            cloned_exam["revision"] = 1
            cloned_exam["clonedFrom"] = {
                "token": token,
                "authorId": author_id,
                "sourceExamId": source_exam_id,
                "revision": int(source_revision),
            }

            def _regenerate_rich_ids(node: Any) -> None:
                if isinstance(node, list):
                    for item in node:
                        _regenerate_rich_ids(item)
                    return
                if not isinstance(node, dict):
                    return
                attrs = node.get("attrs")
                if isinstance(attrs, dict) and "id" in attrs:
                    attrs["id"] = str(uuid4())
                if "content" in node:
                    _regenerate_rich_ids(node["content"])

            passages_obj = cloned_exam.get("passages")
            if isinstance(passages_obj, list):
                for p in passages_obj:
                    if isinstance(p, dict):
                        _regenerate_rich_ids(p.get("richDoc"))
                        _regenerate_rich_ids(p.get("passageRichDoc"))
            elif isinstance(passages_obj, dict):
                for p in passages_obj.values():
                    if isinstance(p, dict):
                        _regenerate_rich_ids(p.get("richDoc"))
                        _regenerate_rich_ids(p.get("passageRichDoc"))

            for data_row in cloned_exam.get("data", []):
                if isinstance(data_row, dict) and "id" in data_row:
                    data_row["id"] = str(uuid4())
            for question in cloned_exam.get("questions", []):
                if isinstance(question, dict):
                    question["id"] = str(uuid4())
                    for key in ("formulas", "images", "rubric"):
                        for sub in question.get(key) or []:
                            if isinstance(sub, dict) and "id" in sub:
                                sub["id"] = str(uuid4())
                            if key == "rubric" and isinstance(sub, dict):
                                _regenerate_rich_ids(sub.get("richDoc"))
                    if isinstance(question.get("blockIds"), list):
                        question["blockIds"] = [str(uuid4()) for _ in question["blockIds"]]
                    elif isinstance(question.get("blockIds"), dict):
                        question["blockIds"] = {k: str(uuid4()) for k in question["blockIds"]}
                    for rich_key in ("richDoc", "explanationDoc", "passageRichDoc"):
                        _regenerate_rich_ids(question.get(rich_key))
                    for opt_doc in question.get("optionDocs") or []:
                        _regenerate_rich_ids(opt_doc)
                    for tbl in question.get("tables") or []:
                        if isinstance(tbl, dict):
                            for row in tbl.get("rows") or []:
                                if isinstance(row, list):
                                    for cell in row:
                                        if isinstance(cell, dict):
                                            _regenerate_rich_ids(
                                                cell.get("doc")
                                                if isinstance(cell.get("doc"), dict)
                                                else cell
                                            )
            clone_id = str(uuid4())
            cloned_at = int(clock() * 1000)
            file_rows = db.execute(
                "SELECT file_id,data FROM shared_snapshot_files WHERE token=?",
                (token,),
            ).fetchall()
            files_map = _remap_cloned_ids(cloned_exam, {r[0]: r[1] for r in file_rows})
            db.execute(
                "INSERT INTO community_clone_audit VALUES(?,?,?,?,?,?,?,?,?)",
                (
                    clone_id,
                    token,
                    source_exam_id,
                    author_id,
                    int(source_revision),
                    cloner_id,
                    cloned_exam["id"],
                    cloned_at,
                    json.dumps(cloned_exam, ensure_ascii=False),
                ),
            )
        has_answers = bool(raw_answers)
        return {
            "clonedExam": cloned_exam,
            "answers": has_answers,
            "answersIncluded": has_answers,
            **({"files": files_map} if files_map else {}),
            "cloneRecord": {
                "clone_id": clone_id,
                "token": token,
                "source_exam_id": source_exam_id,
                "author_id": author_id,
                "source_revision": int(source_revision),
                "cloner_id": cloner_id,
                "cloned_exam_id": cloned_exam["id"],
                "cloned_at": cloned_at,
            },
        }

    @app.post("/api/share/revoke")
    def revoke(body: RevokeRequest, request: Request):
        user_id = owner(request)
        with connect() as db:
            found = db.execute(
                "UPDATE shared_snapshots SET revoked=1 WHERE token=? AND owner=?",
                (body.token, user_id),
            ).rowcount
        if not found:
            raise HTTPException(404, "Không tìm thấy liên kết của bạn.")
        return {"ok": True}

    def _read_shared_files(token: str) -> dict[str, str]:
        with connect() as db:
            rows = db.execute(
                "SELECT file_id,data FROM shared_snapshot_files WHERE token=?",
                (token,),
            ).fetchall()
        return {r[0]: r[1] for r in rows}

    @app.get("/api/share/stats/{token}")
    def shared_stats(token: str, request: Request):
        read(token, request)
        with connect() as db:
            views = db.execute(
                "SELECT views FROM shared_view_counts WHERE token=?", (token,)
            ).fetchone()
            uses = db.execute(
                "SELECT COUNT(*) FROM community_clone_audit WHERE source_token=?", (token,)
            ).fetchone()
        return JSONResponse(
            {"views": views[0] if views else 0, "uses": uses[0]},
            headers={"Cache-Control": "no-store"},
        )

    @app.get("/api/share/preview/{token}")
    def shared_preview(token: str, request: Request):
        row = read(token, request)
        exam = snapshot(json.loads(row[0]), False)
        preview = {
            key: exam.get(key)
            for key in (
                "id",
                "revision",
                "title",
                "school",
                "subject",
                "grade",
                "minutes",
                "instructions",
            )
        }
        preview["questions"] = [
            {key: question[key] for key in ("id", "stem", "options") if key in question}
            for question in exam.get("questions", [])[:4]
        ]
        return JSONResponse({"exam": preview}, headers={"Cache-Control": "no-store"})

    @app.get("/api/share/read/{token}")
    def shared_data(token: str, request: Request):
        row = read(token, request)
        has_answers = bool(row[2])
        files_map = _read_shared_files(token) if row[3] else {}
        return JSONResponse(
            {
                "allowCopy": bool(row[3]),
                "answers": has_answers,
                "answersIncluded": has_answers,
                "revision": row[4],
                **({"exam": json.loads(row[0])} if row[3] else {}),
                **({"files": files_map} if row[3] and files_map else {}),
            },
            headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"},
        )

    @app.get("/api/share/audio/{token}/{file_id}")
    def shared_audio(token: str, file_id: str, request: Request):
        authorize_team(token, request)
        if not TOKEN.fullmatch(token) or not FILE_ID_RE.fullmatch(file_id):
            raise HTTPException(404, "Tệp nghe không tồn tại hoặc đã thu hồi.")
        with connect() as db:
            row = db.execute(
                "SELECT f.data FROM shared_snapshot_files f "
                "JOIN shared_snapshots s ON s.token=f.token "
                "WHERE f.token=? AND f.file_id=? AND s.revoked=0",
                (token, file_id),
            ).fetchone()
        if not row:
            raise HTTPException(404, "Tệp nghe không tồn tại hoặc đã thu hồi.")
        decoded = _decode_audio_data_url(row[0])
        if decoded is None:
            raise HTTPException(404, "Tệp nghe không hợp lệ.")
        mime, raw = decoded
        return Response(
            raw,
            media_type=mime,
            headers={
                "Cache-Control": "no-store",
                "Accept-Ranges": "bytes",
                "X-Content-Type-Options": "nosniff",
            },
        )

    @app.get("/s/{token}")
    def view(token: str, request: Request, mode: str = "teacher"):
        try:
            row = read(token, request)
        except HTTPException as exc:
            if not _wants_html_response(request):
                raise
            detail = str(exc.detail or "Không thể mở bản chia sẻ.")
            headers = {**(exc.headers or {}), **_SHARED_HTML_HEADERS}
            return HTMLResponse(
                _shared_error_html(exc.status_code, detail),
                status_code=exc.status_code,
                headers=headers,
            )
        with connect() as db:
            db.execute(
                "INSERT INTO shared_view_counts(token,views) VALUES(?,1) "
                "ON CONFLICT(token) DO UPDATE SET views=views+1",
                (token,),
            )
        copy = (
            '<a href="/?copy=' + html.escape(token, quote=True) + '">Tạo bản sao riêng</a>'
            if row[3]
            else ""
        )
        bar = (
            '<nav class="shared-bar" aria-label="Bản chia sẻ"><div><b>Bản chia sẻ · chỉ xem</b>'
            "<span>Bản "
            + str(row[4])
            + (" · Có đáp án" if row[2] and mode != "student" else " · Bản học sinh")
            + "</span></div><div>"
            + copy
            + '<button type="button" onclick="window.print()">In bản này</button></div></nav>'
        )
        content = row[1]
        if mode == "student" and row[2]:
            with connect() as db:
                cached = db.execute(
                    "SELECT html FROM shared_student_html WHERE token=?", (token,)
                ).fetchone()
            if cached:
                content = cached[0]
            else:
                with tempfile.TemporaryDirectory(prefix="exam-student-") as temp:
                    output = export_file(
                        {
                            "type": "exam",
                            "format": "html",
                            "teacher": False,
                            "exam": snapshot(json.loads(row[0]), False),
                        },
                        Path(temp),
                        "",
                    )
                    content = (Path(temp) / output["filename"]).read_text(encoding="utf-8")
                with connect() as db:
                    db.execute(
                        "INSERT OR IGNORE INTO shared_student_html(token,html) VALUES(?,?)",
                        (token, content),
                    )
        content = _inject_shared_head_and_bar(content, bar)
        return HTMLResponse(content, headers=dict(_SHARED_HTML_HEADERS))
