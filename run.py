#!/usr/bin/env python3
"""Unified CLI runner & local API backend untuk workspace ISNAD.

Berjalan dengan Python 3.9+ standard library saja (sqlite3, hashlib, http.server)
tanpa perlu pip install.

Perintah: status, validate, shamela-demo, build-data, serve, test, ocr, shamela-import
"""
from __future__ import annotations

import argparse
import hashlib
import http.cookies
import http.server
import json
import py_compile
import re
import secrets
import shutil
import socketserver
import sqlite3
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

ROOT = Path(__file__).resolve().parent
PDF_DIR = ROOT / "ingestion" / "pdf_ocr"
SHAMELA_DIR = ROOT / "ingestion" / "shamela"
DATA_OUT = ROOT / "data" / "output"
SOURCE_CORPUS = ROOT / "data" / "private" / "source_corpus"
APP_DIR = ROOT / "app"
SECRETS_DIR = ROOT / "secrets"
DB_PATH = DATA_OUT / "isnad_local.db"

SESSION_COOKIE = "isnad_session"
SESSION_DAYS = 14

PLANS: Dict[str, Dict[str, Any]] = {
    "free": {"code": "free", "name": "Free", "price_idr": 0, "credits": 5, "duration_days": 0, "label": "Selamanya"},
    "weekly": {"code": "weekly", "name": "Isnad Weekly", "price_idr": 10000, "credits": 100, "duration_days": 7, "label": "7 hari"},
    "monthly": {"code": "monthly", "name": "Isnad Monthly", "price_idr": 75000, "credits": 800, "duration_days": 30, "label": "30 hari"},
    "annual": {"code": "annual", "name": "Isnad Annual", "price_idr": 715000, "credits": 10000, "duration_days": 365, "label": "365 hari"},
}

CREDIT_COSTS: Dict[str, int] = {
    "penjelasan_singkat": 1,
    "terjemahan_ai": 1,
    "analisis_mendalam": 3,
    "ringkasan_riset": 3,
    "dokumen_panjang": 10,
}


ID_TO_AR_KEYWORDS: Dict[str, str] = {
    "niat": "إنما الأعمال بالنيات",
    "ikhlas": "الإخلاص والنية",
    "hijrah": "الهجرة إلى الله ورسوله",
    "wahyu": "بدء الوحي",
    "iman": "أركان الإيمان",
    "islam": "بني الإسلام على خمس",
    "ihsan": "أن تعبد الله كأنك تراه",
    "sholat": "أقيموا الصلاة",
    "shalat": "أقيموا الصلاة",
    "salat": "أقيموا الصلاة",
    "puasa": "صوم رمضان",
    "zakat": "إيتاء الزكاة",
    "haji": "حج البيت",
    "sedekah": "الصدقة",
    "ilmu": "طلب العلم فريضة",
    "akhlak": "مكارم الأخلاق",
    "sabar": "الصبر عند الصدمة",
    "syukur": "الشكر",
    "jujur": "الصدق يهدي إلى البر",
    "bohong": "إياكم والكذب",
    "dusta": "من كذب علي متعمدا",
    "amanah": "أداء الأمانة",
    "marah": "لا تغضب",
    "senyum": "تبسمك في وجه أخيك",
    "kebersihan": "الطهور شطر الإيمان",
    "bersih": "الطهور شطر الإيمان",
    "tetangga": "الإحسان إلى الجار",
    "ibu": "أمك ثم أمك",
    "ayah": "بر الوالدين",
    "orang tua": "بر الوالدين",
    "silaturahmi": "صلة الرحم",
    "saudara": "لا يؤمن أحدكم حتى يحب لأخيه",
    "rezeki": "طلب الرزق",
    "doa": "الدعاء هو العبادة",
    "taubat": "التوبة",
    "tawakal": "لو أنكم توكلتم على الله",
    "riba": "الذهب بالذهب مثلا بمثل",
    "bidah": "من أحدث في أمرنا هذا",
    "bid'ah": "من أحدث في أمرنا هذا",
    "sunnah": "عليكم بسنتي",
    "hadis": "مصطلح الحديث",
    "sanad": "الإسناد",
    "rawi": "الجرح والتعديل",
    "perawi": "الجرح والتعديل",
    "maudhu": "الحديث الموضوع",
    "palsu": "الحديث الموضوع",
    "dhaif": "الحديث الضعيف",
    "lemah": "الحديث الضعيف",
    "sahih": "الحديث الصحيح",
    "hasan": "الحديث الحسن",
    "syarah": "شرح الحديث",
    "takhrij": "تخريج الحديث",
    "taqrib": "تقريب التهذيب",
    "bukhari": "صحيح البخاري",
    "muslim": "صحيح مسلم",
    "ibn majah": "سنن ابن ماجه",
    "ibnu majah": "سنن ابن ماجه",
    "malu": "الحياء شعبة من الإيمان",
    "lisan": "المسلم من سلم المسلمون من لسانه",
    "makan": "إطعام الطعام",
    "salam": "إفشاء السلام",
    "cinta": "حب الرسول",
    "fitnah": "الفرار من الفتن",
    "masjid": "لا تمنعوا إماء الله مساجد الله",
    "wanita": "لا تمنعوا إماء الله مساجد الله",
    "perempuan": "لا تمنعوا إماء الله مساجد الله",
    "hutang": "الدين",
    "kematian": "ذكر الموت",
    "mati": "ذكر الموت",
    "surga": "الجنة",
    "neraka": "النار",
}

