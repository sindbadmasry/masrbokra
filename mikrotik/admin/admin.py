#!/usr/bin/env python3
"""صفحة إدارة اشتراكات الهوت سبوت. لا تحتاج أي مكتبات: python3 admin.py ثم افتح http://127.0.0.1:8088"""
import argparse
import datetime as dt
import ipaddress
import json
import random
import re
import secrets
import socket
import time
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PAGE = Path(__file__).resolve().with_name("index.html")
SESSIONS = {}
SESSION_HOURS = 12
MB = 1048576


class ApiError(Exception):
    pass


# ---------- RouterOS API (المنفذ 8728) ----------
def encode_len(n):
    if n < 0x80:
        return bytes([n])
    if n < 0x4000:
        return (n | 0x8000).to_bytes(2, "big")
    if n < 0x200000:
        return (n | 0xC00000).to_bytes(3, "big")
    if n < 0x10000000:
        return (n | 0xE0000000).to_bytes(4, "big")
    return b"\xf0" + n.to_bytes(4, "big")


def decode(raw):
    for enc in ("utf-8", "cp1256"):  # Winbox القديم يحفظ العربي cp1256
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            pass
    return raw.decode("utf-8", "replace")


class Router:
    def __init__(self, host, port, user, password):
        try:
            self.sock = socket.create_connection((host, port), timeout=15)
        except OSError:
            raise ApiError("تعذر الاتصال بالراوتر. راجع العنوان، وفعّل خدمة api من IP > Services")
        try:
            self.cmd("/login", name=user, password=password)
        except ApiError:
            self.close()
            raise ApiError("الراوتر رفض الدخول. راجع اسم المستخدم وكلمة المرور")

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()

    def close(self):
        self.sock.close()

    def _read(self, n):
        buf = b""
        while len(buf) < n:
            try:
                part = self.sock.recv(n - len(buf))
            except OSError:
                part = b""
            if not part:
                raise ApiError("انقطع الاتصال بالراوتر")
            buf += part
        return buf

    def _word(self):
        b = self._read(1)[0]
        for mask, want, extra in ((0x80, 0, 0), (0xC0, 0x80, 1), (0xE0, 0xC0, 2), (0xF0, 0xE0, 3)):
            if b & mask == want:
                n = b & ~mask & 0xFF
                break
        else:
            n, extra = 0, 4
        for x in self._read(extra):
            n = n << 8 | x
        return decode(self._read(n))

    def cmd(self, path, *queries, **attrs):
        words = [path] + [f"={k.rstrip('_').replace('_', '-')}={v}" for k, v in attrs.items()] + list(queries)
        data = b"".join(encode_len(len(w.encode())) + w.encode() for w in words) + b"\0"
        try:
            self.sock.sendall(data)
        except OSError:
            raise ApiError("انقطع الاتصال بالراوتر")
        rows, error = [], None
        while True:
            sent = []
            while True:
                w = self._word()
                if not w:
                    break
                sent.append(w)
            if not sent:
                continue
            row = {}
            for w in sent[1:]:
                if w.startswith("="):
                    k, _, v = w[1:].partition("=")
                    row[k] = v
            if sent[0] == "!re":
                rows.append(row)
            elif sent[0] == "!trap":
                error = error or row.get("message", "خطأ")
            elif sent[0] == "!fatal":
                raise ApiError(" ".join(sent[1:]) or "أغلق الراوتر الاتصال")
            elif sent[0] == "!done":
                if error:
                    raise ApiError("رد الراوتر: " + error)
                return rows

    def set(self, path, id_, **attrs):
        return self.cmd(path, f"=.id={id_}", **attrs)


# ---------- بيانات الاشتراك داخل تعليق المستخدم ----------
def parse_comment(comment):
    prefix, mark, rest = (comment or "").partition("MQ|")
    tags = dict(p.split("=", 1) for p in rest.split("|") if "=" in p) if mark else {}
    return prefix, tags


def build_comment(prefix, tags):
    clean = {k: re.sub(r"[|\r\n]+", " ", str(v)).strip() for k, v in tags.items()}
    body = "".join(f"{k}={v}|" for k, v in clean.items() if v)
    return prefix + "MQ|" + body


def parse_state(source):
    used = {}
    for item in (source or "").split(";"):
        n, gap, name = item.partition(" ")
        if gap and n.isdigit() and name != "=period":
            used[name] = int(n)
    return used


def num(v, label, low=0, high=10 ** 9):
    try:
        n = int(float(v or 0))
    except (TypeError, ValueError, OverflowError):
        raise ApiError(f"{label}: اكتب رقماً صحيحاً")
    if not low <= n <= high:
        raise ApiError(f"{label}: القيمة خارج المسموح")
    return n


