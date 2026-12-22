#!/usr/bin/env python3
"""Fetch real Hadith samples from allowed open-source GitHub repositories.

Source: fawazahmed0/hadith-api (Unlicense, via jsDelivr CDN)
Editions: ara-bukhari, ind-bukhari, ara-ibnmajah, ind-ibnmajah

Important:
- Preserves original Arabic and Indonesian text verbatim from the source.
- Computes SHA-256 of the raw Arabic text for provenance tracking.
- Marks records as `needs_shamela_verification` because fetching from GitHub
  does NOT replace human verification against Maktabah Syamilah.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUT = ROOT / "ingestion" / "github_samples" / "hadith_samples.jsonl"
CDN_BASE = "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions"

BOOKS = [
    {
        "book_id": "sahih_al_bukhari",
        "title_ar": "صحيح البخاري",
        "title_latin": "Sahih al-Bukhari",
        "ara_edition": "ara-bukhari",
        "ind_edition": "ind-bukhari",
        "repo_url": "https://github.com/fawazahmed0/hadith-api",
        "license": "Unlicense",
    },
    {
        "book_id": "sunan_ibn_majah",
        "title_ar": "سنن ابن ماجه",
        "title_latin": "Sunan Ibn Majah",
        "ara_edition": "ara-ibnmajah",
        "ind_edition": "ind-ibnmajah",
        "repo_url": "https://github.com/fawazahmed0/hadith-api",
        "license": "Unlicense",
    },
]


def fetch_json(url: str, timeout: int = 15) -> Dict[str, Any]:
    req = urllib.request.Request(url, headers={"User-Agent": "ISNAD-Fetcher/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main() -> int:
    ap = argparse.ArgumentParser(description="Fetch verbatim Hadith samples from fawazahmed0/hadith-api")
    ap.add_argument("--start", type=int, default=1, help="First hadith number (default: 1)")
    ap.add_argument("--end", type=int, default=10, help="Last hadith number inclusive (default: 10)")
    ap.add_argument("--output", default=str(DEFAULT_OUT), help="Output JSONL path")
    args = ap.parse_args()

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fetched_at = datetime.now(timezone.utc).isoformat()
    records: List[Dict[str, Any]] = []

    for book in BOOKS:
        for num in range(args.start, args.end + 1):
            ara_url = f"{CDN_BASE}/{book['ara_edition']}/{num}.json"
            ind_url = f"{CDN_BASE}/{book['ind_edition']}/{num}.json"
            try:
                ara_data = fetch_json(ara_url)
                ind_data = fetch_json(ind_url)
            except (urllib.error.URLError, urllib.error.HTTPError, json.JSONDecodeError) as exc:
                print(f"SKIP {book['book_id']} #{num}: {exc}", file=sys.stderr)
                continue

            ara_h = (ara_data.get("hadiths") or [{}])[0]
            ind_h = (ind_data.get("hadiths") or [{}])[0]
            sections = ara_data.get("metadata", {}).get("section") or {}
            section_name = next(iter(sections.values()), None)
            ref = ara_h.get("reference") or {}
            grades = ara_h.get("grades") or ind_h.get("grades") or []
            text_ar = str(ara_h.get("text") or "").strip()
            text_id = str(ind_h.get("text") or "").strip()
            sha = hashlib.sha256(text_ar.encode("utf-8")).hexdigest()

            rec = {
                "record_type": "github_hadith_record",
                "id": f"github:{book['book_id']}:{num}",
                "book_id": book["book_id"],
                "book_title_ar": book["title_ar"],
                "book_title_latin": book["title_latin"],
                "hadith_number": ara_h.get("hadithnumber", num),
                "arabic_number": ara_h.get("arabicnumber", num),
                "book_section": ref.get("book"),
                "section_name": section_name,
                "hadith_in_section": ref.get("hadith"),
                "text_ar": text_ar,
                "text_id": text_id,
                "grades": grades,
                "text_sha256": sha,
                "source_repo": book["repo_url"],
                "source_license": book["license"],
                "source_urls": {"arabic": ara_url, "indonesian": ind_url},
                "verification_status": "needs_shamela_verification",
                "segmentation_status": "not_segmented",
                "fetched_at": fetched_at,
                "notes": (
                    "Diambil apa adanya dari dataset open-source GitHub (fawazahmed0/hadith-api). "
                    "Belum diverifikasi ulang huruf demi huruf ke Maktabah Syamilah oleh anggota tim."
                ),
            }
            records.append(rec)
            print(f"OK: {book['book_id']} #{num} ({len(grades)} grades)")

    with out_path.open("w", encoding="utf-8", newline="\n") as f:
        for r in records:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")

    print(f"Selesai: {len(records)} hadis tersimpan di {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
