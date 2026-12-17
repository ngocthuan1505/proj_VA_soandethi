"""Lõi xác thực Argon2id (tương thích scrypt + auto-rehash), phân quyền RBAC,
luồng DEV xin quyền truy cập chờ ADMIN duyệt và Audit Log trên SQLite.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Any
from uuid import uuid4

from argon2 import PasswordHasher, Type
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from fastapi import HTTPException

SESSION_SECONDS = 8 * 3600
VALID_RBAC_ROLES = ("USER", "DEV", "ADMIN")
VALID_REQUEST_STATUSES = ("PENDING", "APPROVED", "REJECTED", "REVOKED", "EXPIRED")
EMAIL_RE = re.compile(r"[^\s@]{1,100}@[^\s@]{1,100}\.[^\s@]{1,50}")
USERNAME_RE = re.compile(r"[a-z0-9][a-z0-9_.-]{2,99}")
CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")

ARGON2_HASHER = PasswordHasher(
    time_cost=3,
    memory_cost=65536,
    parallelism=4,
    hash_len=32,
    salt_len=16,
    type=Type.ID,
)
_DUMMY_ARGON2_HASH = ARGON2_HASHER.hash("mach-dummy-timing-shield-password-9f8a7b6c")


def digest(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def scrypt_hash(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=64)


def hash_password_argon2id(password: str) -> str:
    return ARGON2_HASHER.hash(password)


def verify_password_with_rehash(
    password: str,
    *,
    password_hash: str | None = None,
    legacy_salt: bytes | None = None,
    legacy_password: bytes | None = None,
) -> tuple[bool, bool]:
    """Xác minh mật khẩu (Argon2id hoặc scrypt cũ).

    Trả về `(matched, needs_rehash)`. Khi tài khoản không tồn tại, luôn chạy xác minh
    Argon2id giả để chống lộ thông tin qua độ trễ (timing attack).
    """
    stored_phc = str(password_hash or "").strip()
    if stored_phc.startswith("$argon2"):
        try:
            ARGON2_HASHER.verify(stored_phc, password)
            return True, ARGON2_HASHER.check_needs_rehash(stored_phc)
        except (VerifyMismatchError, VerificationError, InvalidHashError):
            return False, False
    if legacy_salt and legacy_password:
        given = scrypt_hash(password, bytes(legacy_salt))
        if hmac.compare_digest(given, bytes(legacy_password)):
            return True, True
        return False, False
    try:
        ARGON2_HASHER.verify(_DUMMY_ARGON2_HASH, password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        pass
    return False, False


def is_production_env() -> bool:
    for var in ("MACH_ENV", "APP_ENV", "ENV"):
        val = os.environ.get(var, "").strip().lower()
        if val in {"production", "prod"}:
            return True
    if os.environ.get("MACH_ALLOW_FIRST_USER_ADMIN", "").strip().lower() in {"0", "false", "no"}:
        return True
    return False


def normalize_rbac_role(role: str | None) -> str:
    upper = str(role or "").strip().upper()
    if upper in VALID_RBAC_ROLES:
        return upper
    if upper == "ADMIN":
        return "ADMIN"
    if upper == "DEV":
        return "DEV"
    return "USER"


def legacy_role_for_rbac(rbac_role: str) -> str:
    return "admin" if normalize_rbac_role(rbac_role) == "ADMIN" else "member"


def sanitize_text(value: str | None, max_len: int) -> str:
    cleaned = CONTROL_CHARS_RE.sub("", str(value or "")).strip()
    return cleaned[:max_len]


def validate_identity(
    email: str,
    password: str,
    name: str | None = None,
    *,
    allow_username: bool = False,
    check_strength: bool = False,
) -> str:
    normalized = str(email or "").strip().lower()
    if allow_username and "@" not in normalized:
        if not USERNAME_RE.fullmatch(normalized):
            raise HTTPException(
                400,
                "Tên tài khoản cần từ 3 đến 100 ký tự, bắt đầu bằng chữ hoặc số; "
                "chỉ dùng chữ, số, dấu chấm, gạch dưới hoặc gạch ngang.",
            )
    elif not EMAIL_RE.fullmatch(normalized):
        raise HTTPException(400, "Nhập email hợp lệ.")
    if not isinstance(password, str) or not 10 <= len(password) <= 200 or "\x00" in password:
        raise HTTPException(400, "Mật khẩu cần từ 10 đến 200 ký tự.")
    if check_strength and len(set(password)) < 4:
        raise HTTPException(
            400,
            "Mật khẩu quá đơn giản. Hãy dùng ít nhất 10 ký tự có sự kết hợp chữ, số hoặc ký hiệu.",
        )
    if name is not None:
        cleaned_name = sanitize_text(name, 100)
        if not 1 <= len(cleaned_name) <= 100:
            raise HTTPException(400, "Họ tên cần từ 1 đến 100 ký tự.")
    return normalized


def ensure_auth_schema(db: sqlite3.Connection) -> None:
    """Khởi tạo và nâng cấp schema Auth/RBAC an toàn (idempotent), không mất dữ liệu cũ."""
    db.executescript(
        """
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS users(
            id TEXT PRIMARY KEY,
            email TEXT UNIQUE NOT NULL,
            name TEXT NOT NULL,
            salt BLOB NOT NULL DEFAULT X'',
            password BLOB NOT NULL DEFAULT X'',
            role TEXT NOT NULL CHECK(role IN ('admin','member','USER','DEV','ADMIN'))
        );
        CREATE TABLE IF NOT EXISTS sessions(
            token TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            expires INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS invites(
            token TEXT PRIMARY KEY,
            role TEXT NOT NULL,
            expires INTEGER NOT NULL,
            email TEXT,
            used INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS attempts(
            key TEXT PRIMARY KEY,
            count INTEGER NOT NULL,
            started INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS auth_rate_limits(
            key TEXT PRIMARY KEY,
            count INTEGER NOT NULL,
            started INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS access_requests(
            id TEXT PRIMARY KEY,
            dev_user_id TEXT NOT NULL,
            reason TEXT NOT NULL,
            status TEXT NOT NULL
                CHECK(status IN ('PENDING','APPROVED','REJECTED','REVOKED','EXPIRED')),
            requested_at INTEGER NOT NULL,
            reviewed_by TEXT,
            reviewed_at INTEGER,
            review_note TEXT NOT NULL DEFAULT '',
            expires_at INTEGER,
            revoked_at INTEGER
        );
        CREATE INDEX IF NOT EXISTS idx_access_requests_dev
            ON access_requests(dev_user_id, status, requested_at DESC);
        CREATE TABLE IF NOT EXISTS audit_logs(
            id TEXT PRIMARY KEY,
            actor_id TEXT,
            actor_email TEXT NOT NULL DEFAULT '',
            actor_role TEXT NOT NULL,
            action TEXT NOT NULL,
            target_type TEXT NOT NULL,
            target_id TEXT NOT NULL DEFAULT '',
            metadata_json TEXT NOT NULL DEFAULT '{}',
            ip_address TEXT NOT NULL DEFAULT '',
            created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action, created_at DESC);
        """
    )

    user_cols = {row[1] for row in db.execute("PRAGMA table_info(users)").fetchall()}
    user_migrations: list[tuple[str, str]] = [
        ("password_hash", "TEXT NOT NULL DEFAULT ''"),
        ("password_algo", "TEXT NOT NULL DEFAULT 'scrypt'"),
        ("rbac_role", "TEXT NOT NULL DEFAULT 'USER'"),
        ("school", "TEXT NOT NULL DEFAULT ''"),
        ("subject", "TEXT NOT NULL DEFAULT ''"),
        ("bio", "TEXT NOT NULL DEFAULT ''"),
        ("created_at", "INTEGER NOT NULL DEFAULT 0"),
        ("updated_at", "INTEGER NOT NULL DEFAULT 0"),
        ("is_active", "INTEGER NOT NULL DEFAULT 1"),
        ("disabled_reason", "TEXT NOT NULL DEFAULT ''"),
        ("disabled_at", "INTEGER NOT NULL DEFAULT 0"),
        ("last_login_at", "INTEGER NOT NULL DEFAULT 0"),
        ("last_login_ip", "TEXT NOT NULL DEFAULT ''"),
        ("failed_login_count", "INTEGER NOT NULL DEFAULT 0"),
        ("last_failed_login_at", "INTEGER NOT NULL DEFAULT 0"),
    ]
    added_rbac = False
    for col, spec in user_migrations:
        if col not in user_cols:
            db.execute(f"ALTER TABLE users ADD COLUMN {col} {spec}")
            if col == "rbac_role":
                added_rbac = True
    if added_rbac:
        db.execute(
            """
            UPDATE users
            SET rbac_role = CASE
                WHEN UPPER(role) = 'ADMIN' THEN 'ADMIN'
                WHEN UPPER(role) = 'DEV' THEN 'DEV'
                ELSE 'USER'
            END,
            password_algo = CASE
                WHEN password_hash LIKE '$argon2%' THEN 'argon2id'
                ELSE 'scrypt'
            END
            """
        )

    session_cols = {row[1] for row in db.execute("PRAGMA table_info(sessions)").fetchall()}
    for col, spec in (
        ("csrf_token_hash", "TEXT NOT NULL DEFAULT ''"),
        ("revoked", "INTEGER NOT NULL DEFAULT 0"),
        ("created_at", "INTEGER NOT NULL DEFAULT 0"),
    ):
        if col not in session_cols:
            db.execute(f"ALTER TABLE sessions ADD COLUMN {col} {spec}")


def public_user_from_row(row: sqlite3.Row, *, legacy_team_role: bool = False) -> dict[str, Any]:
    """Trích xuất dữ liệu tài khoản an toàn (tuyệt đối không trả password_hash/salt/token)."""
    keys = set(row.keys())
    raw_rbac = row["rbac_role"] if "rbac_role" in keys and row["rbac_role"] else row["role"]
    rbac_role = normalize_rbac_role(raw_rbac)
    role_value = legacy_role_for_rbac(rbac_role) if legacy_team_role else rbac_role
    is_active = (
        bool(int(row["is_active"]))
        if "is_active" in keys and row["is_active"] is not None
        else True
    )
    failed_count = int(row["failed_login_count"] or 0) if "failed_login_count" in keys else 0
    active_sessions = int(row["active_sessions"] or 0) if "active_sessions" in keys else 0
    if not is_active:
        risk_level = "disabled"
    elif failed_count >= 3 or active_sessions >= 4:
        risk_level = "warning"
    else:
        risk_level = "normal"
    return {
        "id": row["id"],
        "email": row["email"],
        "name": row["name"],
        "role": role_value,
        "rbacRole": rbac_role,
        "school": row["school"] if "school" in keys else "",
        "subject": row["subject"] if "subject" in keys else "",
        "bio": row["bio"] if "bio" in keys else "",
        "createdAt": int(row["created_at"] or 0) if "created_at" in keys else 0,
        "updatedAt": int(row["updated_at"] or 0) if "updated_at" in keys else 0,
        "isActive": is_active,
        "disabledReason": str(row["disabled_reason"] or "") if "disabled_reason" in keys else "",
        "disabledAt": int(row["disabled_at"] or 0) if "disabled_at" in keys else 0,
        "lastLoginAt": int(row["last_login_at"] or 0) if "last_login_at" in keys else 0,
        "lastLoginIp": str(row["last_login_ip"] or "") if "last_login_ip" in keys else "",
        "failedLoginCount": failed_count,
        "lastFailedLoginAt": (
            int(row["last_failed_login_at"] or 0) if "last_failed_login_at" in keys else 0
        ),
        "activeSessions": active_sessions,
        "riskLevel": risk_level,
    }


class AuthRBACStore:
    """Kho lưu trữ xác thực, hồ sơ cá nhân, RBAC, yêu cầu DEV và Audit Log trên SQLite."""

    def __init__(
        self,
        directory: Path,
        *,
        clock=time.time,
        legacy_team_role: bool = False,
        seed_env_admin: bool = True,
    ):
        directory.mkdir(parents=True, exist_ok=True)
        self.file = directory / "accounts.sqlite"
        self.clock = clock
        self.legacy_team_role = legacy_team_role
        with self.connect() as db:
            ensure_auth_schema(db)
        if seed_env_admin:
            self.seed_admin_from_env()

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.file, timeout=5)
        db.row_factory = sqlite3.Row
        try:
            with db:
                yield db
        finally:
            db.close()

    def _public(self, row: sqlite3.Row | None) -> dict[str, Any] | None:
        if row is None:
            return None
        return public_user_from_row(row, legacy_team_role=self.legacy_team_role)

    def _record_audit(
        self,
        db: sqlite3.Connection,
        *,
        actor_id: str | None,
        actor_email: str,
        actor_role: str,
        action: str,
        target_type: str,
        target_id: str = "",
        metadata: dict[str, Any] | None = None,
        ip_address: str = "",
    ) -> dict[str, Any]:
        entry_id = uuid4().hex
        now = int(self.clock())
        payload = json.dumps(metadata or {}, ensure_ascii=False)
        db.execute(
            """
            INSERT INTO audit_logs(
                id, actor_id, actor_email, actor_role, action,
                target_type, target_id, metadata_json, ip_address, created_at
            ) VALUES(?,?,?,?,?,?,?,?,?,?)
            """,
            (
                entry_id,
                actor_id,
                actor_email,
                normalize_rbac_role(actor_role) if actor_role != "SYSTEM" else "SYSTEM",
                action,
                target_type,
                target_id,
                payload,
                sanitize_text(ip_address, 64),
                now,
            ),
        )
        return {
            "id": entry_id,
            "actorId": actor_id,
            "actorEmail": actor_email,
            "actorRole": actor_role,
            "action": action,
            "targetType": target_type,
            "targetId": target_id,
            "metadata": metadata or {},
            "ipAddress": sanitize_text(ip_address, 64),
            "createdAt": now,
        }

    def _consume_rate_limit(
        self,
        db: sqlite3.Connection,
        bucket: str,
        limit: int,
        window_seconds: int,
        message: str,
    ) -> None:
        key = digest(bucket)
        now = int(self.clock())
        row = db.execute(
            "SELECT count, started FROM auth_rate_limits WHERE key=?", (key,)
        ).fetchone()
        if row and now - int(row["started"]) < window_seconds and int(row["count"]) >= limit:
            raise HTTPException(429, message)
        if not row or now - int(row["started"]) >= window_seconds:
            db.execute("INSERT OR REPLACE INTO auth_rate_limits VALUES(?,1,?)", (key, now))
        else:
            db.execute("UPDATE auth_rate_limits SET count=count+1 WHERE key=?", (key,))

    def _clear_rate_limit(self, db: sqlite3.Connection, bucket: str) -> None:
        db.execute("DELETE FROM auth_rate_limits WHERE key=?", (digest(bucket),))

    def seed_admin_from_env(self) -> dict[str, Any] | None:
        """Khởi tạo hoặc đồng bộ tài khoản ADMIN từ biến môi trường MACH_ADMIN_EMAIL/PASSWORD."""
        raw_email = os.environ.get("MACH_ADMIN_EMAIL", "").strip()
        raw_password = os.environ.get("MACH_ADMIN_PASSWORD", "")
        raw_name = os.environ.get("MACH_ADMIN_NAME", "").strip() or "Quản trị viên"
        if not raw_email or not raw_password:
            return None
        email = validate_identity(raw_email, raw_password, raw_name, allow_username=True)
        now = int(self.clock())
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
            if row:
                matched, needs_rehash = verify_password_with_rehash(
                    raw_password,
                    password_hash=row["password_hash"],
                    legacy_salt=row["salt"],
                    legacy_password=row["password"],
                )
                db.execute(
                    "UPDATE users SET role='admin', rbac_role='ADMIN', updated_at=? WHERE id=?",
                    (now, row["id"]),
                )
                if not matched or needs_rehash:
                    new_hash = hash_password_argon2id(raw_password)
                    db.execute(
                        "UPDATE users SET password_hash=?, password_algo='argon2id', "
                        "salt=X'', password=X'', updated_at=? WHERE id=?",
                        (new_hash, now, row["id"]),
                    )
                    if not matched:
                        db.execute("DELETE FROM sessions WHERE user_id=?", (row["id"],))
                refreshed = db.execute("SELECT * FROM users WHERE id=?", (row["id"],)).fetchone()
                return self._public(refreshed)
            user_id = uuid4().hex
            new_hash = hash_password_argon2id(raw_password)
            db.execute(
                """
                INSERT INTO users(
                    id, email, name, salt, password, role,
                    password_hash, password_algo, rbac_role,
                    school, subject, bio, created_at, updated_at
                ) VALUES(?,?,?,X'',X'','admin',?,'argon2id','ADMIN','','','',?,?)
                """,
                (user_id, email, sanitize_text(raw_name, 100), new_hash, now, now),
            )
            self._record_audit(
                db,
                actor_id=user_id,
                actor_email=email,
                actor_role="SYSTEM",
                action="ADMIN_SEEDED",
                target_type="user",
                target_id=user_id,
                metadata={"source": "env"},
            )
            created = db.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone()
            return self._public(created)

    def _new_session(self, db: sqlite3.Connection, user_id: str) -> tuple[str, str]:
        token = secrets.token_urlsafe(32)
        csrf_token = secrets.token_urlsafe(32)
        now = int(self.clock())
        db.execute("DELETE FROM sessions WHERE expires<=? OR revoked=1", (now,))
        db.execute(
            """
            INSERT INTO sessions(token, user_id, expires, csrf_token_hash, revoked, created_at)
            VALUES(?,?,?,?,0,?)
            """,
            (digest(token), user_id, now + SESSION_SECONDS, digest(csrf_token), now),
        )
        return token, csrf_token

    def register(
        self,
        email: str,
        password: str,
        name: str,
        ip_address: str = "unknown",
    ) -> tuple[dict[str, Any], str, str]:
        """Đăng ký tài khoản cá nhân mới (Argon2id, rate-limit theo IP, chống leo thang quyền)."""
        normalized_email = validate_identity(
            email, password, name, allow_username=False, check_strength=True
        )
        cleaned_name = sanitize_text(name, 100)
        now = int(self.clock())
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            self._consume_rate_limit(
                db,
                f"register:ip:{ip_address}",
                limit=5,
                window_seconds=900,
                message="Đăng ký quá nhiều lần từ địa chỉ này. Thử lại sau 15 phút.",
            )
            exists = db.execute("SELECT 1 FROM users WHERE email=?", (normalized_email,)).fetchone()
            if exists:
                # Thông báo an toàn, tránh xác nhận thẳng email đã tồn tại.
                raise HTTPException(
                    409,
                    "Không thể hoàn tất đăng ký với thông tin này. "
                    "Kiểm tra lại hoặc thử đăng nhập.",
                )
            has_any_user = db.execute("SELECT 1 FROM users LIMIT 1").fetchone() is not None
            first_user_admin = (not has_any_user) and (not is_production_env())
            rbac_role = "ADMIN" if first_user_admin else "USER"
            legacy_role = legacy_role_for_rbac(rbac_role)
            user_id = uuid4().hex
            pw_hash = hash_password_argon2id(password)
            db.execute(
                """
                INSERT INTO users(
                    id, email, name, salt, password, role,
                    password_hash, password_algo, rbac_role,
                    school, subject, bio, created_at, updated_at
                ) VALUES(?,?,?,X'',X'',?,?, 'argon2id', ?, '', '', '', ?, ?)
                """,
                (
                    user_id,
                    normalized_email,
                    cleaned_name,
                    legacy_role,
                    pw_hash,
                    rbac_role,
                    now,
                    now,
                ),
            )
            token, csrf_token = self._new_session(db, user_id)
            self._record_audit(
                db,
                actor_id=user_id,
                actor_email=normalized_email,
                actor_role=rbac_role,
                action="FIRST_USER_ADMIN_BOOTSTRAPPED" if first_user_admin else "USER_REGISTERED",
                target_type="user",
                target_id=user_id,
                metadata={"role": rbac_role, "production": is_production_env()},
                ip_address=ip_address,
            )
            row = db.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone()
            public = self._public(row)
            assert public is not None
            return public, token, csrf_token

    def login(
        self,
        email: str,
        password: str,
        ip_address: str = "unknown",
        *,
        allow_username: bool = True,
    ) -> tuple[dict[str, Any], str, str]:
        """Đăng nhập an toàn với rate-limit, timing-safe Argon2id và auto-rehash scrypt cũ."""
        normalized_email = validate_identity(email, password, allow_username=allow_username)
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            self._consume_rate_limit(
                db,
                f"login:ip:{ip_address}",
                limit=25,
                window_seconds=600,
                message="Đăng nhập sai nhiều lần. Thử lại sau 10 phút.",
            )
            self._consume_rate_limit(
                db,
                f"login:id:{ip_address}\0{normalized_email}",
                limit=10,
                window_seconds=600,
                message="Đăng nhập sai nhiều lần. Thử lại sau 10 phút.",
            )
            row = db.execute("SELECT * FROM users WHERE email=?", (normalized_email,)).fetchone()

        matched, needs_rehash = verify_password_with_rehash(
            password,
            password_hash=row["password_hash"] if row else None,
            legacy_salt=row["salt"] if row else None,
            legacy_password=row["password"] if row else None,
        )
        if not row or not matched:
            if row:
                fail_now = int(self.clock())
                with self.connect() as db:
                    db.execute("BEGIN IMMEDIATE")
                    db.execute(
                        """
                        UPDATE users
                        SET failed_login_count = COALESCE(failed_login_count, 0) + 1,
                            last_failed_login_at = ?
                        WHERE id = ?
                        """,
                        (fail_now, row["id"]),
                    )
                    updated_fail = db.execute(
                        "SELECT failed_login_count, email, rbac_role, role FROM users WHERE id = ?",
                        (row["id"],),
                    ).fetchone()
                    new_count = int(updated_fail["failed_login_count"] or 0) if updated_fail else 0
                    if updated_fail and new_count >= 3:
                        self._record_audit(
                            db,
                            actor_id=row["id"],
                            actor_email=updated_fail["email"],
                            actor_role=normalize_rbac_role(
                                updated_fail["rbac_role"] or updated_fail["role"]
                            ),
                            action="LOGIN_FAILED_ALERT",
                            target_type="user",
                            target_id=row["id"],
                            metadata={"failedCount": new_count},
                            ip_address=ip_address,
                        )
            kind = "Email" if "@" in normalized_email else "Tên tài khoản"
            raise HTTPException(401, f"{kind} hoặc mật khẩu chưa đúng.")

        now = int(self.clock())
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            latest = db.execute("SELECT * FROM users WHERE id=?", (row["id"],)).fetchone()
            if not latest:
                raise HTTPException(401, "Tài khoản không còn tồn tại.")
            if int(latest["is_active"] if latest["is_active"] is not None else 1) == 0:
                raise HTTPException(
                    403,
                    "Tài khoản này đang bị quản trị viên tạm khóa. "
                    "Vui lòng liên hệ quản trị viên để được hỗ trợ.",
                )
            # Chặn race condition nếu mật khẩu vừa đổi trong lúc băm
            if (latest["password_hash"] != row["password_hash"]) or (
                bytes(latest["password"]) != bytes(row["password"])
            ):
                raise HTTPException(401, "Mật khẩu đã đổi. Hãy đăng nhập lại.")
            if needs_rehash:
                upgraded = hash_password_argon2id(password)
                db.execute(
                    """
                    UPDATE users
                    SET password_hash=?, password_algo='argon2id',
                        salt=X'', password=X'', updated_at=?
                    WHERE id=?
                    """,
                    (upgraded, now, latest["id"]),
                )
                self._record_audit(
                    db,
                    actor_id=latest["id"],
                    actor_email=latest["email"],
                    actor_role=normalize_rbac_role(latest["rbac_role"] or latest["role"]),
                    action="PASSWORD_AUTO_REHASHED",
                    target_type="user",
                    target_id=latest["id"],
                    metadata={"from": row["password_algo"] or "scrypt", "to": "argon2id"},
                    ip_address=ip_address,
                )
            db.execute(
                """
                UPDATE users
                SET last_login_at = ?, last_login_ip = ?,
                    failed_login_count = 0, last_failed_login_at = 0
                WHERE id = ?
                """,
                (now, sanitize_text(ip_address, 80), latest["id"]),
            )
            latest = db.execute("SELECT * FROM users WHERE id=?", (latest["id"],)).fetchone()
            self._clear_rate_limit(db, f"login:id:{ip_address}\0{normalized_email}")
            token, csrf_token = self._new_session(db, latest["id"])
            public = self._public(latest)
            assert public is not None
            return public, token, csrf_token

    def session_user(self, token: str | None) -> tuple[dict[str, Any] | None, str]:
        """Trả về `(user_dict, csrf_token_hash)` nếu phiên hợp lệ và chưa hết hạn/thu hồi."""
        if not isinstance(token, str) or not token or len(token) > 128:
            return None, ""
        with self.connect() as db:
            row = db.execute(
                """
                SELECT users.*, sessions.csrf_token_hash AS session_csrf_hash
                FROM users
                JOIN sessions ON users.id = sessions.user_id
                WHERE sessions.token = ?
                  AND sessions.expires > ?
                  AND sessions.revoked = 0
                  AND COALESCE(users.is_active, 1) = 1
                """,
                (digest(token), int(self.clock())),
            ).fetchone()
            if not row:
                return None, ""
            return self._public(row), str(row["session_csrf_hash"] or "")

    def verify_csrf(self, session_csrf_hash: str, provided_csrf: str | None) -> bool:
        if not session_csrf_hash or not isinstance(provided_csrf, str) or not provided_csrf:
            return False
        return hmac.compare_digest(session_csrf_hash, digest(provided_csrf.strip()))

    def ensure_session_csrf(self, token: str | None, provided_csrf: str | None = None) -> str:
        """Đảm bảo phiên hợp lệ luôn có mã CSRF đồng bộ (tự cấp bù cho phiên cũ trước migration)."""
        if not isinstance(token, str) or not token or len(token) > 128:
            return ""
        token_hash = digest(token)
        now = int(self.clock())
        with self.connect() as db:
            row = db.execute(
                "SELECT csrf_token_hash FROM sessions "
                "WHERE token = ? AND expires > ? AND revoked = 0",
                (token_hash, now),
            ).fetchone()
            if not row:
                return ""
            existing_hash = str(row["csrf_token_hash"] or "")
            cleaned = provided_csrf.strip() if isinstance(provided_csrf, str) else ""
            if existing_hash and cleaned and hmac.compare_digest(existing_hash, digest(cleaned)):
                return cleaned
            fresh_csrf = secrets.token_urlsafe(32)
            db.execute(
                "UPDATE sessions SET csrf_token_hash = ? WHERE token = ?",
                (digest(fresh_csrf), token_hash),
            )
            return fresh_csrf

    def logout(self, token: str | None) -> None:
        if isinstance(token, str) and token:
            with self.connect() as db:
                db.execute("DELETE FROM sessions WHERE token=?", (digest(token),))

    def get_profile(self, user_id: str) -> dict[str, Any]:
        with self.connect() as db:
            row = db.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Không tìm thấy tài khoản.")
            public = self._public(row)
            assert public is not None
            return public

    def update_profile(
        self,
        user_id: str,
        *,
        name: str | None = None,
        school: str | None = None,
        subject: str | None = None,
        bio: str | None = None,
    ) -> dict[str, Any]:
        now = int(self.clock())
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Không tìm thấy tài khoản.")
            new_name = sanitize_text(name, 100) if name is not None else row["name"]
            if not 1 <= len(new_name) <= 100:
                raise HTTPException(400, "Họ tên cần từ 1 đến 100 ký tự.")
            new_school = sanitize_text(school, 120) if school is not None else row["school"]
            new_subject = sanitize_text(subject, 80) if subject is not None else row["subject"]
            new_bio = sanitize_text(bio, 300) if bio is not None else row["bio"]
            db.execute(
                """
                UPDATE users
                SET name=?, school=?, subject=?, bio=?, updated_at=?
                WHERE id=?
                """,
                (new_name, new_school, new_subject, new_bio, now, user_id),
            )
            updated = db.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone()
            public = self._public(updated)
            assert public is not None
            return public

    def change_password(
        self,
        user_id: str,
        current_password: str,
        new_password: str,
        current_session_token: str | None = None,
        ip_address: str = "",
    ) -> None:
        validate_identity("check@example.test", new_password, check_strength=True)
        now = int(self.clock())
        with self.connect() as db:
            row = db.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Không tìm thấy tài khoản.")
        matched, _ = verify_password_with_rehash(
            current_password,
            password_hash=row["password_hash"],
            legacy_salt=row["salt"],
            legacy_password=row["password"],
        )
        if not matched:
            raise HTTPException(401, "Mật khẩu hiện tại chưa đúng.")
        new_hash = hash_password_argon2id(new_password)
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            db.execute(
                """
                UPDATE users
                SET password_hash=?, password_algo='argon2id',
                    salt=X'', password=X'', updated_at=?
                WHERE id=?
                """,
                (new_hash, now, user_id),
            )
            if current_session_token:
                db.execute(
                    "DELETE FROM sessions WHERE user_id=? AND token!=?",
                    (user_id, digest(current_session_token)),
                )
            else:
                db.execute("DELETE FROM sessions WHERE user_id=?", (user_id,))
            self._record_audit(
                db,
                actor_id=user_id,
                actor_email=row["email"],
                actor_role=normalize_rbac_role(row["rbac_role"] or row["role"]),
                action="PASSWORD_CHANGED",
                target_type="user",
                target_id=user_id,
                ip_address=ip_address,
            )

    # ---------- RBAC: DEV Access Requests & Admin Governance ----------

    def _expire_stale_requests(self, db: sqlite3.Connection, now: int) -> None:
        db.execute(
            """
            UPDATE access_requests
            SET status='EXPIRED'
            WHERE status='APPROVED' AND expires_at IS NOT NULL AND expires_at <= ?
            """,
            (now,),
        )

    def _serialize_request(self, row: sqlite3.Row) -> dict[str, Any]:
        keys = set(row.keys())
        return {
            "id": row["id"],
            "devUserId": row["dev_user_id"],
            "devName": row["dev_name"] if "dev_name" in keys else "",
            "devEmail": row["dev_email"] if "dev_email" in keys else "",
            "reason": row["reason"],
            "status": row["status"],
            "requestedAt": int(row["requested_at"] or 0),
            "reviewedBy": row["reviewed_by"],
            "reviewerName": row["reviewer_name"] if "reviewer_name" in keys else "",
            "reviewedAt": int(row["reviewed_at"]) if row["reviewed_at"] is not None else None,
            "reviewNote": row["review_note"] or "",
            "expiresAt": int(row["expires_at"]) if row["expires_at"] is not None else None,
            "revokedAt": int(row["revoked_at"]) if row["revoked_at"] is not None else None,
        }

    def create_access_request(
        self,
        actor: dict[str, Any],
        reason: str,
        ip_address: str = "",
    ) -> dict[str, Any]:
        if actor["rbacRole"] != "DEV":
            raise HTTPException(403, "Chỉ tài khoản DEV mới gửi yêu cầu xin quyền xem tài khoản.")
        cleaned_reason = sanitize_text(reason, 500)
        if len(cleaned_reason) < 10:
            raise HTTPException(400, "Vui lòng nêu rõ lý do truy cập (tối thiểu 10 ký tự).")
        now = int(self.clock())
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            self._consume_rate_limit(
                db,
                f"access_req:{actor['id']}",
                limit=10,
                window_seconds=3600,
                message=(
                    "Bạn đã gửi quá nhiều yêu cầu trong giờ qua. Vui lòng chờ quản trị viên xử lý."
                ),
            )
            self._expire_stale_requests(db, now)
            pending = db.execute(
                "SELECT id FROM access_requests WHERE dev_user_id=? AND status='PENDING'",
                (actor["id"],),
            ).fetchone()
            if pending:
                raise HTTPException(
                    409, "Bạn đang có một yêu cầu chờ duyệt. Hãy chờ quản trị viên phản hồi."
                )
            req_id = uuid4().hex
            db.execute(
                """
                INSERT INTO access_requests(
                    id, dev_user_id, reason, status, requested_at
                ) VALUES(?,?,?,'PENDING',?)
                """,
                (req_id, actor["id"], cleaned_reason, now),
            )
            self._record_audit(
                db,
                actor_id=actor["id"],
                actor_email=actor["email"],
                actor_role="DEV",
                action="DEV_REQUEST_ACCESS",
                target_type="access_request",
                target_id=req_id,
                metadata={"reason": cleaned_reason},
                ip_address=ip_address,
            )
            row = db.execute(
                """
                SELECT ar.*, u.name AS dev_name, u.email AS dev_email,
                       COALESCE(r.name, '') AS reviewer_name
                FROM access_requests ar
                JOIN users u ON u.id = ar.dev_user_id
                LEFT JOIN users r ON r.id = ar.reviewed_by
                WHERE ar.id = ?
                """,
                (req_id,),
            ).fetchone()
            return self._serialize_request(row)

    def list_my_access_requests(self, actor: dict[str, Any]) -> dict[str, Any]:
        if actor["rbacRole"] != "DEV":
            raise HTTPException(403, "Chỉ tài khoản DEV mới có quyền xem mục này.")
        now = int(self.clock())
        with self.connect() as db:
            self._expire_stale_requests(db, now)
            rows = db.execute(
                """
                SELECT ar.*, u.name AS dev_name, u.email AS dev_email,
                       COALESCE(r.name, '') AS reviewer_name
                FROM access_requests ar
                JOIN users u ON u.id = ar.dev_user_id
                LEFT JOIN users r ON r.id = ar.reviewed_by
                WHERE ar.dev_user_id = ?
                ORDER BY ar.requested_at DESC
                LIMIT 50
                """,
                (actor["id"],),
            ).fetchall()
            items = [self._serialize_request(r) for r in rows]
            active = next(
                (
                    item
                    for item in items
                    if item["status"] == "APPROVED"
                    and item["revokedAt"] is None
                    and (item["expiresAt"] is None or item["expiresAt"] > now)
                ),
                None,
            )
            return {"activeGrant": active, "requests": items}

    def list_all_access_requests(
        self, actor: dict[str, Any], *, status_filter: str | None = None
    ) -> list[dict[str, Any]]:
        if actor["rbacRole"] != "ADMIN":
            raise HTTPException(403, "Chỉ quản trị viên mới có quyền duyệt yêu cầu truy cập.")
        now = int(self.clock())
        with self.connect() as db:
            self._expire_stale_requests(db, now)
            query = """
                SELECT ar.*, u.name AS dev_name, u.email AS dev_email,
                       COALESCE(r.name, '') AS reviewer_name
                FROM access_requests ar
                JOIN users u ON u.id = ar.dev_user_id
                LEFT JOIN users r ON r.id = ar.reviewed_by
            """
            params: list[Any] = []
            if status_filter and status_filter.upper() in VALID_REQUEST_STATUSES:
                query += " WHERE ar.status = ?"
                params.append(status_filter.upper())
            query += " ORDER BY ar.requested_at DESC LIMIT 200"
            rows = db.execute(query, params).fetchall()
            return [self._serialize_request(r) for r in rows]

    def review_access_request(
        self,
        actor: dict[str, Any],
        request_id: str,
        decision: str,
        *,
        duration_hours: int | None = 24,
        note: str = "",
        ip_address: str = "",
    ) -> dict[str, Any]:
        if actor["rbacRole"] != "ADMIN":
            raise HTTPException(403, "Chỉ quản trị viên mới có quyền phê duyệt hoặc thu hồi.")
        if decision not in {"approve", "reject", "revoke"}:
            raise HTTPException(400, "Hành động duyệt không hợp lệ.")
        now = int(self.clock())
        cleaned_note = sanitize_text(note, 300)
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            self._expire_stale_requests(db, now)
            row = db.execute("SELECT * FROM access_requests WHERE id=?", (request_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Không tìm thấy yêu cầu truy cập.")
            current_status = row["status"]

            if decision == "approve":
                if current_status != "PENDING":
                    raise HTTPException(409, "Chỉ có thể phê duyệt yêu cầu đang chờ duyệt.")
                hours = max(1, min(168, int(duration_hours if duration_hours is not None else 24)))
                expires_at = now + hours * 3600
                db.execute(
                    """
                    UPDATE access_requests
                    SET status='APPROVED', reviewed_by=?, reviewed_at=?,
                        review_note=?, expires_at=?, revoked_at=NULL
                    WHERE id=?
                    """,
                    (actor["id"], now, cleaned_note, expires_at, request_id),
                )
                action_name = "ADMIN_APPROVE_ACCESS"
                meta = {
                    "devUserId": row["dev_user_id"],
                    "durationHours": hours,
                    "expiresAt": expires_at,
                    "note": cleaned_note,
                }
            elif decision == "reject":
                if current_status != "PENDING":
                    raise HTTPException(409, "Chỉ có thể từ chối yêu cầu đang chờ duyệt.")
                db.execute(
                    """
                    UPDATE access_requests
                    SET status='REJECTED', reviewed_by=?, reviewed_at=?, review_note=?
                    WHERE id=?
                    """,
                    (actor["id"], now, cleaned_note, request_id),
                )
                action_name = "ADMIN_REJECT_ACCESS"
                meta = {"devUserId": row["dev_user_id"], "note": cleaned_note}
            else:
                if current_status != "APPROVED":
                    raise HTTPException(409, "Chỉ có thể thu hồi quyền đang có hiệu lực.")
                db.execute(
                    """
                    UPDATE access_requests
                    SET status='REVOKED', reviewed_by=?, reviewed_at=?,
                        review_note=?, revoked_at=?
                    WHERE id=?
                    """,
                    (actor["id"], now, cleaned_note, now, request_id),
                )
                action_name = "ADMIN_REVOKE_ACCESS"
                meta = {"devUserId": row["dev_user_id"], "note": cleaned_note}

            self._record_audit(
                db,
                actor_id=actor["id"],
                actor_email=actor["email"],
                actor_role="ADMIN",
                action=action_name,
                target_type="access_request",
                target_id=request_id,
                metadata=meta,
                ip_address=ip_address,
            )
            updated = db.execute(
                """
                SELECT ar.*, u.name AS dev_name, u.email AS dev_email,
                       COALESCE(r.name, '') AS reviewer_name
                FROM access_requests ar
                JOIN users u ON u.id = ar.dev_user_id
                LEFT JOIN users r ON r.id = ar.reviewed_by
                WHERE ar.id = ?
                """,
                (request_id,),
            ).fetchone()
            return self._serialize_request(updated)

    def read_users_directory_for_dev(
        self, actor: dict[str, Any], ip_address: str = ""
    ) -> dict[str, Any]:
        """DEV chỉ được đọc danh sách tài khoản (ẩn mọi trường nhạy cảm) khi có phê duyệt hợp lệ."""
        if actor["rbacRole"] == "ADMIN":
            users = self.list_users_for_admin(actor)
            return {"readOnly": False, "grant": None, "users": users}
        if actor["rbacRole"] != "DEV":
            raise HTTPException(403, "Bạn không có quyền truy cập danh sách tài khoản.")
        now = int(self.clock())
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            self._expire_stale_requests(db, now)
            grant = db.execute(
                """
                SELECT ar.*, u.name AS dev_name, u.email AS dev_email,
                       COALESCE(r.name, '') AS reviewer_name
                FROM access_requests ar
                JOIN users u ON u.id = ar.dev_user_id
                LEFT JOIN users r ON r.id = ar.reviewed_by
                WHERE ar.dev_user_id = ?
                  AND ar.status = 'APPROVED'
                  AND ar.revoked_at IS NULL
                  AND (ar.expires_at IS NULL OR ar.expires_at > ?)
                ORDER BY ar.reviewed_at DESC
                LIMIT 1
                """,
                (actor["id"], now),
            ).fetchone()
            if not grant:
                self._record_audit(
                    db,
                    actor_id=actor["id"],
                    actor_email=actor["email"],
                    actor_role="DEV",
                    action="DEV_VIEW_USERS_DENIED",
                    target_type="users_directory",
                    target_id="directory",
                    metadata={"reason": "no_active_grant"},
                    ip_address=ip_address,
                )
                db.commit()
                raise HTTPException(
                    403,
                    "Bạn chưa được quản trị viên cấp quyền xem dữ liệu tài khoản "
                    "hoặc quyền đã hết hạn / bị thu hồi.",
                )
            rows = db.execute(
                """
                SELECT u.id, u.email, u.name, u.role, u.rbac_role, u.school, u.subject, u.bio,
                       u.created_at, u.updated_at, u.is_active, u.disabled_reason, u.disabled_at,
                       u.last_login_at, u.last_login_ip, u.failed_login_count,
                       u.last_failed_login_at,
                       (SELECT COUNT(*) FROM sessions s
                        WHERE s.user_id = u.id AND s.revoked = 0 AND s.expires > ?)
                       AS active_sessions
                FROM users u
                ORDER BY u.created_at DESC, u.email ASC
                """,
                (now,),
            ).fetchall()
            users = [public_user_from_row(r, legacy_team_role=False) for r in rows]
            self._record_audit(
                db,
                actor_id=actor["id"],
                actor_email=actor["email"],
                actor_role="DEV",
                action="DEV_VIEW_USERS",
                target_type="users_directory",
                target_id=grant["id"],
                metadata={"requestId": grant["id"], "resultCount": len(users)},
                ip_address=ip_address,
            )
            return {
                "readOnly": True,
                "grant": self._serialize_request(grant),
                "users": users,
            }

    def list_users_for_admin(self, actor: dict[str, Any]) -> list[dict[str, Any]]:
        if actor["rbacRole"] != "ADMIN":
            raise HTTPException(403, "Chỉ quản trị viên mới có quyền quản lý danh sách tài khoản.")
        now = int(self.clock())
        with self.connect() as db:
            rows = db.execute(
                """
                SELECT u.id, u.email, u.name, u.role, u.rbac_role, u.school, u.subject, u.bio,
                       u.created_at, u.updated_at, u.is_active, u.disabled_reason, u.disabled_at,
                       u.last_login_at, u.last_login_ip, u.failed_login_count,
                       u.last_failed_login_at,
                       (SELECT COUNT(*) FROM sessions s
                        WHERE s.user_id = u.id AND s.revoked = 0 AND s.expires > ?)
                       AS active_sessions
                FROM users u
                ORDER BY u.created_at DESC, u.email ASC
                """,
                (now,),
            ).fetchall()
            return [public_user_from_row(r, legacy_team_role=False) for r in rows]

    def list_users_for_admin_paginated(
        self,
        actor: dict[str, Any],
        *,
        q: str = "",
        role: str = "",
        status: str = "",
        page: int = 1,
        page_size: int = 10,
    ) -> dict[str, Any]:
        """Danh sách tài khoản có tìm kiếm, lọc, phân trang và chỉ số tổng quan."""
        if actor["rbacRole"] != "ADMIN":
            raise HTTPException(403, "Chỉ quản trị viên mới có quyền quản lý danh sách tài khoản.")
        now = int(self.clock())
        safe_page = max(1, int(page))
        safe_size = max(1, min(100, int(page_size)))
        q_clean = sanitize_text(q, 120).lower()
        role_clean = str(role or "").strip().upper()
        if role_clean not in VALID_RBAC_ROLES:
            role_clean = ""
        status_clean = str(status or "").strip().lower()
        if status_clean not in {"active", "disabled", "warning"}:
            status_clean = ""

        with self.connect() as db:
            self._expire_stale_requests(db, now)
            all_rows = db.execute(
                """
                SELECT u.id, u.email, u.name, u.role, u.rbac_role, u.school, u.subject, u.bio,
                       u.created_at, u.updated_at, u.is_active, u.disabled_reason, u.disabled_at,
                       u.last_login_at, u.last_login_ip, u.failed_login_count,
                       u.last_failed_login_at,
                       (SELECT COUNT(*) FROM sessions s
                        WHERE s.user_id = u.id AND s.revoked = 0 AND s.expires > ?)
                       AS active_sessions
                FROM users u
                ORDER BY u.created_at DESC, u.email ASC
                """,
                (now,),
            ).fetchall()
            pending_devs = int(
                db.execute(
                    "SELECT COUNT(*) FROM access_requests WHERE status = 'PENDING'"
                ).fetchone()[0]
            )

        all_users = [public_user_from_row(r, legacy_team_role=False) for r in all_rows]
        summary = {
            "total": len(all_users),
            "active": sum(1 for u in all_users if u["isActive"]),
            "disabled": sum(1 for u in all_users if not u["isActive"]),
            "admins": sum(1 for u in all_users if u["rbacRole"] == "ADMIN"),
            "devs": sum(1 for u in all_users if u["rbacRole"] == "DEV"),
            "users": sum(1 for u in all_users if u["rbacRole"] == "USER"),
            "atRisk": sum(1 for u in all_users if u["riskLevel"] == "warning"),
            "activeSessions": sum(int(u["activeSessions"] or 0) for u in all_users),
            "pendingDevRequests": pending_devs,
        }

        filtered: list[dict[str, Any]] = []
        for u in all_users:
            if role_clean and u["rbacRole"] != role_clean:
                continue
            if status_clean == "active" and not u["isActive"]:
                continue
            if status_clean == "disabled" and u["isActive"]:
                continue
            if status_clean == "warning" and u["riskLevel"] != "warning":
                continue
            if q_clean:
                haystack = " ".join(
                    [
                        u["name"],
                        u["email"],
                        u["school"],
                        u["subject"],
                        u["disabledReason"],
                    ]
                ).lower()
                if q_clean not in haystack:
                    continue
            filtered.append(u)

        if status_clean == "warning":
            filtered.sort(
                key=lambda item: (item["failedLoginCount"], item["activeSessions"]), reverse=True
            )

        total_filtered = len(filtered)
        total_pages = max(1, (total_filtered + safe_size - 1) // safe_size)
        clamped_page = min(safe_page, total_pages)
        start = (clamped_page - 1) * safe_size
        page_users = filtered[start : start + safe_size]

        return {
            "users": page_users,
            "pagination": {
                "page": clamped_page,
                "pageSize": safe_size,
                "total": total_filtered,
                "totalPages": total_pages,
            },
            "summary": summary,
        }

    def get_user_detail_for_admin(
        self,
        actor: dict[str, Any],
        target_user_id: str,
    ) -> dict[str, Any]:
        """Xem hồ sơ chi tiết + chỉ số bảo mật và 10 sự kiện kiểm toán gần nhất của 1 tài khoản."""
        if actor["rbacRole"] != "ADMIN":
            raise HTTPException(403, "Chỉ quản trị viên mới có quyền xem chi tiết tài khoản.")
        now = int(self.clock())
        with self.connect() as db:
            row = db.execute(
                """
                SELECT u.id, u.email, u.name, u.role, u.rbac_role, u.school, u.subject, u.bio,
                       u.created_at, u.updated_at, u.is_active, u.disabled_reason, u.disabled_at,
                       u.last_login_at, u.last_login_ip, u.failed_login_count,
                       u.last_failed_login_at,
                       (SELECT COUNT(*) FROM sessions s
                        WHERE s.user_id = u.id AND s.revoked = 0 AND s.expires > ?)
                       AS active_sessions
                FROM users u
                WHERE u.id = ?
                """,
                (now, target_user_id),
            ).fetchone()
            if not row:
                raise HTTPException(404, "Không tìm thấy tài khoản.")
            log_rows = db.execute(
                """
                SELECT * FROM audit_logs
                WHERE actor_id = ? OR target_id = ?
                ORDER BY created_at DESC, rowid DESC
                LIMIT 10
                """,
                (target_user_id, target_user_id),
            ).fetchall()

        recent_logs = []
        for lr in log_rows:
            try:
                meta = json.loads(lr["metadata_json"] or "{}")
            except json.JSONDecodeError:
                meta = {}
            recent_logs.append(
                {
                    "id": lr["id"],
                    "actorId": lr["actor_id"],
                    "actorEmail": lr["actor_email"],
                    "actorRole": lr["actor_role"],
                    "action": lr["action"],
                    "targetType": lr["target_type"],
                    "targetId": lr["target_id"],
                    "metadata": meta,
                    "ipAddress": lr["ip_address"],
                    "createdAt": int(lr["created_at"] or 0),
                }
            )
        return {
            "user": public_user_from_row(row, legacy_team_role=False),
            "recentLogs": recent_logs,
        }

    def update_user_role(
        self,
        actor: dict[str, Any],
        target_user_id: str,
        new_role: str,
        ip_address: str = "",
    ) -> dict[str, Any]:
        if actor["rbacRole"] != "ADMIN":
            raise HTTPException(403, "Chỉ quản trị viên mới có quyền thay đổi vai trò.")
        if target_user_id == actor["id"]:
            raise HTTPException(409, "Bạn không thể tự thay đổi vai trò của chính mình.")
        normalized = str(new_role or "").strip().upper()
        if normalized not in VALID_RBAC_ROLES:
            raise HTTPException(400, "Vai trò phải thuộc một trong ba giá trị: USER, DEV, ADMIN.")
        now = int(self.clock())
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            target = db.execute("SELECT * FROM users WHERE id=?", (target_user_id,)).fetchone()
            if not target:
                raise HTTPException(404, "Không tìm thấy tài khoản cần cập nhật.")
            old_rbac = normalize_rbac_role(target["rbac_role"] or target["role"])
            if old_rbac == "ADMIN" and normalized != "ADMIN":
                admin_count = db.execute(
                    "SELECT COUNT(*) FROM users "
                    "WHERE UPPER(rbac_role)='ADMIN' AND COALESCE(is_active, 1)=1"
                ).fetchone()[0]
                if admin_count <= 1:
                    raise HTTPException(
                        409, "Không thể hạ quyền quản trị viên cuối cùng của hệ thống."
                    )
            legacy_role = legacy_role_for_rbac(normalized)
            db.execute(
                "UPDATE users SET role=?, rbac_role=?, updated_at=? WHERE id=?",
                (legacy_role, normalized, now, target_user_id),
            )
            # Khi hạ DEV xuống USER, tự động thu hồi quyền xem tài khoản đang hiệu lực.
            if old_rbac == "DEV" and normalized == "USER":
                db.execute(
                    """
                    UPDATE access_requests
                    SET status='REVOKED', revoked_at=?, review_note='Tự động thu hồi do đổi vai trò'
                    WHERE dev_user_id=? AND status='APPROVED'
                    """,
                    (now, target_user_id),
                )
            self._record_audit(
                db,
                actor_id=actor["id"],
                actor_email=actor["email"],
                actor_role="ADMIN",
                action="ADMIN_CHANGE_ROLE",
                target_type="user",
                target_id=target_user_id,
                metadata={
                    "targetEmail": target["email"],
                    "oldRole": old_rbac,
                    "newRole": normalized,
                },
                ip_address=ip_address,
            )
            updated = db.execute("SELECT * FROM users WHERE id=?", (target_user_id,)).fetchone()
            return public_user_from_row(updated, legacy_team_role=False)

    def set_user_status(
        self,
        actor: dict[str, Any],
        target_user_id: str,
        *,
        is_active: bool,
        reason: str = "",
        ip_address: str = "",
    ) -> dict[str, Any]:
        """Khóa hoặc mở khóa tài khoản; khi khóa sẽ thu hồi sạch mọi phiên & quyền DEV đang mở."""
        if actor["rbacRole"] != "ADMIN":
            raise HTTPException(403, "Chỉ quản trị viên mới có quyền khóa hoặc mở khóa tài khoản.")
        if target_user_id == actor["id"]:
            raise HTTPException(409, "Bạn không thể tự khóa tài khoản của chính mình.")
        cleaned_reason = sanitize_text(reason, 300)
        if not is_active and len(cleaned_reason) < 5:
            raise HTTPException(400, "Vui lòng ghi rõ lý do khóa tài khoản (tối thiểu 5 ký tự).")
        now = int(self.clock())
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            target = db.execute("SELECT * FROM users WHERE id=?", (target_user_id,)).fetchone()
            if not target:
                raise HTTPException(404, "Không tìm thấy tài khoản.")
            target_role = normalize_rbac_role(target["rbac_role"] or target["role"])
            if not is_active and target_role == "ADMIN":
                active_admins = db.execute(
                    "SELECT COUNT(*) FROM users "
                    "WHERE UPPER(rbac_role)='ADMIN' AND COALESCE(is_active, 1)=1"
                ).fetchone()[0]
                if active_admins <= 1:
                    raise HTTPException(
                        409, "Không thể khóa quản trị viên hoạt động cuối cùng của hệ thống."
                    )
            revoked_sessions = 0
            if not is_active:
                cur = db.execute(
                    "UPDATE sessions SET revoked=1 WHERE user_id=? AND revoked=0",
                    (target_user_id,),
                )
                revoked_sessions = int(cur.rowcount or 0)
                db.execute(
                    """
                    UPDATE access_requests
                    SET status='REVOKED', revoked_at=?,
                        review_note='Tự động thu hồi do tài khoản bị khóa'
                    WHERE dev_user_id=? AND status='APPROVED'
                    """,
                    (now, target_user_id),
                )
                db.execute(
                    """
                    UPDATE users
                    SET is_active=0, disabled_reason=?, disabled_at=?, updated_at=?
                    WHERE id=?
                    """,
                    (cleaned_reason, now, now, target_user_id),
                )
            else:
                db.execute(
                    """
                    UPDATE users
                    SET is_active=1, disabled_reason='', disabled_at=0,
                        failed_login_count=0, last_failed_login_at=0, updated_at=?
                    WHERE id=?
                    """,
                    (now, target_user_id),
                )
            self._record_audit(
                db,
                actor_id=actor["id"],
                actor_email=actor["email"],
                actor_role="ADMIN",
                action="ADMIN_ENABLE_USER" if is_active else "ADMIN_DISABLE_USER",
                target_type="user",
                target_id=target_user_id,
                metadata={
                    "targetEmail": target["email"],
                    "reason": cleaned_reason,
                    "revokedSessions": revoked_sessions,
                },
                ip_address=ip_address,
            )
            updated = db.execute(
                """
                SELECT u.*, (SELECT COUNT(*) FROM sessions s
                             WHERE s.user_id = u.id AND s.revoked = 0 AND s.expires > ?)
                            AS active_sessions
                FROM users u WHERE u.id = ?
                """,
                (now, target_user_id),
            ).fetchone()
            return public_user_from_row(updated, legacy_team_role=False)

    def revoke_user_sessions(
        self,
        actor: dict[str, Any],
        target_user_id: str,
        *,
        ip_address: str = "",
    ) -> dict[str, Any]:
        """Buộc đăng xuất toàn bộ thiết bị đang mở của 1 tài khoản (không khóa tài khoản)."""
        if actor["rbacRole"] != "ADMIN":
            raise HTTPException(403, "Chỉ quản trị viên mới có quyền thu hồi phiên đăng nhập.")
        if target_user_id == actor["id"]:
            raise HTTPException(
                409, "Hãy dùng nút Đăng xuất để thoát khỏi phiên làm việc của chính bạn."
            )
        now = int(self.clock())
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            target = db.execute("SELECT * FROM users WHERE id=?", (target_user_id,)).fetchone()
            if not target:
                raise HTTPException(404, "Không tìm thấy tài khoản.")
            cur = db.execute(
                "UPDATE sessions SET revoked=1 WHERE user_id=? AND revoked=0 AND expires > ?",
                (target_user_id, now),
            )
            revoked_count = int(cur.rowcount or 0)
            self._record_audit(
                db,
                actor_id=actor["id"],
                actor_email=actor["email"],
                actor_role="ADMIN",
                action="ADMIN_REVOKE_SESSIONS",
                target_type="user",
                target_id=target_user_id,
                metadata={"targetEmail": target["email"], "revokedSessions": revoked_count},
                ip_address=ip_address,
            )
            return {"ok": True, "revokedSessions": revoked_count}

    def reset_user_password_by_admin(
        self,
        actor: dict[str, Any],
        target_user_id: str,
        *,
        ip_address: str = "",
    ) -> dict[str, Any]:
        """Cấp mật khẩu tạm 1 lần khi giáo viên quên mật khẩu (Argon2id, thu hồi phiên cũ)."""
        if actor["rbacRole"] != "ADMIN":
            raise HTTPException(403, "Chỉ quản trị viên mới có quyền đặt lại mật khẩu tài khoản.")
        if target_user_id == actor["id"]:
            raise HTTPException(
                409, "Hãy dùng mục Đổi mật khẩu trong Hồ sơ cá nhân cho tài khoản của bạn."
            )
        alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"
        temp_password = (
            "Exa"
            + "".join(secrets.choice(alphabet) for _ in range(9))
            + str(secrets.randbelow(90) + 10)
        )
        new_hash = hash_password_argon2id(temp_password)
        now = int(self.clock())
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            target = db.execute("SELECT * FROM users WHERE id=?", (target_user_id,)).fetchone()
            if not target:
                raise HTTPException(404, "Không tìm thấy tài khoản.")
            db.execute(
                """
                UPDATE users
                SET password_hash=?, password_algo='argon2id', salt=X'', password=X'',
                    failed_login_count=0, last_failed_login_at=0, updated_at=?
                WHERE id=?
                """,
                (new_hash, now, target_user_id),
            )
            cur = db.execute(
                "UPDATE sessions SET revoked=1 WHERE user_id=? AND revoked=0",
                (target_user_id,),
            )
            revoked_count = int(cur.rowcount or 0)
            self._record_audit(
                db,
                actor_id=actor["id"],
                actor_email=actor["email"],
                actor_role="ADMIN",
                action="ADMIN_RESET_PASSWORD",
                target_type="user",
                target_id=target_user_id,
                metadata={"targetEmail": target["email"], "revokedSessions": revoked_count},
                ip_address=ip_address,
            )
            return {
                "ok": True,
                "temporaryPassword": temp_password,
                "revokedSessions": revoked_count,
            }

    def list_audit_logs(
        self,
        actor: dict[str, Any],
        *,
        action_filter: str | None = None,
        limit: int = 100,
    ) -> list[dict[str, Any]]:
        if actor["rbacRole"] != "ADMIN":
            raise HTTPException(403, "Chỉ quản trị viên mới có quyền xem nhật ký kiểm toán.")
        capped = max(1, min(300, int(limit)))
        with self.connect() as db:
            query = "SELECT * FROM audit_logs"
            params: list[Any] = []
            if action_filter and action_filter.strip():
                query += " WHERE action = ?"
                params.append(action_filter.strip().upper())
            query += " ORDER BY created_at DESC, rowid DESC LIMIT ?"
            params.append(capped)
            rows = db.execute(query, params).fetchall()
            result = []
            for row in rows:
                try:
                    meta = json.loads(row["metadata_json"] or "{}")
                except json.JSONDecodeError:
                    meta = {}
                result.append(
                    {
                        "id": row["id"],
                        "actorId": row["actor_id"],
                        "actorEmail": row["actor_email"],
                        "actorRole": row["actor_role"],
                        "action": row["action"],
                        "targetType": row["target_type"],
                        "targetId": row["target_id"],
                        "metadata": meta,
                        "ipAddress": row["ip_address"],
                        "createdAt": int(row["created_at"] or 0),
                    }
                )
            return result
