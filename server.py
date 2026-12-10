#!/usr/bin/env python3
"""Local reader for a copied WhatsApp for Mac database (data/ChatStorage.sqlite).

Run: python3 server.py   then open http://localhost:8765
The database is opened read only. Nothing leaves this machine.
"""
import json
import mimetypes
import os
import posixpath
import shutil
import tempfile
import zipfile
import pathlib
import re
import sqlite3
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(ROOT, "data")
DB = os.path.join(DATA, "ChatStorage.sqlite")
CONTACTS_DB = os.path.join(DATA, "ContactsV2.sqlite")
MENTION = re.compile(r"@(\d{6,})")
JID = re.compile(r"\b(\d{6,})@(lid|s\.whatsapp\.net)\b")
STATIC = os.path.join(ROOT, "static")
APPLE_EPOCH = 978307200  # 2001-01-01 in Unix time
PORT = int(os.environ.get("PORT", "8765"))

# ZSESSIONTYPE: 0 person, 1 group, 4 community. 2 and 3 are status feeds.
VISIBLE_SESSIONS = (0, 1, 4)

KINDS = {
    0: "text", 1: "photo", 2: "video", 3: "audio", 4: "contact", 5: "location",
    6: "system", 7: "link", 8: "document", 10: "system", 11: "gif",
    14: "deleted", 15: "sticker", 46: "poll",
}


def connect(path=DB):
    uri = pathlib.Path(path).resolve().as_uri() + "?mode=ro"
    con = sqlite3.connect(uri, uri=True, check_same_thread=False)
    con.row_factory = sqlite3.Row
    return con


def unix(t):
    return None if t is None else int(t + APPLE_EPOCH)


def number_from_jid(jid):
    if jid and jid.endswith("@s.whatsapp.net"):
        return "+" + jid.split("@")[0]
    return None


