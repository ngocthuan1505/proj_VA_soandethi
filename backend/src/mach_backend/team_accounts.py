"""Tài khoản nhóm theo lời mời (tích hợp Argon2id + auto-rehash scrypt cũ + RBAC/Audit)."""

import hashlib
import secrets
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException

from mach_backend.auth_rbac import (
    SESSION_SECONDS,
    digest,
    ensure_auth_schema,
    hash_password_argon2id,
    normalize_rbac_role,
    public_user_from_row,
    validate_identity,
    verify_password_with_rehash,
)


def password_hash(password, salt):
    """Giữ hàm scrypt cũ để tương thích ngược với test/tài khoản kế thừa."""
    return hashlib.scrypt(password.encode(), salt=salt, n=16384, r=8, p=1, dklen=64)


_DEFAULT_PASSWORD_HASH = password_hash


def identity(email, password, name=None, *, allow_username=False):
    return validate_identity(email, password, name, allow_username=allow_username)


class TeamAccounts:
    def __init__(self, directory: Path, *, clock=time.time):
        directory.mkdir(parents=True, exist_ok=True)
        self.file, self.clock = directory / "accounts.sqlite", clock
        with self.connect() as db:
            ensure_auth_schema(db)

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.file, timeout=5)
        db.row_factory = sqlite3.Row
        try:
            with db:
                yield db
        finally:
            db.close()

    def provision_developer(self, password: str | None = None):
        """Cấp quyền quản trị khi mật khẩu được cung cấp riêng lúc khởi động."""
        if password is not None and not 10 <= len(password) <= 200:
            raise RuntimeError("Mật khẩu quản trị máy chủ cần từ 10 đến 200 ký tự.")
        now = int(self.clock())
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute(
                "SELECT id,salt,password,password_hash FROM users WHERE email='dev_test'"
            ).fetchone()
            if password is None:
                if row:
                    raise RuntimeError("Hãy đặt MACH_TEAM_ADMIN_PASSWORD để mở máy chủ dùng chung.")
                return
            db.execute(
                "UPDATE users SET role='member', "
                "rbac_role=CASE WHEN rbac_role='DEV' THEN 'DEV' ELSE 'USER' END "
                "WHERE email!='dev_test'"
            )
            if row:
                db.execute(
                    "UPDATE users SET role='admin', rbac_role='ADMIN', updated_at=? WHERE id=?",
                    (now, row["id"]),
                )
                matched, needs_rehash = verify_password_with_rehash(
                    password,
                    password_hash=row["password_hash"],
                    legacy_salt=row["salt"],
                    legacy_password=row["password"],
                )
                if not matched or needs_rehash:
                    new_salt = secrets.token_bytes(16)
                    new_hash = hash_password_argon2id(password)
                    db.execute(
                        "UPDATE users SET salt=?, password=?, password_hash=?, "
                        "password_algo='argon2id', updated_at=? WHERE id=?",
                        (new_salt, new_hash.encode("utf-8"), new_hash, now, row["id"]),
                    )
                    if not matched:
                        db.execute("DELETE FROM sessions WHERE user_id=?", (row["id"],))
            else:
                new_salt = secrets.token_bytes(16)
                new_hash = hash_password_argon2id(password)
                db.execute(
                    """
                    INSERT INTO users(
                        id, email, name, salt, password, role,
                        password_hash, password_algo, rbac_role,
                        school, subject, bio, created_at, updated_at
                    ) VALUES(?,?,?,?,?,'admin',?,'argon2id','ADMIN','','','',?,?)
                    """,
                    (
                        uuid4().hex,
                        "dev_test",
                        "Quản trị viên",
                        new_salt,
                        new_hash.encode("utf-8"),
                        new_hash,
                        now,
                        now,
                    ),
                )
            db.execute("UPDATE invites SET role='member'")

    def invite(self, *, email=None, bootstrap=False):
        token = secrets.token_urlsafe(32)
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            if bootstrap and db.execute("SELECT 1 FROM users LIMIT 1").fetchone():
                raise HTTPException(409, "Đã có tài khoản; dùng lời mời của quản trị viên.")
            if bootstrap:
                db.execute("DELETE FROM invites WHERE role='admin'")
            db.execute(
                "INSERT INTO invites(token,role,expires,email) VALUES(?,?,?,?)",
                (
                    digest(token),
                    "admin" if bootstrap else "member",
                    int(self.clock()) + 86400,
                    email.strip().lower() if email else None,
                ),
            )
        return token

    @staticmethod
    def public(row):
        return public_user_from_row(row, legacy_team_role=True)

    def create(self, email, password, name, invite, *, with_session=False, with_csrf=False):
        email = identity(email, password, name)
        user_id = uuid4().hex
        now = int(self.clock())
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            invitation = db.execute(
                "SELECT * FROM invites WHERE token=? AND used=0 AND expires>?",
                (digest(invite), now),
            ).fetchone()
            if not invitation or invitation["email"] not in (None, email):
                raise HTTPException(400, "Lời mời không đúng, đã dùng hoặc hết hạn.")
            if db.execute("SELECT 1 FROM users WHERE email=?", (email,)).fetchone():
                raise HTTPException(409, "Email đã có tài khoản. Hãy đăng nhập.")
            bootstrap = (
                invitation["role"] == "admin"
                and not db.execute("SELECT 1 FROM users LIMIT 1").fetchone()
            )
            legacy_role = "admin" if bootstrap else "member"
            rbac_role = "ADMIN" if bootstrap else "USER"
            new_salt = secrets.token_bytes(16)
            pw_hash = hash_password_argon2id(password)
            db.execute(
                """
                INSERT INTO users(
                    id, email, name, salt, password, role,
                    password_hash, password_algo, rbac_role,
                    school, subject, bio, created_at, updated_at
                ) VALUES(?,?,?,?,?,?,?,'argon2id',?,'','','',?,?)
                """,
                (
                    user_id,
                    email,
                    name.strip(),
                    new_salt,
                    pw_hash.encode("utf-8"),
                    legacy_role,
                    pw_hash,
                    rbac_role,
                    now,
                    now,
                ),
            )
            db.execute("UPDATE invites SET used=1 WHERE token=?", (digest(invite),))
            current = self.public(
                db.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone()
            )
            if with_session:
                token, csrf_token = self.new_session_with_csrf(user_id, db)
                return (current, token, csrf_token) if with_csrf else (current, token)
            return current

    def login(self, email, password, address, *, with_session=False, with_csrf=False):
        email = identity(email, password, allow_username=True)
        key, now = digest(address + "\0" + email), int(self.clock())
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            rate = db.execute("SELECT * FROM attempts WHERE key=?", (key,)).fetchone()
            if rate and now - rate["started"] < 600 and rate["count"] >= 10:
                raise HTTPException(429, "Đăng nhập sai nhiều lần. Thử lại sau 10 phút.")
            if not rate or now - rate["started"] >= 600:
                db.execute("INSERT OR REPLACE INTO attempts VALUES(?,1,?)", (key, now))
            else:
                db.execute("UPDATE attempts SET count=count+1 WHERE key=?", (key,))
            row = db.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
        if password_hash is not _DEFAULT_PASSWORD_HASH:
            password_hash(password, row["salt"] if row and row["salt"] else b"\0" * 16)
        matched, needs_rehash = verify_password_with_rehash(
            password,
            password_hash=row["password_hash"] if row else None,
            legacy_salt=row["salt"] if row else None,
            legacy_password=row["password"] if row else None,
        )
        if not row or not matched:
            kind = "Email" if "@" in email else "Tên tài khoản"
            raise HTTPException(401, f"{kind} hoặc mật khẩu chưa đúng.")
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            latest = db.execute("SELECT * FROM users WHERE id=?", (row["id"],)).fetchone()
            # Không cấp phiên bằng mật khẩu cũ nếu người quản lý vừa reset khi đang băm.
            if (
                not latest
                or latest["password_hash"] != row["password_hash"]
                or bytes(latest["password"]) != bytes(row["password"])
            ):
                raise HTTPException(401, "Mật khẩu đã đổi. Hãy đăng nhập lại.")
            if needs_rehash:
                new_salt = secrets.token_bytes(16)
                upgraded = hash_password_argon2id(password)
                db.execute(
                    "UPDATE users SET password_hash=?, password_algo='argon2id', "
                    "salt=?, password=?, updated_at=? WHERE id=?",
                    (upgraded, new_salt, upgraded.encode("utf-8"), now, latest["id"]),
                )
                db.execute(
                    """
                    INSERT INTO audit_logs(
                        id, actor_id, actor_email, actor_role, action,
                        target_type, target_id, metadata_json, ip_address, created_at
                    ) VALUES(?,?,?,?,?,?,?,?,?,?)
                    """,
                    (
                        uuid4().hex,
                        latest["id"],
                        latest["email"],
                        normalize_rbac_role(latest["rbac_role"] or latest["role"]),
                        "PASSWORD_AUTO_REHASHED",
                        "user",
                        latest["id"],
                        '{"from":"scrypt","to":"argon2id"}',
                        str(address)[:64],
                        now,
                    ),
                )
                latest = db.execute("SELECT * FROM users WHERE id=?", (latest["id"],)).fetchone()
            db.execute("DELETE FROM attempts WHERE key=?", (key,))
            current = self.public(latest)
            if with_session:
                token, csrf_token = self.new_session_with_csrf(row["id"], db)
                return (current, token, csrf_token) if with_csrf else (current, token)
            return current

    def new_session_with_csrf(self, user_id, db=None) -> tuple[str, str]:
        if db is None:
            with self.connect() as connection:
                return self.new_session_with_csrf(user_id, connection)
        token = secrets.token_urlsafe(32)
        csrf_token = secrets.token_urlsafe(32)
        now = int(self.clock())
        db.execute("DELETE FROM sessions WHERE expires<=? OR revoked=1", (now,))
        db.execute(
            "INSERT INTO sessions(token,user_id,expires,csrf_token_hash,revoked,created_at) "
            "VALUES(?,?,?,?,0,?)",
            (digest(token), user_id, now + SESSION_SECONDS, digest(csrf_token), now),
        )
        return token, csrf_token

    def new_session(self, user_id, db=None):
        token, _ = self.new_session_with_csrf(user_id, db)
        return token

    def user(self, token):
        if not isinstance(token, str) or len(token) > 128:
            return None
        with self.connect() as db:
            row = db.execute(
                "SELECT users.* FROM users JOIN sessions ON users.id=sessions.user_id "
                "WHERE sessions.token=? AND sessions.expires>? AND sessions.revoked=0",
                (digest(token), int(self.clock())),
            ).fetchone()
            return self.public(row) if row else None

    def logout(self, token):
        if isinstance(token, str):
            with self.connect() as db:
                db.execute("DELETE FROM sessions WHERE token=?", (digest(token),))

    def administrator(self):
        with self.connect() as db:
            row = db.execute("SELECT * FROM users WHERE role='admin' LIMIT 1").fetchone()
            return self.public(row) if row else None

    def reset_password(self, email, password):
        """Chỉ CLI của người quản lý máy; đổi mật khẩu (Argon2id) và thu hồi mọi phiên."""
        email = identity(email, password, allow_username=True)
        new_salt = secrets.token_bytes(16)
        new_hash = hash_password_argon2id(password)
        now = int(self.clock())
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT id FROM users WHERE email=?", (email,)).fetchone()
            if not row:
                raise HTTPException(404, "Không tìm thấy tài khoản.")
            db.execute(
                "UPDATE users SET salt=?, password=?, password_hash=?, "
                "password_algo='argon2id', updated_at=? WHERE id=?",
                (new_salt, new_hash.encode("utf-8"), new_hash, now, row["id"]),
            )
            db.execute("DELETE FROM sessions WHERE user_id=?", (row["id"],))
            db.execute("DELETE FROM attempts")
