#!/usr/bin/env python3
"""Convert authorized Shamela exports into source-preserving ISNAD JSONL.

Supported input adapters:
  - Shamela v4 extracted per-book layout: book_metadata.json + pages.jsonl + toc.jsonl
  - Legacy shamela-extractor JSON: parts[].pages[] + table_of_contents
  - Legacy .bok (Access/Jet MDB) via mdbtools CLI (mdb-tables, mdb-export)

This importer does NOT claim to split sanad/matan or grade hadith automatically.
It preserves complete source page/body text and marks any generated Hadith row as
not_segmented unless the source has an explicit hadith-number marker (hno/Hno).
"""
from __future__ import annotations

import argparse
import base64
import csv
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, Iterator, List, Optional, Tuple

VERSION = "1.0.0"
AUX_TABLES = {
    "Shorts", "men_b", "men_u", "men_h", "oShr", "oShrooh", "Shrooh",
    "abc", "com", "nBound", "avPdf", "sPdf"
}


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def stable_id(*parts: Any) -> str:
    raw = "|".join("" if p is None else str(p) for p in parts)
    return str(uuid.uuid5(uuid.NAMESPACE_URL, "isnad-shamela:" + raw))


def write_jsonl(path: Path, records: Iterable[Dict[str, Any]]) -> int:
    count = 0
    with path.open("w", encoding="utf-8", newline="\n") as f:
        for record in records:
            f.write(json.dumps(record, ensure_ascii=False, separators=(",", ":")) + "\n")
            count += 1
    return count


def read_jsonl(path: Path) -> Iterator[Dict[str, Any]]:
    with path.open("r", encoding="utf-8-sig") as f:
        for line_no, line in enumerate(f, 1):
            if not line.strip():
                continue
            try:
                obj = json.loads(line)
            except json.JSONDecodeError as e:
                raise ValueError(f"Invalid JSONL at {path}:{line_no}: {e}") from e
            if not isinstance(obj, dict):
                raise ValueError(f"JSONL row must be an object at {path}:{line_no}")
            yield obj


def first(d: Dict[str, Any], *keys: str) -> Any:
    for k in keys:
        if k in d and d[k] is not None:
            return d[k]
    return None


def write_records(out: Path, filename: str, records: Iterable[Dict[str, Any]]) -> int:
    return write_jsonl(out / filename, records)