SHAMELA_MODE_CONFIG: Dict[str, Dict[str, Any]] = {
    "all": {"label": "Semua", "tool": "shamela_find", "book_names": [], "suffix": ""},
    "takhrij": {
        "label": "Takhrij & Hadis",
        "tool": "shamela_find_scoped",
        "book_names": ["مسند الشهاب"],
        "suffix": "",
    },
    "syarah": {
        "label": "Syarah",
        "tool": "shamela_find_scoped",
        "book_names": ["فتح الباري"],
        "suffix": "",
    },
    "rijal": {
        "label": "Sanad & Rijal",
        "tool": "shamela_find_scoped",
        "book_names": ["تهذيب الكمال", "تقريب التهذيب", "سير أعلام النبلاء"],
        "suffix": "",
    },
    "fiqh": {
        "label": "Fiqh & Hukum",
        "tool": "shamela_find_scoped",
        "book_names": ["المغني"],
        "suffix": "",
    },
}


def resolve_arabic_query(raw_q: str) -> Tuple[str, Optional[str]]:
    q = raw_q.strip()
    if re.search(r"[\u0600-\u06FF]", q):
        return q, None
    ql = q.lower()
    if ql in ID_TO_AR_KEYWORDS:
        return ID_TO_AR_KEYWORDS[ql], q
    for key, ar in sorted(ID_TO_AR_KEYWORDS.items(), key=lambda x: -len(x[0])):
        if key in ql:
            return ar, q
    return q, None
def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def utc_iso(dt: Optional[datetime] = None) -> str:
    return (dt or utc_now()).isoformat()


def hash_password(password: str, salt: Optional[str] = None) -> Tuple[str, str]:
    s = salt or secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), s.encode("utf-8"), 120_000)
    return dk.hex(), s


def verify_password(password: str, expected_hex: str, salt: str) -> bool:
    dk_hex, _ = hash_password(password, salt)
    return secrets.compare_digest(dk_hex, expected_hex)