class Store:
    def __init__(self):
        self.con = connect()
        self.names = self._names()
        self.avatars = self._avatars()

    def _names(self):
        names = {}
        q = self.con.execute
        for r in q("select ZJID, ZPUSHNAME from ZWAPROFILEPUSHNAME where ZPUSHNAME <> ''"):
            names[r[0]] = "~ " + r[1]
        for r in q("select ZCONTACTJID, ZPARTNERNAME from ZWACHATSESSION where ZPARTNERNAME <> ''"):
            names[r[0]] = r[1]
        # Address book names win. ZWAGROUPMEMBER name columns are encoded, so skip them.
        if os.path.isfile(CONTACTS_DB):
            c = connect(CONTACTS_DB)
            for full, given, biz, wid, lid in c.execute(
                    "select ZFULLNAME, ZGIVENNAME, ZBUSINESSNAME, ZWHATSAPPID, ZLID "
                    "from ZWAADDRESSBOOKCONTACT"):
                name = full or given or biz
                if name:
                    for jid in (wid, lid):
                        if jid:
                            names[jid] = name
            c.close()
        return names

    def _avatars(self):
        out = {}
        for jid, path in self.con.execute(
                "select ZJID, ZPATH from ZWAPROFILEPICTUREITEM where ZPATH like 'Media/Profile/%'"):
            for candidate in (path, path + ".jpg", path + ".thumb"):
                if os.path.isfile(os.path.join(DATA, candidate)):
                    out[jid] = candidate
                    break
        return out

    def name(self, jid):
        return self.names.get(jid) or number_from_jid(jid) or "Unknown"

    def mentions(self, text):
        def sub(m):
            for suffix in ("@lid", "@s.whatsapp.net"):
                n = self.names.get(m.group(1) + suffix)
                if n:
                    return "@" + n.lstrip("~ ")
            return m.group(0)
        text = JID.sub(lambda m: self.name(m.group(0)).lstrip("~ "), text)
        return MENTION.sub(sub, text)

    def chats(self):
        rows = self.con.execute(f"""
            select s.Z_PK id, s.ZPARTNERNAME name, s.ZCONTACTJID jid, s.ZSESSIONTYPE type,
                   s.ZARCHIVED archived, s.ZLASTMESSAGEDATE last,
                   count(m.Z_PK) n, min(m.ZMESSAGEDATE) first
            from ZWACHATSESSION s join ZWAMESSAGE m on m.ZCHATSESSION = s.Z_PK
            where s.ZSESSIONTYPE in ({",".join(map(str, VISIBLE_SESSIONS))}) and s.ZREMOVED = 0
            group by s.Z_PK order by s.ZLASTMESSAGEDATE desc""")
        latest = {r[0]: r for r in self.con.execute("""
            select chat, text, type, me from (
              select ZCHATSESSION chat, ZTEXT text, ZMESSAGETYPE type, ZISFROMME me,
                     row_number() over (partition by ZCHATSESSION
                                        order by ZMESSAGEDATE desc, Z_PK desc) rn
              from ZWAMESSAGE where ZMESSAGETYPE not in (6, 10)) where rn = 1""")}
        return [{
            "id": r["id"], "name": r["name"] or self.name(r["jid"]), "jid": r["jid"],
            "group": r["type"] != 0, "archived": bool(r["archived"]),
            "last": unix(r["last"]), "first": unix(r["first"]), "count": r["n"],
            "preview": self._preview(latest.get(r["id"])),
            "avatar": f"/avatar/{r['jid']}" if r["jid"] in self.avatars else None,
        } for r in rows]

    PREVIEW = {1: "Photo", 2: "Video", 3: "Voice message", 4: "Contact", 5: "Location",
               8: "Document", 11: "GIF", 14: "Deleted message", 15: "Sticker", 46: "Poll"}

    def _preview(self, row):
        if not row:
            return ""
        _, text, kind, me = row
        body = text if kind in (0, 7) and text else self.PREVIEW.get(kind, "Message")
        return (("You: " if me else "") + body.replace("\n", " "))[:120]

    def messages(self, chat_id):
        rows = self.con.execute("""
            select m.Z_PK id, m.ZMESSAGETYPE type, m.ZISFROMME me, m.ZMESSAGEDATE date,
                   m.ZTEXT text, m.ZSTARRED starred, m.ZFROMJID fromjid,
                   g.ZMEMBERJID memberjid,
                   i.ZTITLE title, i.ZFILESIZE size, i.ZMOVIEDURATION duration,
                   i.ZLATITUDE lat, i.ZLONGITUDE lon, i.ZVCARDNAME vcard, i.ZMEDIAURL url
            from ZWAMESSAGE m
            left join ZWAGROUPMEMBER g on g.Z_PK = m.ZGROUPMEMBER
            left join ZWAMEDIAITEM i on i.Z_PK = m.ZMEDIAITEM
            where m.ZCHATSESSION = ? order by m.ZMESSAGEDATE, m.Z_PK""", (chat_id,))
        out = []
        for r in rows:
            kind = KINDS.get(r["type"], "other")
            msg = {"id": r["id"], "kind": kind, "me": bool(r["me"]), "t": unix(r["date"])}
            if r["text"]:
                msg["text"] = self.mentions(r["text"])
            if r["starred"]:
                msg["starred"] = True
            if not r["me"] and r["memberjid"]:
                msg["from"] = self.name(r["memberjid"])
                msg["fromKey"] = r["memberjid"]
            if kind in ("photo", "video", "document", "link") and r["title"]:
                msg["title"] = r["title"]
            if kind in ("audio", "video") and r["duration"]:
                msg["duration"] = r["duration"]
            if kind in ("photo", "video", "audio", "document", "gif") and r["size"]:
                msg["size"] = r["size"]
            if kind == "location" and r["lat"]:
                msg["lat"], msg["lon"] = r["lat"], r["lon"]
            if kind == "contact" and r["vcard"] and not r["vcard"].endswith("="):
                msg["contact"] = r["vcard"]
            if kind == "other":
                msg["rawType"] = r["type"]
            out.append(msg)
        return out

    def search(self, q, limit=200):
        rows = self.con.execute("""
            select m.Z_PK id, m.ZCHATSESSION chat, m.ZMESSAGEDATE date, m.ZTEXT text,
                   m.ZISFROMME me, g.ZMEMBERJID memberjid
            from ZWAMESSAGE m
            join ZWACHATSESSION s on s.Z_PK = m.ZCHATSESSION
            left join ZWAGROUPMEMBER g on g.Z_PK = m.ZGROUPMEMBER
            where m.ZTEXT like ? and s.ZREMOVED = 0
            order by m.ZMESSAGEDATE desc limit ?""", (f"%{q}%", limit))
        return [{"id": r["id"], "chat": r["chat"], "t": unix(r["date"]), "text": r["text"],
                 "from": "You" if r["me"] else (self.name(r["memberjid"]) if r["memberjid"] else None)}
                for r in rows]


MAX_UPLOAD = 4 * 1024 ** 3  # 4 GB
DB_FILES = {f"{base}.sqlite{ext}" for base in ("ChatStorage", "ContactsV2") for ext in ("", "-wal", "-shm")}


class ImportError_(Exception):
    pass