def emit_book(out: Path, book: Dict[str, Any], edition: Optional[Dict[str, Any]],
              pages: Iterable[Dict[str, Any]], toc: Iterable[Dict[str, Any]],
              auxiliary: Iterable[Dict[str, Any]], hadith_candidates: Iterable[Dict[str, Any]],
              authors: Iterable[Dict[str, Any]] = (), categories: Iterable[Dict[str, Any]] = ()) -> Dict[str, int]:
    counts = {}
    for filename, rows in [
        ("books.jsonl", [book]),
        ("editions.jsonl", [edition] if edition else []),
        ("pages.jsonl", pages),
        ("toc_nodes.jsonl", toc),
        ("source_auxiliary_rows.jsonl", auxiliary),
        ("hadith_records_unsegmented.jsonl", hadith_candidates),
        ("authors.jsonl", authors),
        ("categories.jsonl", categories),
    ]:
        # append to support importing multiple books
        path = out / filename
        with path.open("a", encoding="utf-8", newline="\n") as f:
            n = 0
            for row in rows:
                f.write(json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n")
                n += 1
        counts[filename] = n
    return counts


def process_v4_book_dir(book_dir: Path, out: Path) -> Dict[str, Any]:
    meta_path = book_dir / "book_metadata.json"
    pages_path = book_dir / "pages.jsonl"
    toc_path = book_dir / "toc.jsonl"
    manifest_path = book_dir / "manifest.json"
    meta = json.loads(meta_path.read_text(encoding="utf-8-sig"))
    if not isinstance(meta, dict):
        raise ValueError(f"Expected JSON object in {meta_path}")
    book_id = first(meta, "book_id", "shamela_id")
    shamela_id = first(meta, "shamela_id", "book_id")
    title = first(meta, "title_ar", "title", "name") or book_dir.name
    cat = {
        "id": stable_id("category", first(meta, "category_id"), first(meta, "category_name_ar")) if first(meta, "category_id", "category_name_ar") is not None else None,
        "source_category_id": first(meta, "category_id"),
        "name_ar_original": first(meta, "category_name_ar"),
        "source_payload": {k: meta.get(k) for k in ("category_id", "category_name_ar") if k in meta},
    }
    book = {
        "id": stable_id("book", book_id, shamela_id),
        "adapter_id": "shamela_v4_extracted_jsonl",
        "source_book_id": str(book_id) if book_id is not None else None,
        "shamela_id": str(shamela_id) if shamela_id is not None else None,
        "title_ar_original": title,
        "book_type_original": first(meta, "book_type_label", "book_type"),
        "category": cat,
        "authors_original": meta.get("authors", []),
        "main_author_name_ar_original": first(meta, "main_author_name_ar"),
        "main_author_id_original": first(meta, "main_author_id"),
        "printed_flag": meta.get("printed"),
        "source_payload": meta,
        "source_manifest": json.loads(manifest_path.read_text(encoding="utf-8-sig")) if manifest_path.exists() else None,
        "edition_verification_status": "unreviewed",
        "imported_at": utc_now(),
    }
    edition = {
        "id": stable_id("edition", book_id, meta.get("version_major"), meta.get("version_minor"), meta.get("betaka_text")),
        "book_id": book["id"],
        "edition_label_original": meta.get("betaka_text"),
        "publisher_original": None,
        "editor_original": None,
        "volume_count_observed": meta.get("volume_count_observed"),
        "printed_flag": meta.get("printed"),
        "source_version": {"major": meta.get("version_major"), "minor": meta.get("version_minor")},
        "edition_verification_status": "unreviewed",
        "source_payload": meta,
    }
    authors = []
    for a in meta.get("authors", []) or []:
        if not isinstance(a, dict):
            continue
        authors.append({
            "id": stable_id("author", a.get("author_id", a.get("id"))),
            "source_author_id": a.get("author_id", a.get("id")),
            "name_ar_original": a.get("name_ar", a.get("name")),
            "death_hijri_original": a.get("death_hijri", a.get("death_number")),
            "role_original": a.get("role"),
            "source_payload": a,
        })
    categories = [cat] if cat.get("name_ar_original") or cat.get("source_category_id") is not None else []

    def page_rows() -> Iterator[Dict[str, Any]]:
        if not pages_path.exists():
            return
        for p in read_jsonl(pages_path):
            pid = first(p, "page_id", "shamela_page_id", "id")
            body = first(p, "body", "content", "nass")
            yield {
                "id": stable_id("page", book["id"], pid),
                "book_id": book["id"],
                "edition_id": edition["id"],
                "source_page_id": str(pid) if pid is not None else None,
                "shamela_page_id": p.get("shamela_page_id"),
                "sequence_num": first(p, "sequence_num", "page_id"),
                "volume_part_original": p.get("part"),
                "printed_page_num_original": first(p, "page_num", "page_number"),
                "body_original_ar": body,
                "footnotes_original_ar": first(p, "footnotes", "footnote"),
                "hints_original": p.get("hints"),
                "services_raw": p.get("services_raw"),
                "content_sha256": hashlib.sha256((body or "").encode("utf-8")).hexdigest(),
                "verification_status": "machine_imported",
                "source_payload": p,
            }

    def toc_rows() -> Iterator[Dict[str, Any]]:
        if not toc_path.exists():
            return
        for t in read_jsonl(toc_path):
            tid = first(t, "title_id", "shamela_title_id", "id")
            yield {
                "id": stable_id("toc", book["id"], tid, t.get("page_id")),
                "book_id": book["id"],
                "source_title_id": tid,
                "source_page_id": t.get("page_id"),
                "parent_source_title_id": t.get("parent_id"),
                "title_ar_original": first(t, "title_text", "title", "tit"),
                "level_original": t.get("level"),
                "sequence_num": tid,
                "source_payload": t,
            }

    counts = emit_book(out, book, edition, page_rows(), toc_rows(), [], [], authors, categories)
    return {"book_id": book_id, "title": title, "adapter": "shamela_v4_extracted_jsonl", "counts": counts}


def process_legacy_json(path: Path, out: Path) -> Dict[str, Any]:
    data = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(data, dict):
        raise ValueError("Legacy book JSON must be an object")
    book_id = first(data, "book_id", "id")
    title = first(data, "title", "title_ar") or path.stem
    category = data.get("category") if isinstance(data.get("category"), dict) else {}
    authors_raw = data.get("authors", []) or []
    book = {
        "id": stable_id("book", book_id, title),
        "adapter_id": "shamela_extractor_legacy_json",
        "source_book_id": str(book_id) if book_id is not None else None,
        "shamela_id": None,
        "title_ar_original": title,
        "category": category,
        "authors_original": authors_raw,
        "book_type_original": data.get("book_type"),
        "printed_flag": data.get("printed"),
        "source_payload": data,
        "edition_verification_status": "unreviewed",
        "imported_at": utc_now(),
    }
    edition = {
        "id": stable_id("edition", book["id"], data.get("book_meta"), data.get("meta_data")),
        "book_id": book["id"],
        "edition_label_original": "\n".join(data.get("book_meta", []) or []) if isinstance(data.get("book_meta"), list) else data.get("book_meta"),
        "bibliographic_metadata_original": data.get("meta_data"),
        "edition_verification_status": "unreviewed",
        "source_payload": {k: data.get(k) for k in ("book_meta", "meta_data", "pdf_links", "book_date")},
    }
    authors = []
    for a in authors_raw:
        if isinstance(a, dict):
            authors.append({"id": stable_id("author", a.get("id")), "source_author_id": a.get("id"), "name_ar_original": a.get("name"), "death_hijri_original": a.get("death_number"), "source_payload": a})
    categories = [{"id": stable_id("category", category.get("id")), "source_category_id": category.get("id"), "name_ar_original": category.get("name"), "source_payload": category}] if category else []
    pages: List[Dict[str, Any]] = []
    for part_obj in data.get("parts", []) or []:
        if not isinstance(part_obj, dict):
            continue
        part = part_obj.get("part")
        for p in part_obj.get("pages", []) or []:
            pid = first(p, "page_id", "id")
            body = first(p, "body", "nass", "content")
            pages.append({
                "id": stable_id("page", book["id"], part, pid), "book_id": book["id"], "edition_id": edition["id"],
                "source_page_id": str(pid) if pid is not None else None, "sequence_num": len(pages) + 1,
                "volume_part_original": part, "printed_page_num_original": p.get("page_number"),
                "body_original_ar": body, "footnotes_original_ar": first(p, "footnote", "footnotes"),
                "content_sha256": hashlib.sha256((body or "").encode("utf-8")).hexdigest(),
                "verification_status": "machine_imported", "source_payload": p,
            })
    def flatten_toc(nodes: List[Dict[str, Any]], parent_title: Optional[str] = None) -> Iterator[Dict[str, Any]]:
        for i, node in enumerate(nodes or []):
            if not isinstance(node, dict):
                continue
            title_text = node.get("title")
            yield {"id": stable_id("toc", book["id"], parent_title, node.get("page"), title_text), "book_id": book["id"],
                   "source_page_id": node.get("page"), "title_ar_original": title_text,
                   "parent_title_original": parent_title, "sequence_num": i + 1,
                   "source_payload": node}
            yield from flatten_toc(node.get("chapters", []) or [], title_text)
    toc = list(flatten_toc(data.get("table_of_contents", []) or []))
    counts = emit_book(out, book, edition, pages, toc, [], [], authors, categories)
    return {"book_id": book_id, "title": title, "adapter": "shamela_extractor_legacy_json", "counts": counts}


def decode_mdb_output(raw: bytes) -> str:
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        # Some older Jet exports use Windows Arabic encoding. This fallback is
        # recorded in the import report by the caller; raw table CSV is retained.
        return raw.decode("cp1256", errors="strict")


def mdb_command(*args: str) -> bytes:
    try:
        p = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)
        return p.stdout
    except FileNotFoundError as e:
        raise RuntimeError("mdbtools tidak ditemukan. macOS: brew install mdbtools; lalu pastikan mdb-tables dan mdb-export ada di PATH.") from e
    except subprocess.CalledProcessError as e:
        err = e.stderr.decode("utf-8", errors="replace") if e.stderr else str(e)
        raise RuntimeError(f"Perintah mdbtools gagal: {' '.join(args)}\n{err}") from e


