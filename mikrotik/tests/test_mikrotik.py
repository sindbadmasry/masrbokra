"""python3 mikrotik/tests/test_mikrotik.py — راوتر وهمي يتكلم بروتوكول API الحقيقي."""
import datetime as dt
import json
import re
import socketserver
import sys
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "admin")]
import admin  # noqa: E402
import build  # noqa: E402

DB = {}


def seed():
    DB.clear()
    day = lambda n: (dt.date.today() + dt.timedelta(days=n)).isoformat()
    DB.update({
        "/system/script": [{".id": "*1", "name": "mq-state", "source": "20345 =period;1610612736 ahmed;2147483648 mona;"},
                           {".id": "*2", "name": "mq-config", "source": ":global MQcfgHour 22\r\n"}],
        "/ip/hotspot/user": [
            {".id": "*0", "name": "default-trial", "default": "true"},
            {".id": "*1", "name": "ahmed", "password": "1234", "profile": "4M", "disabled": "false", "comment": f"MQ|quota=3072|exp={day(20)}|name=أحمد سمير|phone=01000000001|price=150|"},
            {".id": "*2", "name": "mona", "password": "77", "profile": "4M", "disabled": "false", "comment": f"old note MQ|quota=2048|exp={day(2)}|name=منى عادل|"},
            {".id": "*3", "name": "cafe", "password": "9", "profile": "default", "disabled": "true", "comment": f"MQ|quota=5120|exp={day(-4)}|name=كافيه النيل|"},
            {".id": "*4", "name": "legacy", "password": "9", "profile": "default", "disabled": "false", "comment": "جار الدور الثاني"}],
        "/ip/hotspot/user/profile": [{".id": "*1", "name": "default", "default": "true", "shared-users": "1"}, {".id": "*2", "name": "4M", "rate-limit": "1M/4M", "shared-users": "1"}],
        "/ip/hotspot/active": [{".id": "*A", "user": "ahmed", "address": "10.5.50.2", "uptime": "1h2m"}, {".id": "*B", "user": "mona", "address": "10.5.50.3", "uptime": "3h"}],
        "/ip/hotspot/cookie": [{".id": "*C", "user": "ahmed"}],
        "/ip/firewall/address-list": [{".id": "*1", "list": "mq-slow", "address": "10.5.50.3"}],
    })


class FakeRouter(socketserver.StreamRequestHandler):
    def word(self):
        b = self.rfile.read(1)
        if not b:
            raise EOFError
        n, extra = b[0], 0
        if n >= 0xC0:
            n, extra = n & 0x1F, 2
        elif n >= 0x80:
            n, extra = n & 0x3F, 1
        for x in self.rfile.read(extra):
            n = n << 8 | x
        return self.rfile.read(n).decode()

    def say(self, *words):
        self.wfile.write(b"".join(admin.encode_len(len(w.encode())) + w.encode() for w in words) + b"\0")

    def handle(self):
        ok = False
        try:
            while True:
                words = []
                while (w := self.word()):
                    words.append(w)
                path, _, verb = words[0].rpartition("/")
                at = dict(w[1:].split("=", 1) for w in words[1:] if w[0] == "=")
                if words[0] == "/login":
                    ok = at == {"name": "admin", "password": "secret"}
                    self.say(*(["!done"] if ok else ["!trap", "=message=invalid user name or password (6)"]))
                    if not ok:
                        self.say("!done")
                    continue
                assert ok
                rows = DB[path]
                if verb == "print":
                    q = [w[1:].split("=", 1) for w in words[1:] if w[0] == "?" and w[1] != "#"]
                    test = any if "?#|" in words else all
                    hit = [r for r in rows if not q or test(r.get(k) == v for k, v in q)]
                    for r in hit:
                        self.say("!re", *(f"={k}={v}" for k, v in r.items()))
                    if not hit:
                        self.say("!empty")
                elif verb == "add":
                    if path == "/ip/firewall/address-list":  # mq-tick ينفذ الطلب ويحذفه
                        DB.setdefault("requests", []).append(at["comment"])
                    elif any(r["name"] == at["name"] for r in rows):
                        self.say("!trap", "=message=failure: already have user with this name")
                    else:
                        rows.append({".id": f"*{len(rows) + 50:X}", "disabled": "false", **at})
                elif verb == "set":
                    at["disabled"] = {"yes": "true", "no": "false"}.get(at.get("disabled"), None) or next(r for r in rows if r[".id"] == at[".id"]).get("disabled", "false")
                    next(r for r in rows if r[".id"] == at[".id"]).update(at)
                elif verb == "remove":
                    rows[:] = [r for r in rows if r[".id"] != at[".id"]]
                self.say("!done")
        except (EOFError, ConnectionError):
            pass


def serve(cls, handler):
    cls.daemon_threads = True
    s = cls(("127.0.0.1", 0), handler)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s.server_address[1]