def db_connect() -> sqlite3.Connection:
    DATA_OUT.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db() -> None:
    with db_connect() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                salt TEXT NOT NULL,
                plan_code TEXT NOT NULL DEFAULT 'free',
                credits_remaining INTEGER NOT NULL DEFAULT 5,
                credits_total INTEGER NOT NULL DEFAULT 5,
                plan_expires_at TEXT,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS bookmarks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                record_id TEXT NOT NULL,
                created_at TEXT NOT NULL,
                UNIQUE(user_id, record_id),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS notes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                title TEXT NOT NULL,
                content TEXT NOT NULL,
                record_id TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS credit_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                action TEXT NOT NULL,
                credits_delta INTEGER NOT NULL,
                balance_after INTEGER NOT NULL,
                idempotency_key TEXT UNIQUE,
                note TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );
            """
        )


def public_user_dict(conn: sqlite3.Connection, row: sqlite3.Row) -> Dict[str, Any]:
    plan = PLANS.get(row["plan_code"], PLANS["free"])
    bm_count = conn.execute("SELECT COUNT(*) FROM bookmarks WHERE user_id = ?", (row["id"],)).fetchone()[0]
    note_count = conn.execute("SELECT COUNT(*) FROM notes WHERE user_id = ?", (row["id"],)).fetchone()[0]
    return {
        "id": row["id"],
        "name": row["name"],
        "email": row["email"],
        "plan_code": row["plan_code"],
        "plan_name": plan["name"],
        "credits_remaining": row["credits_remaining"],
        "credits_total": row["credits_total"],
        "plan_expires_at": row["plan_expires_at"],
        "bookmarks_count": bm_count,
        "notes_count": note_count,
        "created_at": row["created_at"],
    }


def cmd_status(_: argparse.Namespace) -> int:
    tools = {
        "python3": sys.version.split()[0],
        "tesseract": shutil.which("tesseract") or "belum terpasang",
        "mdb-tables": shutil.which("mdb-tables") or "belum terpasang",
        "mdb-export": shutil.which("mdb-export") or "belum terpasang",
        "psql": shutil.which("psql") or "belum terpasang",
        "node": shutil.which("node") or "belum terpasang",
    }
    pdfs = {
        "Shahih Bbukhari.pdf": (SOURCE_CORPUS / "Shahih Bbukhari.pdf").exists(),
        "Sunan Ibn Majjah.pdf": (SOURCE_CORPUS / "Sunan Ibn Majjah.pdf").exists(),
    }
    manifest_lines = 0
    manifest_path = PDF_DIR / "metadata" / "page_manifest.jsonl"
    if manifest_path.exists():
        with manifest_path.open("r", encoding="utf-8") as f:
            manifest_lines = sum(1 for line in f if line.strip())

    report: Dict[str, Any] = {
        "workspace": str(ROOT),
        "tools": tools,
        "structure_ok": {
            "ingestion/pdf_ocr": PDF_DIR.exists(),
            "ingestion/shamela": SHAMELA_DIR.exists(),
            "app": (APP_DIR / "index.html").exists(),
            "docs/schema_unified_postgresql.sql": (ROOT / "docs" / "schema_unified_postgresql.sql").exists(),
            "secrets_dir_present": SECRETS_DIR.exists(),
        },
        "source_pdfs_present": pdfs,
        "pdf_page_manifest_records": manifest_lines,
        "web_data_ready": (DATA_OUT / "web_data.json").exists(),
        "local_db_ready": DB_PATH.exists(),
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


def cmd_validate(_: argparse.Namespace) -> int:
    py_files = [
        ROOT / "run.py",
        SHAMELA_DIR / "import_shamela.py",
        PDF_DIR / "tools" / "ocr_pdf_to_jsonl.py",
        PDF_DIR / "tools" / "validate_jsonl.py",
    ]
    print("== Cek sintaks Python (py_compile) ==")
    for p in py_files:
        py_compile.compile(str(p), doraise=True)
        print(f"OK: {p.relative_to(ROOT)}")

    print("\n== Validasi sampel JSONL OCR ==")
    validator = PDF_DIR / "tools" / "validate_jsonl.py"
    sample_files = [
        PDF_DIR / "samples" / "sahih_al_bukhari_sample_pages.jsonl",
        PDF_DIR / "samples" / "sunan_ibn_majah_sample_pages.jsonl",
        PDF_DIR / "samples" / "combined_sample_pages.jsonl",
    ]
    for s in sample_files:
        res = subprocess.run([sys.executable, str(validator), str(s)], capture_output=True, text=True)
        print(res.stdout.strip())
        if res.returncode != 0:
            print(res.stderr.strip(), file=sys.stderr)
            return res.returncode

    print("\n== Validasi JSON metadata ==")
    json_files = [
        PDF_DIR / "manifest.json",
        PDF_DIR / "package_stats.json",
        PDF_DIR / "metadata" / "books.json",
        SHAMELA_DIR / "isnad_shamela_mapping_v1.json",
        SHAMELA_DIR / "sample_v4" / "book_metadata.json",
        SHAMELA_DIR / "sample_v4" / "manifest.json",
    ]
    for jf in json_files:
        json.loads(jf.read_text(encoding="utf-8-sig"))
        print(f"OK: {jf.relative_to(ROOT)}")
    return 0


def cmd_shamela_demo(_: argparse.Namespace) -> int:
    out_dir = DATA_OUT / "shamela_demo"
    out_dir.mkdir(parents=True, exist_ok=True)
    importer = SHAMELA_DIR / "import_shamela.py"
    sample_dir = SHAMELA_DIR / "sample_v4"
    print(f"== Menjalankan importer Shamela pada {sample_dir.relative_to(ROOT)} ==")
    res = subprocess.run(
        [sys.executable, str(importer), str(sample_dir), "--output", str(out_dir)],
        capture_output=True,
        text=True,
    )
    print(res.stdout.strip())
    if res.returncode != 0:
        print(res.stderr.strip(), file=sys.stderr)
        return res.returncode
    report_path = out_dir / "import_report.json"
    if not report_path.exists():
        print("ERROR: import_report.json tidak terbentuk", file=sys.stderr)
        return 1
    print(f"OK: laporan tersimpan di {report_path.relative_to(ROOT)}")
    return 0


def _read_jsonl(path: Path) -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    if not path.exists():
        return rows
    with path.open("r", encoding="utf-8-sig") as f:
        for line in f:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def cmd_build_data(_: argparse.Namespace) -> int:
    DATA_OUT.mkdir(parents=True, exist_ok=True)
    books_meta = json.loads((PDF_DIR / "metadata" / "books.json").read_text(encoding="utf-8"))
    pdf_manifest = json.loads((PDF_DIR / "manifest.json").read_text(encoding="utf-8"))
    shamela_demo_dir = DATA_OUT / "shamela_demo"
    if not (shamela_demo_dir / "import_report.json").exists():
        rc = cmd_shamela_demo(argparse.Namespace())
        if rc != 0:
            return rc

    records: List[Dict[str, Any]] = []
    # 1. 40 Hadis Inti (Bukhari #1–#20 & Ibn Majah #1–#20) sesuai docs/Data Isnad.docx
    github_samples = ROOT / "ingestion" / "github_samples" / "hadith_samples.jsonl"
    for row in _read_jsonl(github_samples):
        section = row.get("section_name") or "-"
        num = row.get("hadith_number")
        records.append({
            "id": row.get("id"),
            "source_type": "verified_corpus",
            "book_id": row.get("book_id"),
            "book_title_ar": row.get("book_title_ar"),
            "book_title_latin": f"{row.get('book_title_latin')} #{num}",
            "volume_warning": None,
            "locator": f"Kitab/Bab: {section} · No. {num} (Book {row.get('book_section')}, Hadith {row.get('hadith_in_section')})",
            "source_file": f"docs/Data Isnad.docx + {row.get('source_repo')}",
            "sha256": row.get("text_sha256"),
            "text_ar": row.get("text_ar", ""),
            "text_id": row.get("text_id", ""),
            "grades": row.get("grades", []),
            "ocr_confidence": None,
            "word_count": len((row.get("text_ar") or "").split()),
            "verification_status": "verified_by_team",
            "segmentation_status": row.get("segmentation_status", "not_segmented"),
            "notes": (
                "Tercatat pada daftar kurasi tim (docs/Data Isnad.docx). "
                "Teks Arab UTF-8 bersih, terjemahan Indonesia, dan penilaian ulama (bila tersedia) diambil apa adanya dari fawazahmed0/hadith-api."
            ),
            "raw_record": row,
        })

    # 2. Sampel OCR PDF (berstatus unverified)
    for sample_name in [
        "sahih_al_bukhari_sample_pages.jsonl",
        "sunan_ibn_majah_sample_pages.jsonl",
    ]:
        for row in _read_jsonl(PDF_DIR / "samples" / sample_name):
            book_id = row.get("book_id")
            book_info = next((b for b in books_meta.get("books", []) if b.get("book_id") == book_id), {})
            records.append({
                "id": f"ocr:{book_id}:p{row.get('pdf_physical_page')}",
                "source_type": "pdf_ocr_sample",
                "book_id": book_id,
                "book_title_ar": book_info.get("canonical_title_ar", book_id),
                "book_title_latin": book_info.get("title_latin", book_id),
                "volume_warning": book_info.get("edition_information_visible_in_pdf", {}).get("title_page_volume_label_ar"),
                "locator": f"Halaman PDF fisik {row.get('pdf_physical_page')} dari {row.get('pdf_page_total')}",
                "source_file": row.get("source_file"),
                "sha256": row.get("source_pdf_sha256"),
                "text_ar": row.get("text_ocr", ""),
                "ocr_confidence": row.get("ocr", {}).get("mean_confidence"),
                "word_count": row.get("ocr", {}).get("recognized_word_count"),
                "verification_status": row.get("verification", {}).get("status", "unverified"),
                "segmentation_status": row.get("segmentation", {}).get("status", "not_segmented"),
                "notes": row.get("verification", {}).get("notes", ""),
                "raw_record": row,
            })

    shamela_books = _read_jsonl(shamela_demo_dir / "books.jsonl")
    shamela_pages = _read_jsonl(shamela_demo_dir / "pages.jsonl")
    shamela_toc = _read_jsonl(shamela_demo_dir / "toc_nodes.jsonl")
    book_by_id = {b["id"]: b for b in shamela_books}
    for page in shamela_pages:
        b = book_by_id.get(page.get("book_id"), {})
        toc_titles = [t.get("title_ar_original") for t in shamela_toc if t.get("book_id") == page.get("book_id")]
        records.append({
            "id": f"shamela:{page.get('source_page_id')}",
            "source_type": "shamela_v4_sample",
            "book_id": b.get("source_book_id", "shamela_sample"),
            "book_title_ar": b.get("title_ar_original", "Shamela Sample"),
            "book_title_latin": "Shamela v4 Sample (struktur uji)",
            "volume_warning": None,
            "locator": f"Jilid/Part {page.get('volume_part_original')}, Hlm. {page.get('printed_page_num_original')} (TOC: {', '.join(filter(None, toc_titles)) or '-'})",
            "source_file": "ingestion/shamela/sample_v4/pages.jsonl",
            "sha256": page.get("content_sha256"),
            "text_ar": page.get("body_original_ar", ""),
            "ocr_confidence": None,
            "word_count": len((page.get("body_original_ar") or "").split()),
            "verification_status": "sample_fixture",
            "segmentation_status": "not_segmented",
            "notes": "Data uji struktur dari sample_v4, bukan teks hadis untuk dijadikan dalil.",
            "raw_record": page,
        })

    payload = {
        "generated_at": utc_iso(),
        "total_pdf_manifest_pages": pdf_manifest.get("total_physical_pages", 3321),
        "full_ocr_completed": pdf_manifest.get("full_ocr_completed", False),
        "books": books_meta.get("books", []),
        "records": records,
    }
    out_file = DATA_OUT / "web_data.json"
    out_file.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"OK: {out_file.relative_to(ROOT)} dibuat ({len(records)} rekaman).")
    return 0


def cmd_build_public(_: argparse.Namespace) -> int:
    if not (DATA_OUT / "web_data.json").exists():
        rc = cmd_build_data(argparse.Namespace())
        if rc != 0:
            return rc
    pub = ROOT / "public"
    if pub.exists():
        shutil.rmtree(pub)
    (pub / "data").mkdir(parents=True, exist_ok=True)
    for name in ("index.html", "styles.css", "app.js"):
        shutil.copy2(APP_DIR / name, pub / name)
    shutil.copy2(DATA_OUT / "web_data.json", pub / "data" / "web_data.json")
    print(f"OK: bundle statis Vercel siap di {pub.relative_to(ROOT)}/ (tanpa secrets/DB).")
    return 0


def cmd_test(_: argparse.Namespace) -> int:
    for fn in (cmd_validate, cmd_shamela_demo, cmd_build_data, cmd_build_public):
        rc = fn(argparse.Namespace())
        if rc != 0:
            return rc
    init_db()
    print(f"OK: database lokal siap di {DB_PATH.relative_to(ROOT)}")
    print("\n== Semua pemeriksaan LULUS ==")
    return 0


class IsnadHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *h_args: Any, **h_kwargs: Any) -> None:
        super().__init__(*h_args, directory=str(ROOT), **h_kwargs)

    def _send_json(self, status: int, data: Any, extra_headers: Optional[List[Tuple[str, str]]] = None) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in extra_headers or []:
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> Dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length <= 0:
            return {}
        raw = self.rfile.read(length).decode("utf-8")
        if not raw.strip():
            return {}
        obj = json.loads(raw)
        return obj if isinstance(obj, dict) else {}

    def _session_token(self) -> Optional[str]:
        cookie_hdr = self.headers.get("Cookie", "")
        if cookie_hdr:
            c = http.cookies.SimpleCookie()
            c.load(cookie_hdr)
            if SESSION_COOKIE in c:
                return c[SESSION_COOKIE].value
        auth = self.headers.get("Authorization", "")
        if auth.startswith("Bearer "):
            return auth[7:].strip()
        return None

    def _current_user(self, conn: sqlite3.Connection) -> Optional[sqlite3.Row]:
        token = self._session_token()
        if not token:
            return None
        row = conn.execute(
            """
            SELECT u.* FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token = ? AND s.expires_at > ?
            """,
            (token, utc_iso()),
        ).fetchone()
        return row

    def _make_session_header(self, conn: sqlite3.Connection, user_id: int) -> Tuple[str, str]:
        token = secrets.token_urlsafe(32)
        now = utc_now()
        exp = now + timedelta(days=SESSION_DAYS)
        conn.execute(
            "INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
            (token, user_id, utc_iso(now), utc_iso(exp)),
        )
        cookie = f"{SESSION_COOKIE}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={SESSION_DAYS * 86400}"
        return ("Set-Cookie", cookie)

    def _clear_cookie_header(self) -> Tuple[str, str]:
        return ("Set-Cookie", f"{SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0")

    def _handle_api_get(self, path: str) -> None:
        if path == "/api/health":
            return self._send_json(200, {"ok": True, "mode": "local_sqlite"})
        if path == "/api/plans":
            return self._send_json(200, {"plans": list(PLANS.values()), "credit_costs": CREDIT_COSTS})
        if path == "/api/auth/google":
            return self._send_json(501, {
                "error": "Login Google memerlukan konfigurasi OAuth Client ID & Secret pada server produksi. Gunakan email & kata sandi untuk mode lokal."
            })

        with db_connect() as conn:
            if path == "/api/auth/me":
                user = self._current_user(conn)
                if not user:
                    return self._send_json(200, {"authenticated": False, "user": None})
                return self._send_json(200, {"authenticated": True, "user": public_user_dict(conn, user)})

            user = self._current_user(conn)
            if not user:
                return self._send_json(401, {"error": "Silakan masuk terlebih dahulu."})

            if path == "/api/bookmarks":
                rows = conn.execute(
                    "SELECT record_id, created_at FROM bookmarks WHERE user_id = ? ORDER BY created_at DESC",
                    (user["id"],),
                ).fetchall()
                return self._send_json(200, {"bookmarks": [dict(r) for r in rows]})

            if path == "/api/notes":
                rows = conn.execute(
                    "SELECT id, title, content, record_id, created_at, updated_at FROM notes WHERE user_id = ? ORDER BY updated_at DESC",
                    (user["id"],),
                ).fetchall()
                return self._send_json(200, {"notes": [dict(r) for r in rows]})

            if path == "/api/credits/logs":
                rows = conn.execute(
                    "SELECT id, action, credits_delta, balance_after, note, created_at FROM credit_logs WHERE user_id = ? ORDER BY id DESC LIMIT 30",
                    (user["id"],),
                ).fetchall()
                return self._send_json(200, {"logs": [dict(r) for r in rows]})

        return self._send_json(404, {"error": "Endpoint tidak ditemukan."})

    def _handle_api_post(self, path: str) -> None:
        try:
            body = self._read_json()
        except Exception:
            return self._send_json(400, {"error": "Payload JSON tidak valid."})

        with db_connect() as conn:
            if path == "/api/shamela/search":
                raw_q = str(body.get("query", "")).strip()
                mode = str(body.get("mode", "all")).strip().lower()
                if mode not in SHAMELA_MODE_CONFIG:
                    mode = "all"
                if not raw_q:
                    return self._send_json(400, {"error": "Kata kunci wajib diisi."})
                cfg = SHAMELA_MODE_CONFIG[mode]
                ar_q, mapped_from = resolve_arabic_query(raw_q)
                def call_shamela(tool_name: str, tool_args: Dict[str, Any]) -> Dict[str, Any]:
                    payload = json.dumps({
                        "jsonrpc": "2.0",
                        "id": 1,
                        "method": "tools/call",
                        "params": {"name": tool_name, "arguments": tool_args},
                    }).encode("utf-8")
                    req = urllib.request.Request(
                        "https://mcp.shamela.ws",
                        data=payload,
                        method="POST",
                        headers={
                            "Content-Type": "application/json",
                            "Accept": "application/json, text/event-stream",
                            "User-Agent": "ISNAD-Research/1.0",
                        },
                    )
                    with urllib.request.urlopen(req, timeout=20) as resp:
                        rpc = json.loads(resp.read().decode("utf-8"))
                    text_blob = (rpc.get("result", {}).get("content") or [{}])[0].get("text", "{}")
                    return json.loads(text_blob)

                def parse_shamela_sources(parsed: Dict[str, Any]) -> List[Dict[str, Any]]:
                    meta_by_key: Dict[Tuple[Any, Any], Dict[str, Any]] = {}
                    for layer in parsed.get("layers", []) or []:
                        for r in layer.get("results", []) or []:
                            meta_by_key[(r.get("book_id"), r.get("page_id"))] = {
                                "title": r.get("title"),
                                "author": r.get("author"),
                                "layer": layer.get("key"),
                            }
                    out_rows: List[Dict[str, Any]] = []
                    for src in (parsed.get("evidence", {}) or {}).get("sources", []) or []:
                        bid = src.get("book_id")
                        pid = src.get("page_id")
                        meta = meta_by_key.get((bid, pid), {})
                        md = (src.get("citation") or {}).get("markdown", "")
                        url_match = re.search(r"\((https://shamela\.ws/[^)]+)\)", md)
                        label_match = re.search(r"\[([^\]]+)\]", md)
                        url = url_match.group(1) if url_match else f"https://shamela.ws/book/{bid}/{pid}"
                        citation_label = label_match.group(1) if label_match else (meta.get("title") or f"Kitab #{bid}")
                        out_rows.append({
                            "book_id": bid,
                            "page_id": pid,
                            "title": meta.get("title") or citation_label,
                            "author": meta.get("author") or "",
                            "citation": citation_label,
                            "url": url,
                            "text": src.get("text") or "",
                        })
                    return out_rows

                try:
                    tool_used = cfg["tool"]
                    if tool_used == "shamela_find_scoped":
                        parsed = call_shamela("shamela_find_scoped", {
                            "query": ar_q,
                            "book_names": cfg["book_names"],
                            "difficulty": "medium",
                            "limit": 12,
                        })
                        results = parse_shamela_sources(parsed)
                        # Coba kata kunci lebih pendek (2 kata pertama) bila frasa penuh terlalu sempit di kitab scoped
                        short_q = " ".join(ar_q.split()[:2])
                        if not results and short_q and short_q != ar_q:
                            parsed = call_shamela("shamela_find_scoped", {
                                "query": short_q,
                                "book_names": cfg["book_names"],
                                "difficulty": "medium",
                                "limit": 12,
                            })
                            results = parse_shamela_sources(parsed)
                    else:
                        parsed = call_shamela("shamela_find", {
                            "keywords": [ar_q],
                            "difficulty": "medium",
                        })
                        results = parse_shamela_sources(parsed)

                    return self._send_json(200, {
                        "query": raw_q,
                        "arabic_query": ar_q,
                        "mapped_from_id": bool(mapped_from),
                        "mode": mode,
                        "mode_label": cfg["label"],
                        "tool_used": tool_used,
                        "source": "mcp.shamela.ws",
                        "results": results,
                    })
                except Exception as exc:
                    return self._send_json(502, {"error": f"Gagal menghubungi MCP Syamilah: {exc}"})

            if path == "/api/shamela/open":
                try:
                    book_id = int(body.get("book_id"))
                    page_id = int(body.get("page_id"))
                except (TypeError, ValueError):
                    return self._send_json(400, {"error": "book_id dan page_id wajib berupa angka."})
                try:
                    payload = json.dumps({
                        "jsonrpc": "2.0",
                        "id": 1,
                        "method": "tools/call",
                        "params": {
                            "name": "shamela_open",
                            "arguments": {"book_id": book_id, "page_id": page_id, "max_chars": 4000},
                        },
                    }).encode("utf-8")
                    req = urllib.request.Request(
                        "https://mcp.shamela.ws",
                        data=payload,
                        method="POST",
                        headers={
                            "Content-Type": "application/json",
                            "Accept": "application/json, text/event-stream",
                            "User-Agent": "ISNAD-Research/1.0",
                        },
                    )
                    with urllib.request.urlopen(req, timeout=20) as resp:
                        rpc = json.loads(resp.read().decode("utf-8"))
                    text_blob = (rpc.get("result", {}).get("content") or [{}])[0].get("text", "{}")
                    parsed = json.loads(text_blob)
                    md = (parsed.get("citation") or {}).get("markdown", "")
                    url_match = re.search(r"\((https://shamela\.ws/[^)]+)\)", md)
                    label_match = re.search(r"\[([^\]]+)\]", md)
                    nav = parsed.get("navigation") or {}
                    return self._send_json(200, {
                        "book_id": parsed.get("book_id", book_id),
                        "page_id": parsed.get("page_id", page_id),
                        "citation": label_match.group(1) if label_match else f"Kitab #{book_id}",
                        "url": url_match.group(1) if url_match else f"https://shamela.ws/book/{book_id}/{page_id}",
                        "text": parsed.get("text") or "",
                        "previous_page_id": nav.get("previous_page_id"),
                        "next_page_id": nav.get("next_page_id"),
                    })
                except Exception as exc:
                    return self._send_json(502, {"error": f"Gagal membuka halaman Syamilah: {exc}"})

            if path == "/api/auth/register":
                name = str(body.get("name", "")).strip()
                email = str(body.get("email", "")).strip().lower()
                password = str(body.get("password", ""))
                if not name or len(name) < 2:
                    return self._send_json(400, {"error": "Nama minimal 2 karakter."})
                if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
                    return self._send_json(400, {"error": "Format email tidak valid."})
                if len(password) < 8:
                    return self._send_json(400, {"error": "Kata sandi minimal 8 karakter."})
                existing = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
                if existing:
                    return self._send_json(409, {"error": "Email sudah terdaftar. Silakan masuk."})

                pw_hash, salt = hash_password(password)
                now = utc_iso()
                cur = conn.execute(
                    """
                    INSERT INTO users (name, email, password_hash, salt, plan_code, credits_remaining, credits_total, created_at)
                    VALUES (?, ?, ?, ?, 'free', 5, 5, ?)
                    """,
                    (name, email, pw_hash, salt, now),
                )
                user_id = cur.lastrowid
                conn.execute(
                    "INSERT INTO credit_logs (user_id, action, credits_delta, balance_after, note, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                    (user_id, "signup_bonus", 5, 5, "Kredit awal paket Free", now),
                )
                cookie_hdr = self._make_session_header(conn, user_id)
                user_row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
                return self._send_json(201, {"user": public_user_dict(conn, user_row)}, [cookie_hdr])

            if path == "/api/auth/login":
                email = str(body.get("email", "")).strip().lower()
                password = str(body.get("password", ""))
                user_row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
                if not user_row or not verify_password(password, user_row["password_hash"], user_row["salt"]):
                    return self._send_json(401, {"error": "Email atau kata sandi salah."})
                cookie_hdr = self._make_session_header(conn, user_row["id"])
                return self._send_json(200, {"user": public_user_dict(conn, user_row)}, [cookie_hdr])

            if path == "/api/auth/logout":
                token = self._session_token()
                if token:
                    conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
                return self._send_json(200, {"ok": True}, [self._clear_cookie_header()])

            if path == "/api/auth/forgot":
                email = str(body.get("email", "")).strip().lower()
                print(f"[auth] Permintaan reset sandi lokal untuk: {email or '(kosong)'}")
                return self._send_json(200, {
                    "ok": True,
                    "message": "Mode lokal tidak mengirim email SMTP. Jika Anda lupa sandi lokal, silakan daftar ulang atau reset database lokal (data/output/isnad_local.db)."
                })

            user = self._current_user(conn)
            if not user:
                return self._send_json(401, {"error": "Silakan masuk terlebih dahulu."})

            if path == "/api/billing/select-plan":
                code = str(body.get("plan_code", "")).strip().lower()
                if code not in PLANS:
                    return self._send_json(400, {"error": "Paket tidak dikenali."})
                plan = PLANS[code]
                now = utc_now()
                expires = utc_iso(now + timedelta(days=plan["duration_days"])) if plan["duration_days"] > 0 else None
                conn.execute(
                    "UPDATE users SET plan_code = ?, credits_remaining = ?, credits_total = ?, plan_expires_at = ? WHERE id = ?",
                    (plan["code"], plan["credits"], plan["credits"], expires, user["id"]),
                )
                conn.execute(
                    "INSERT INTO credit_logs (user_id, action, credits_delta, balance_after, note, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                    (user["id"], f"plan:{plan['code']}", plan["credits"], plan["credits"], f"Aktivasi lokal paket {plan['name']} (simulasi tanpa pembayaran)", utc_iso(now)),
                )
                updated = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
                return self._send_json(200, {
                    "user": public_user_dict(conn, updated),
                    "message": f"Paket {plan['name']} aktif (simulasi lokal)."
                })

            if path == "/api/bookmarks/toggle":
                record_id = str(body.get("record_id", "")).strip()
                if not record_id:
                    return self._send_json(400, {"error": "record_id wajib diisi."})
                existing = conn.execute(
                    "SELECT id FROM bookmarks WHERE user_id = ? AND record_id = ?",
                    (user["id"], record_id),
                ).fetchone()
                if existing:
                    conn.execute("DELETE FROM bookmarks WHERE id = ?", (existing["id"],))
                    saved = False
                else:
                    conn.execute(
                        "INSERT INTO bookmarks (user_id, record_id, created_at) VALUES (?, ?, ?)",
                        (user["id"], record_id, utc_iso()),
                    )
                    saved = True
                rows = conn.execute("SELECT record_id FROM bookmarks WHERE user_id = ?", (user["id"],)).fetchall()
                return self._send_json(200, {"saved": saved, "record_ids": [r["record_id"] for r in rows]})

            if path == "/api/notes":
                title = str(body.get("title", "")).strip() or "Catatan Tanpa Judul"
                content = str(body.get("content", "")).strip()
                record_id = body.get("record_id")
                now = utc_iso()
                cur = conn.execute(
                    "INSERT INTO notes (user_id, title, content, record_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                    (user["id"], title, content, str(record_id) if record_id else None, now, now),
                )
                note = conn.execute(
                    "SELECT id, title, content, record_id, created_at, updated_at FROM notes WHERE id = ?",
                    (cur.lastrowid,),
                ).fetchone()
                return self._send_json(201, {"note": dict(note)})

            if path == "/api/credits/consume":
                action = str(body.get("action", "")).strip()
                idem = str(body.get("idempotency_key", "")).strip() or secrets.token_hex(12)
                if action not in CREDIT_COSTS:
                    return self._send_json(400, {"error": "Jenis tindakan kredit tidak dikenal."})
                cost = CREDIT_COSTS[action]
                dup = conn.execute(
                    "SELECT balance_after FROM credit_logs WHERE idempotency_key = ? AND user_id = ?",
                    (idem, user["id"]),
                ).fetchone()
                if dup:
                    updated = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
                    return self._send_json(200, {"user": public_user_dict(conn, updated), "idempotent_replay": True})
                if user["credits_remaining"] < cost:
                    return self._send_json(402, {"error": f"Kredit tidak cukup (butuh {cost}, sisa {user['credits_remaining']})."})
                new_bal = user["credits_remaining"] - cost
                conn.execute("UPDATE users SET credits_remaining = ? WHERE id = ?", (new_bal, user["id"]))
                conn.execute(
                    "INSERT INTO credit_logs (user_id, action, credits_delta, balance_after, idempotency_key, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    (user["id"], action, -cost, new_bal, idem, "Pemakaian kredit lokal (idempoten)", utc_iso()),
                )
                updated = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
                return self._send_json(200, {"user": public_user_dict(conn, updated), "cost": cost, "idempotent_replay": False})

        return self._send_json(404, {"error": "Endpoint tidak ditemukan."})

    def _handle_api_put(self, path: str) -> None:
        m = re.match(r"^/api/notes/(\d+)$", path)
        if not m:
            return self._send_json(404, {"error": "Endpoint tidak ditemukan."})
        note_id = int(m.group(1))
        body = self._read_json()
        with db_connect() as conn:
            user = self._current_user(conn)
            if not user:
                return self._send_json(401, {"error": "Silakan masuk terlebih dahulu."})
            existing = conn.execute("SELECT id FROM notes WHERE id = ? AND user_id = ?", (note_id, user["id"])).fetchone()
            if not existing:
                return self._send_json(404, {"error": "Catatan tidak ditemukan."})
            title = str(body.get("title", "")).strip() or "Catatan Tanpa Judul"
            content = str(body.get("content", "")).strip()
            now = utc_iso()
            conn.execute(
                "UPDATE notes SET title = ?, content = ?, updated_at = ? WHERE id = ? AND user_id = ?",
                (title, content, now, note_id, user["id"]),
            )
            note = conn.execute(
                "SELECT id, title, content, record_id, created_at, updated_at FROM notes WHERE id = ?",
                (note_id,),
            ).fetchone()
            return self._send_json(200, {"note": dict(note)})

    def _handle_api_delete(self, path: str) -> None:
        m = re.match(r"^/api/notes/(\d+)$", path)
        if not m:
            return self._send_json(404, {"error": "Endpoint tidak ditemukan."})
        note_id = int(m.group(1))
        with db_connect() as conn:
            user = self._current_user(conn)
            if not user:
                return self._send_json(401, {"error": "Silakan masuk terlebih dahulu."})
            conn.execute("DELETE FROM notes WHERE id = ? AND user_id = ?", (note_id, user["id"]))
            return self._send_json(200, {"ok": True})

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.startswith("/api/"):
            return self._handle_api_get(parsed.path)
        if parsed.path in ("/", "/index.html"):
            self.path = "/app/index.html"
        elif parsed.path in ("/styles.css", "/app.js"):
            self.path = "/app" + parsed.path
        super().do_GET()

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.startswith("/api/"):
            return self._handle_api_post(parsed.path)
        return self._send_json(404, {"error": "Not found"})

    def do_PUT(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.startswith("/api/"):
            return self._handle_api_put(parsed.path)
        return self._send_json(404, {"error": "Not found"})

    def do_DELETE(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.startswith("/api/"):
            return self._handle_api_delete(parsed.path)
        return self._send_json(404, {"error": "Not found"})

    def log_message(self, fmt: str, *msg_args: Any) -> None:
        print(f"[http] {self.address_string()} - {fmt % msg_args}")


def cmd_serve(args: argparse.Namespace) -> int:
    if not (DATA_OUT / "web_data.json").exists():
        rc = cmd_build_data(argparse.Namespace())
        if rc != 0:
            return rc
    init_db()
    port = args.port
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("127.0.0.1", port), IsnadHandler) as httpd:
        print(f"Server ISNAD + API berjalan di http://127.0.0.1:{port}")
        print(f"Database lokal SQLite: {DB_PATH.relative_to(ROOT)}")
        print("Tekan Ctrl+C untuk berhenti.")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nServer dihentikan.")
    return 0


def cmd_ocr(args: argparse.Namespace) -> int:
    script = PDF_DIR / "tools" / "ocr_pdf_to_jsonl.py"
    return subprocess.call([sys.executable, str(script), *args.extra])


def cmd_shamela_import(args: argparse.Namespace) -> int:
    script = SHAMELA_DIR / "import_shamela.py"
    return subprocess.call([sys.executable, str(script), *args.extra])


def main() -> int:
    parser = argparse.ArgumentParser(description="ISNAD Unified Workspace Runner")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("status", help="Cek status struktur folder, tools lokal, dan file sumber")
    sub.add_parser("validate", help="Validasi sintaks Python, JSON, dan sampel JSONL")
    sub.add_parser("shamela-demo", help="Jalankan importer Shamela pada sample_v4")
    sub.add_parser("build-data", help="Bangun data/output/web_data.json untuk prototipe web")
    sub.add_parser("build-public", help="Bangun folder public/ siap deploy ke Vercel / GitHub Pages / Netlify")
    sub.add_parser("test", help="Jalankan validate + shamela-demo + build-data + build-public + init DB")

    p_serve = sub.add_parser("serve", help="Jalankan server web + API lokal untuk app/")
    p_serve.add_argument("--port", type=int, default=8080, help="Port HTTP lokal (default: 8080)")

    p_ocr = sub.add_parser("ocr", help="Teruskan argumen ke ocr_pdf_to_jsonl.py")
    p_ocr.add_argument("extra", nargs=argparse.REMAINDER)

    p_sh = sub.add_parser("shamela-import", help="Teruskan argumen ke import_shamela.py")
    p_sh.add_argument("extra", nargs=argparse.REMAINDER)

    args = parser.parse_args()
    dispatch = {
        "status": cmd_status,
        "validate": cmd_validate,
        "shamela-demo": cmd_shamela_demo,
        "build-data": cmd_build_data,
        "build-public": cmd_build_public,
        "test": cmd_test,
        "serve": cmd_serve,
        "ocr": cmd_ocr,
        "shamela-import": cmd_shamela_import,
    }
    return dispatch[args.command](args)


if __name__ == "__main__":
    raise SystemExit(main())