def import_zip(zip_path):
    """Unpack the files the app needs from a zip into data/. Only known names are taken,
    so nothing in the zip can write outside data/ or plant other files."""
    with zipfile.ZipFile(zip_path) as z:
        entries = [i for i in z.infolist() if not i.is_dir() and "__MACOSX" not in i.filename]
        chat = [i for i in entries if posixpath.basename(i.filename) == "ChatStorage.sqlite"]
        if not chat:
            raise ImportError_("The zip has no ChatStorage.sqlite. Make it with the zip command shown on this page.")
        root = posixpath.dirname(chat[0].filename)
        prefix = root + "/" if root else ""

        stage = tempfile.mkdtemp(prefix="import-", dir=ROOT)
        try:
            os.makedirs(os.path.join(stage, "Media", "Profile"))
            for i in entries:
                if not i.filename.startswith(prefix):
                    continue
                rel = i.filename[len(prefix):]
                name = posixpath.basename(rel)
                if not name or name.startswith("."):
                    continue
                if rel in DB_FILES:
                    dest = os.path.join(stage, rel)
                elif posixpath.dirname(rel) in ("Media/Profile", "Profile"):
                    dest = os.path.join(stage, "Media", "Profile", name)
                else:
                    continue
                with z.open(i) as src, open(dest, "wb") as out:
                    shutil.copyfileobj(src, out, 1024 * 1024)

            with open(os.path.join(stage, "ChatStorage.sqlite"), "rb") as f:
                if f.read(16) != b"SQLite format 3\x00":
                    raise ImportError_("ChatStorage.sqlite in the zip is not a SQLite database.")
            try:
                test = connect(os.path.join(stage, "ChatStorage.sqlite"))
                test.execute("select count(*) from ZWAMESSAGE").fetchone()
                test.close()
            except sqlite3.Error as e:
                raise ImportError_(f"ChatStorage.sqlite could not be read ({e}). "
                                   "Quit WhatsApp on the source Mac and zip it again.")

            # Swap the new files in.
            os.makedirs(DATA, exist_ok=True)
            for name in DB_FILES:
                old = os.path.join(DATA, name)
                if os.path.exists(old):
                    os.remove(old)
            shutil.rmtree(os.path.join(DATA, "Media", "Profile"), ignore_errors=True)
            os.makedirs(os.path.join(DATA, "Media"), exist_ok=True)
            for name in os.listdir(stage):
                if name != "Media":
                    shutil.move(os.path.join(stage, name), os.path.join(DATA, name))
            shutil.move(os.path.join(stage, "Media", "Profile"), os.path.join(DATA, "Media", "Profile"))
        finally:
            shutil.rmtree(stage, ignore_errors=True)


class Handler(SimpleHTTPRequestHandler):
    store = None
    lock = threading.Lock()

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=STATIC, **kw)

    def log_message(self, fmt, *args):
        pass

    def send_json(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        url = urlparse(self.path)
        parts = url.path.strip("/").split("/")
        s = self.store
        if url.path == "/api/status":
            return self.send_json({"ready": s is not None})
        if url.path.startswith("/api/") and s is None:
            return self.send_json({"error": "No chats imported yet."}, 409)
        if url.path == "/api/chats":
            with self.lock:
                return self.send_json(s.chats())
        if len(parts) == 4 and parts[:2] == ["api", "chats"] and parts[3] == "messages":
            with self.lock:
                return self.send_json(s.messages(int(parts[2])))
        if url.path == "/api/search":
            q = parse_qs(url.query).get("q", [""])[0].strip()
            with self.lock:
                return self.send_json(s.search(q) if len(q) >= 2 else [])
        if parts[0] == "avatar" and len(parts) == 2:
            rel = s.avatars.get(parts[1]) if s else None
            if not rel:
                return self.send_error(404)
            with open(os.path.join(DATA, rel), "rb") as f:
                data = f.read()
            self.send_response(200)
            self.send_header("Content-Type", mimetypes.guess_type(rel)[0] or "image/jpeg")
            self.send_header("Cache-Control", "max-age=86400")
            self.end_headers()
            self.wfile.write(data)
            return
        return super().do_GET()

    def do_POST(self):
        if urlparse(self.path).path != "/api/import":
            return self.send_error(404)
        # Only this page may import. The custom header forces a CORS preflight that this
        # server never approves, and the Origin check refuses any other site.
        origin = self.headers.get("Origin", "")
        host_ok = urlparse(origin).hostname in ("localhost", "127.0.0.1") if origin else True
        if self.headers.get("X-Chat-Archive") != "import" or not host_ok:
            return self.send_json({"error": "Import refused."}, 403)
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0:
            return self.send_json({"error": "The upload was empty."}, 400)
        if length > MAX_UPLOAD:
            return self.send_json({"error": "The zip is larger than 4 GB."}, 413)

        fd, tmp = tempfile.mkstemp(suffix=".zip", prefix="upload-", dir=ROOT)
        try:
            with os.fdopen(fd, "wb") as out:
                left = length
                while left:
                    chunk = self.rfile.read(min(left, 1024 * 1024))
                    if not chunk:
                        raise ImportError_("The upload stopped before it finished.")
                    out.write(chunk)
                    left -= len(chunk)
            if not zipfile.is_zipfile(tmp):
                raise ImportError_("That file is not a zip.")
            with self.lock:
                old = Handler.store
                if old:
                    old.con.close()
                Handler.store = None
                try:
                    import_zip(tmp)
                finally:
                    if os.path.isfile(DB):
                        Handler.store = Store()
            chats = Handler.store.chats()
            return self.send_json({"ok": True, "chats": len(chats),
                                   "messages": sum(c["count"] for c in chats)})
        except ImportError_ as e:
            return self.send_json({"error": str(e)}, 400)
        except (zipfile.BadZipFile, OSError, sqlite3.Error) as e:
            return self.send_json({"error": f"Import failed: {e}"}, 500)
        finally:
            if os.path.exists(tmp):
                os.remove(tmp)


def main():
    if os.path.isfile(DB):
        Handler.store = Store()
        print(f"Reading {DB}")
    else:
        print("No chats imported yet. Drop a zip on the page to import one.")
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"Open http://localhost:{PORT}")
    server.serve_forever()


if __name__ == "__main__":
    main()