class Admin(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        admin.WAIT = 0
        cls.router = serve(socketserver.ThreadingTCPServer, FakeRouter)
        cls.web = serve(admin.ThreadingHTTPServer, admin.Handler)

    def setUp(self):
        seed()
        self.cookie = ""
        self.assertEqual(self.login("secret")[0], 200)

    def post(self, action, **body):
        req = urllib.request.Request(f"http://127.0.0.1:{self.web}/api/{action}", json.dumps(body).encode(),
                                     {"Content-Type": "application/json", "Cookie": self.cookie})
        try:
            with urllib.request.urlopen(req) as r:
                self.cookie = (r.headers.get("Set-Cookie") or self.cookie).split(";")[0]
                return r.status, json.load(r)
        except urllib.error.HTTPError as e:
            return e.code, json.load(e)

    def login(self, password):
        return self.post("login", host="127.0.0.1", port=self.router, user="admin", password=password)

    def user(self, name):
        return next(u for u in DB["/ip/hotspot/user"] if u["name"] == name)

    def test_login_required(self):
        self.cookie = ""
        self.assertEqual(self.post("data")[0], 401)
        self.assertEqual(self.login("bad")[0], 400)

    def test_data(self):
        d = self.post("data")[1]
        u = {x["login"]: x for x in d["users"]}
        self.assertNotIn("default-trial", u)
        self.assertEqual((u["ahmed"]["used"], u["ahmed"]["quota"], u["ahmed"]["name"]), (1536, 3072, "أحمد سمير"))
        self.assertTrue(u["mona"]["slow"] and not u["ahmed"]["slow"])
        self.assertEqual((d["hour"], d["installed"]), (22, True))

    def test_add_and_errors(self):
        new = dict(login="sara", password="55", profile="4M", quota="1024", name="سارة|x", exp="2027-03-01")
        self.assertEqual(self.post("user", **new)[0], 200)
        self.assertEqual(self.user("sara")["comment"], "MQ|quota=1024|exp=2027-03-01|name=سارة x|")
        self.assertIn("already", self.post("user", **new)[1]["error"])
        for bad in ({"login": "a b"}, {"quota": "x"}, {"exp": "2027-13-01"}, {"login": ""}, {"quota": "inf"}):
            self.assertEqual(self.post("user", **{**new, "login": "z", **bad})[0], 400, bad)

    def test_edit_keeps_old_comment(self):
        for id_, name, want in (("*2", "mona", "old note MQ|quota=10|"), ("*4", "legacy", "جار الدور الثاني MQ|quota=10|")):
            self.post("user", id=id_, login=name, password="1", profile="4M", quota=10)
            self.assertEqual(self.user(name)["comment"], want)

    def test_renew(self):
        self.post("renew", id="*3", days=30)
        self.assertIn("exp=" + (dt.date.today() + dt.timedelta(30)).isoformat(), self.user("cafe")["comment"])
        self.assertEqual(self.user("cafe")["disabled"], "false")
        self.post("renew", id="*1", days=30)
        self.assertIn("exp=" + (dt.date.today() + dt.timedelta(50)).isoformat(), self.user("ahmed")["comment"])

    def test_stop_delete_reset(self):
        self.post("toggle", id="*1", disabled=True)
        self.assertEqual(self.user("ahmed")["disabled"], "true")
        self.assertEqual([a["user"] for a in DB["/ip/hotspot/active"]], ["mona"])
        self.assertEqual(DB["/ip/hotspot/cookie"], [])
        self.post("reset", id="*2")
        self.assertEqual(DB["requests"], ["reset:mona"])
        self.post("delete", id="*2")
        self.assertEqual(DB["/ip/hotspot/active"], [])

    def test_packages(self):
        self.assertEqual(self.post("package", name="8M", rate="2M/8M", shared="2")[0], 200)
        self.assertEqual(self.post("package", name="x", rate="fast")[0], 400)
        self.assertEqual(self.post("package-delete", id="*2")[0], 400)


class Scripts(unittest.TestCase):
    def test_installer_is_built_and_sources_survive(self):
        text = (ROOT / "install.rsc").read_text("utf-8")
        self.assertEqual(text, build.build())
        for name in ("mq-tick", "mq-check"):
            q = re.search(rf'name="{name}" policy=\S+ source="((?:\\.|[^"\\])*)"'.replace(r"\\.", r"\\[\s\S]"), text)[1]
            q = re.sub(r"\\\n +", "", q)
            q = re.sub(r"\\(.)", lambda m: {"r": "\r", "n": "\n"}.get(m[1], m[1]), q)
            self.assertEqual(q.replace("\r\n", "\n"), (ROOT / f"src/{name}.rsc").read_text().strip("\n"))

    def test_brackets(self):
        for f in [*ROOT.glob("*.rsc"), *ROOT.glob("src/*.rsc")]:
            src = re.sub(r"(?m)^\s*#.*$", "", f.read_text("utf-8"))
            src = re.sub(r'"(?:\\[\s\S]|[^"\\])*"', "S", src)
            stack = []
            for c in src:
                if c in "([{":
                    stack.append(c)
                elif c in ")]}":
                    self.assertTrue(stack and stack.pop() + c in ("()", "[]", "{}"), f.name)
            self.assertEqual((stack, '"' in src), ([], False), f.name)

    def test_day_number_formula(self):
        src = (ROOT / "src/mq-tick.rsc").read_text()
        formula = re.search(r":return (\(\(365.*)\n", src)[1].replace("$", "").replace("/", "//")

        def num(d):
            y, m = (d.year - 1, d.month + 12) if d.month < 3 else (d.year, d.month)
            return eval(formula, {"vY": y, "vM": m, "vN": d.day})
        d = dt.date(2025, 1, 1)
        for _ in range(6000):
            self.assertEqual(num(d + dt.timedelta(1)) - num(d), 1, d)
            d += dt.timedelta(1)


if __name__ == "__main__":
    unittest.main()