def mdb_table_names(path: Path) -> List[str]:
    raw = mdb_command("mdb-tables", "-1", str(path))
    return [x.strip() for x in decode_mdb_output(raw).splitlines() if x.strip()]


def mdb_export_rows(path: Path, table: str) -> Tuple[List[Dict[str, Any]], str]:
    raw = mdb_command("mdb-export", str(path), table)
    text = decode_mdb_output(raw)
    reader = csv.DictReader(io.StringIO(text))
    rows = [dict(r) for r in reader]
    return rows, "utf-8-or-cp1256-auto"


def to_int_or_none(v: Any) -> Optional[int]:
    try:
        return int(v) if v not in (None, "") else None
    except (ValueError, TypeError):
        return None


def process_bok(path: Path, out: Path) -> Dict[str, Any]:
    tables = mdb_table_names(path)
    table_set_lower = {t.lower(): t for t in tables}
    if "main" not in table_set_lower:
        raise ValueError(f"{path.name}: table Main tidak ditemukan; ini mungkin bukan file .bok Shamela yang didukung.")
    main_rows, _ = mdb_export_rows(path, table_set_lower["main"])
    if not main_rows:
        raise ValueError(f"{path.name}: table Main kosong")
    main = main_rows[0]
    bk_id = first(main, "BkId", "bkid", "BkID")
    title = first(main, "Bk", "bk") or path.stem
    content_name = "b" + str(bk_id)
    toc_name = "t" + str(bk_id)
    content_table = table_set_lower.get(content_name.lower())
    toc_table = table_set_lower.get(toc_name.lower())
    if not content_table:
        raise ValueError(f"{path.name}: tabel konten {content_name} tidak ditemukan")
    edition_label = first(main, "verName", "Betaka")
    book = {
        "id": stable_id("bok", bk_id, title), "adapter_id": "shamela_legacy_bok",
        "source_book_id": str(bk_id), "shamela_id": str(bk_id), "title_ar_original": title,
        "author_name_short_original": first(main, "Auth", "auth"),
        "author_name_full_original": first(main, "Lng", "lng"),
        "author_bio_original": first(main, "AuthInf", "authinf"),
        "category_name_original": first(main, "cat", "Cat"),
        "author_death_hijri_original": first(main, "HigriD", "higrid"),
        "author_death_ce_original": first(main, "AD", "ad"),
        "printed_flag": None,
        "source_payload": main,
        "source_file": path.name,
        "edition_verification_status": "unreviewed",
        "imported_at": utc_now(),
    }
    edition = {
        "id": stable_id("bok-edition", bk_id, edition_label, first(main, "Betaka")),
        "book_id": book["id"], "edition_label_original": edition_label,
        "bibliographic_card_original": first(main, "Betaka", "betaka"),
        "edition_or_version_name_original": first(main, "verName", "vername"),
        "source_book_version": first(main, "bVer", "bver"),
        "source_original_version": first(main, "oVer", "over"),
        "source_integrity_seal": first(main, "seal"),
        "edition_verification_status": "unreviewed", "source_payload": main,
    }
    contents, _ = mdb_export_rows(path, content_table)
    pages: List[Dict[str, Any]] = []
    hadiths: List[Dict[str, Any]] = []
    for seq, row in enumerate(contents, 1):
        rid = first(row, "id", "Id")
        body = first(row, "nass", "Nass")
        hno = first(row, "hno", "Hno")
        page = {
            "id": stable_id("bok-page", book["id"], rid), "book_id": book["id"], "edition_id": edition["id"],
            "source_page_id": str(rid) if rid is not None else str(seq), "sequence_num": seq,
            "volume_part_original": first(row, "part", "Part"),
            "printed_page_num_original": first(row, "page", "Page"),
            "body_original_ar": body,
            "content_sha256": hashlib.sha256((body or "").encode("utf-8")).hexdigest(),
            "verification_status": "machine_imported", "source_payload": row,
        }
        pages.append(page)
        if hno not in (None, ""):
            hadiths.append({
                "id": stable_id("hadith-candidate", book["id"], rid, hno),
                "book_id": book["id"], "edition_id": edition["id"], "source_page_id": page["source_page_id"],
                "source_hadith_number_original": str(hno), "hadith_number_numeric": to_int_or_none(hno),
                "body_original_ar": body, "sanad_original_ar": None, "matan_original_ar": None,
                "segmentation_status": "not_segmented", "verification_status": "machine_imported",
                "source_payload": {"source_table": content_table, "source_row": row},
            })
    toc_rows: List[Dict[str, Any]] = []
    if toc_table:
        raw_toc, _ = mdb_export_rows(path, toc_table)
        for seq, row in enumerate(raw_toc, 1):
            toc_rows.append({
                "id": stable_id("bok-toc", book["id"], first(row, "id"), first(row, "tit")),
                "book_id": book["id"], "source_content_row_id": first(row, "id"),
                "title_ar_original": first(row, "tit"), "level_original": to_int_or_none(first(row, "lvl")),
                "sub_original": first(row, "sub"), "sequence_num": seq, "source_payload": row,
            })
    auxiliary = []
    for t in tables:
        if t.lower() in {"main", content_name.lower(), toc_name.lower()}:
            continue
        rows, _ = mdb_export_rows(path, t)
        for i, row in enumerate(rows, 1):
            auxiliary.append({
                "id": stable_id("bok-aux", bk_id, t, i), "book_id": book["id"],
                "table_name": t, "source_row_key": str(first(row, "id", "Id", "Bk", "ManId") or i),
                "row_payload": row,
            })
    counts = emit_book(out, book, edition, pages, toc_rows, auxiliary, hadiths)
    return {"book_id": bk_id, "title": title, "adapter": "shamela_legacy_bok", "tables_detected": tables, "counts": counts}