def load(r):
    script = {s["name"]: s.get("source", "") for s in r.cmd("/system/script/print", "?name=mq-state", "?name=mq-config", "?#|")}
    used = parse_state(script.get("mq-state"))
    slow = {a.get("address") for a in r.cmd("/ip/firewall/address-list/print", "?list=mq-slow")}
    online = {}
    for a in r.cmd("/ip/hotspot/active/print"):
        online.setdefault(a.get("user", ""), []).append(a)
    users = []
    for u in r.cmd("/ip/hotspot/user/print"):
        if u.get("name") == "default-trial" or u.get("default") == "true":
            continue
        _, t = parse_comment(u.get("comment"))
        here = online.get(u.get("name"), [])
        quota = int(t["quota"]) if t.get("quota", "").isdigit() else 0
        users.append({
            "id": u[".id"], "login": u.get("name", ""), "password": u.get("password", ""),
            "profile": u.get("profile", "default"), "disabled": u.get("disabled") == "true",
            "name": t.get("name", ""), "phone": t.get("phone", ""), "price": t.get("price", ""),
            "exp": t.get("exp", ""), "quota": quota, "used": round(used.get(u.get("name"), 0) / MB),
            "online": len(here), "uptime": here[0].get("uptime", "") if here else "",
            "slow": any(a.get("address") in slow for a in here),
        })
    packages = [{"id": p[".id"], "name": p.get("name", ""), "rate": p.get("rate-limit", ""),
                 "shared": p.get("shared-users", ""), "default": p.get("default") == "true"}
                for p in r.cmd("/ip/hotspot/user/profile/print")]
    hour = re.search(r"MQcfgHour (\d+)", script.get("mq-config", ""))
    return {"users": users, "packages": packages, "installed": "mq-state" in script,
            "hour": int(hour[1]) if hour else None}


def get_user(r, id_):
    rows = r.cmd("/ip/hotspot/user/print", f"?.id={id_}")
    if not rows:
        raise ApiError("المستخدم غير موجود. حدّث الصفحة")
    return rows[0]


def kick(r, login):
    for where in ("active", "cookie"):
        for a in r.cmd(f"/ip/hotspot/{where}/print", f"?user={login}"):
            try:
                r.set(f"/ip/hotspot/{where}/remove", a[".id"])
            except ApiError:
                pass  # خرج بنفسه في نفس اللحظة


def save_user(r, d):
    login = str(d.get("login", "")).strip()
    password = str(d.get("password", ""))
    if not re.fullmatch(r"[A-Za-z0-9._@:-]{1,40}", login):
        raise ApiError("اسم المستخدم: حروف إنجليزية وأرقام فقط بدون مسافات")
    if not re.fullmatch(r"[\x21-\x7e]{0,60}", password):
        raise ApiError("كلمة المرور: حروف إنجليزية وأرقام فقط بدون مسافات")
    exp = str(d.get("exp") or "")
    if exp:
        try:
            exp = dt.date.fromisoformat(exp).isoformat()
        except ValueError:
            raise ApiError("تاريخ الانتهاء غير صحيح")
    old = get_user(r, d["id"]) if d.get("id") else None
    prefix, tags = parse_comment(old.get("comment") if old else "")
    if old and not tags and prefix:
        prefix = prefix.rstrip() + " "
    tags.update(quota=num(d.get("quota"), "الرصيد اليومي") or "", exp=exp, name=d.get("name", ""),
                phone=d.get("phone", ""), price=d.get("price", ""))
    attrs = dict(name=login, password=password, profile=d.get("profile") or "default",
                 limit_bytes_total=0, comment=build_comment(prefix, tags))
    if old:
        r.set("/ip/hotspot/user/set", old[".id"], **attrs)
        if old.get("name") != login or old.get("profile") != attrs["profile"]:
            kick(r, old.get("name", ""))  # السرعة الجديدة تُطبق عند الدخول التالي
    else:
        r.cmd("/ip/hotspot/user/add", **attrs)


def renew(r, d):
    u = get_user(r, d.get("id"))
    days = num(d.get("days"), "عدد الأيام", 1, 3650)
    prefix, tags = parse_comment(u.get("comment"))
    start = dt.date.today()
    try:
        start = max(start, dt.date.fromisoformat(tags.get("exp", "")))
    except ValueError:
        pass
    tags["exp"] = (start + dt.timedelta(days=days)).isoformat()
    r.set("/ip/hotspot/user/set", u[".id"], disabled="no", comment=build_comment(prefix, tags))


def toggle(r, d):
    u = get_user(r, d.get("id"))
    off = bool(d.get("disabled"))
    r.set("/ip/hotspot/user/set", u[".id"], disabled="yes" if off else "no")
    if off:
        kick(r, u.get("name", ""))


def delete_user(r, d):
    u = get_user(r, d.get("id"))
    r.set("/ip/hotspot/user/remove", u[".id"])
    kick(r, u.get("name", ""))