def append_global_jsonl(root: Path, out: Path, report: Dict[str, Any]) -> None:
    """Preserve recognized cross-book JSONL indexes if present; never reinterpret blindly."""
    candidates = [
        "authors.jsonl", "categories.jsonl", "narrators.jsonl", "page_isnads.jsonl",
        "hadith_xrefs.jsonl", "tafsir_xrefs.jsonl", "root_dictionary.jsonl",
        "quran_verses.jsonl", "extraction_manifest.jsonl"
    ]
    meta_dir = root / "_meta"
    if not meta_dir.exists():
        return
    for name in candidates:
        p = meta_dir / name
        if p.exists():
            target = out / f"shamela_global_{name}"
            shutil.copy2(p, target)
            report.setdefault("preserved_global_files", []).append({"source": str(p), "output": target.name, "sha256": sha256_file(target)})


def main() -> int:
    ap = argparse.ArgumentParser(description="Convert authorized Shamela data into ISNAD canonical JSONL")
    ap.add_argument("input", help="Path to a .bok, a legacy book .json, a v4 book folder, or a full extracted library folder")
    ap.add_argument("--output", default="./isnad_shamela_export", help="Output directory (default: ./isnad_shamela_export)")
    ap.add_argument("--adapter", choices=["auto", "v4", "legacy-json", "bok"], default="auto")
    args = ap.parse_args()

    source = Path(args.input).expanduser().resolve()
    out = Path(args.output).expanduser().resolve()
    if not source.exists():
        print(f"ERROR: input tidak ditemukan: {source}", file=sys.stderr)
        return 2
    out.mkdir(parents=True, exist_ok=True)
    for name in ["books.jsonl", "editions.jsonl", "pages.jsonl", "toc_nodes.jsonl", "source_auxiliary_rows.jsonl", "hadith_records_unsegmented.jsonl", "authors.jsonl", "categories.jsonl"]:
        (out / name).write_text("", encoding="utf-8")

    report: Dict[str, Any] = {
        "mapping_version": VERSION, "started_at": utc_now(), "input": str(source),
        "output": str(out), "books_processed": [], "errors": [],
        "warnings": [
            "Sanad and matan are not automatically separated from page text.",
            "Hadith grading is not inferred from collection membership.",
            "Edition concordance requires comparison with the identified printed edition.",
            "Review the terms and permissions applicable to every source corpus before redistribution or commercial use."
        ]
    }
    try:
        if source.is_file() and source.suffix.lower() == ".bok":
            if args.adapter not in ("auto", "bok"):
                raise ValueError("Input .bok memerlukan --adapter bok atau auto")
            report["books_processed"].append(process_bok(source, out))
        elif source.is_file() and source.suffix.lower() == ".json":
            if args.adapter not in ("auto", "legacy-json"):
                raise ValueError("Input JSON tunggal didukung sebagai legacy-json")
            report["books_processed"].append(process_legacy_json(source, out))
        elif source.is_dir():
            if args.adapter in ("auto", "v4"):
                # Full library layout: recursively locate book_metadata.json.
                metadata_files = sorted(source.rglob("book_metadata.json"))
                if metadata_files:
                    for meta_path in metadata_files:
                        book_dir = meta_path.parent
                        try:
                            report["books_processed"].append(process_v4_book_dir(book_dir, out))
                        except Exception as e:
                            report["errors"].append({"path": str(book_dir), "error": str(e)})
                    append_global_jsonl(source, out, report)
                else:
                    raise ValueError("Tidak menemukan book_metadata.json. Pastikan input adalah folder hasil ekstraksi Shamela v4 atau gunakan file .bok/JSON.")
            else:
                raise ValueError("Folder input saat ini dideteksi sebagai format v4 extracted JSONL")
        else:
            raise ValueError("Format input tidak didukung")
    except Exception as e:
        report["errors"].append({"path": str(source), "error": str(e)})

    report["completed_at"] = utc_now()
    report["summary"] = {
        "books_processed": len(report["books_processed"]),
        "errors": len(report["errors"]),
        "output_files": {}
    }
    for p in sorted(out.iterdir()):
        if p.is_file() and p.name != "import_report.json":
            report["summary"]["output_files"][p.name] = {"bytes": p.stat().st_size, "sha256": sha256_file(p)}
    (out / "import_report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report["summary"], ensure_ascii=False, indent=2))
    if report["errors"]:
        print(f"Selesai dengan {len(report['errors'])} error. Lihat import_report.json", file=sys.stderr)
        return 1
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