def request_tick(r, what):
    """يطلب من mq-tick حفظ الاستهلاك أو تصفيره، وينتظر حتى ينفذ (دورته 30 ثانية)."""
    ip = str(ipaddress.ip_address("198.18.0.1") + random.randrange(100000))
    r.cmd("/ip/firewall/address-list/add", list="mq-req", address=ip, timeout="2m", comment=what)
    for _ in range(25):
        time.sleep(WAIT)
        if not r.cmd("/ip/firewall/address-list/print", "?list=mq-req", f"?address={ip}"):
            return
    raise ApiError("السكريبت لم يرد. شغّل mq-check في Terminal الراوتر")


WAIT = 2


def reset_user(r, d):
    request_tick(r, "reset:" + get_user(r, d.get("id")).get("name", ""))


def save_package(r, d):
    name, rate = str(d.get("name", "")).strip(), str(d.get("rate", "")).strip()
    if not name:
        raise ApiError("اكتب اسم الباقة")
    if rate and not re.fullmatch(r"\d+[kKmMgG]?/\d+[kKmMgG]?( .*)?", rate):
        raise ApiError("السرعة تُكتب رفع/تحميل مثل 1M/4M")
    attrs = {"name": name, "rate_limit": rate, "shared_users": num(d.get("shared") or 1, "عدد الأجهزة", 1, 1000)}
    if d.get("id"):
        r.set("/ip/hotspot/user/profile/set", d["id"], **attrs)
    else:
        r.cmd("/ip/hotspot/user/profile/add", **attrs)


def delete_package(r, d):
    rows = r.cmd("/ip/hotspot/user/profile/print", f"?.id={d.get('id')}")
    if rows and r.cmd("/ip/hotspot/user/print", f"?profile={rows[0].get('name')}"):
        raise ApiError("الباقة عليها مشتركون. انقلهم لباقة أخرى أولاً")
    r.set("/ip/hotspot/user/profile/remove", d.get("id"))


ACTIONS = {
    "user": save_user, "renew": renew, "toggle": toggle, "delete": delete_user, "reset": reset_user,
    "kick": lambda r, d: kick(r, get_user(r, d.get("id")).get("name", "")),
    "refresh": lambda r, d: request_tick(r, "save"),
    "package": save_package, "package-delete": delete_package, "data": lambda r, d: None,
}


# ---------- خادم الويب ----------
class Handler(BaseHTTPRequestHandler):
    server_version = "mq"
    timeout = 60

    def log_message(self, *_):
        pass

    def reply(self, code, body, ctype="application/json; charset=utf-8", cookie=None):
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Frame-Options", "DENY")
        if cookie:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()
        self.wfile.write(body)

    def sid(self):
        c = SimpleCookie(self.headers.get("Cookie", "")).get("mq")
        return c.value if c else ""

    def do_GET(self):
        if self.path.split("?")[0] == "/":
            self.reply(200, PAGE.read_bytes(), "text/html; charset=utf-8")
        else:
            self.reply(404, {"error": "غير موجود"})

    def do_POST(self):
        try:
            if "application/json" not in self.headers.get("Content-Type", ""):
                return self.reply(415, {"error": "طلب غير صحيح"})
            size = int(self.headers.get("Content-Length") or 0)
            d = json.loads(self.rfile.read(min(size, 65536)) or b"{}")
            if not isinstance(d, dict):
                raise ValueError
        except ValueError:
            return self.reply(400, {"error": "طلب غير صحيح"})
        action = self.path.removeprefix("/api/")
        try:
            if action == "login":
                login = (str(d.get("host", "")).strip(), num(d.get("port") or 8728, "المنفذ", 1, 65535),
                         str(d.get("user", "")), str(d.get("password", "")))
                with Router(*login) as r:
                    data = load(r)
                sid = secrets.token_urlsafe(32)
                SESSIONS[sid] = (time.time(), login)
                return self.reply(200, data, cookie=f"mq={sid}; HttpOnly; SameSite=Strict; Path=/")
            if action == "logout":
                SESSIONS.pop(self.sid(), None)
                return self.reply(200, {})
            born, login = SESSIONS.get(self.sid(), (0, None))
            if time.time() - born > SESSION_HOURS * 3600:
                SESSIONS.pop(self.sid(), None)
                return self.reply(401, {"error": "سجّل الدخول"})
            if action not in ACTIONS:
                return self.reply(404, {"error": "غير موجود"})
            with Router(*login) as r:
                ACTIONS[action](r, d)
                self.reply(200, load(r))
        except ApiError as e:
            self.reply(400, {"error": str(e)})


def main():
    p = argparse.ArgumentParser(description="إدارة اشتراكات الهوت سبوت")
    p.add_argument("--listen", default="127.0.0.1", help="0.0.0.0 لفتحها من أجهزة أخرى على نفس الشبكة")
    p.add_argument("--port", type=int, default=8088)
    a = p.parse_args()
    print(f"http://127.0.0.1:{a.port}")
    try:
        ThreadingHTTPServer((a.listen, a.port), Handler).serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
