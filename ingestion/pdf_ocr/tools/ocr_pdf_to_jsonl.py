#!/usr/bin/env python3
"""OCR scanned Arabic Hadith PDFs into resumable, page-level JSONL.

Important: this creates OCR candidates, NOT verified Hadith records. It deliberately
keeps sanad/matan segmentation empty until a human reviewer checks the source scan.
"""
from __future__ import annotations
import argparse, hashlib, json, os, sys, time
from pathlib import Path
from typing import Any

try:
    import fitz
    import pytesseract
    from PIL import Image, ImageOps
    from pytesseract import Output
except ImportError as exc:
    raise SystemExit(f"Missing dependency: {exc}. Install requirements.txt first.")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def image_for_page(doc: fitz.Document, page_index: int, dpi: int, max_width: int) -> Image.Image:
    page = doc[page_index]
    imgs = page.get_images(full=True)
    img = None
    # Most scans in the supplied source files are one full-page image. Use its
    # native pixels where possible instead of rendering it at a lower resolution.
    if len(imgs) == 1:
        try:
            raw = doc.extract_image(imgs[0][0])['image']
            import io
            img = Image.open(io.BytesIO(raw)).convert('L')
        except Exception:
            img = None
    if img is None:
        scale = dpi / 72.0
        pix = page.get_pixmap(matrix=fitz.Matrix(scale, scale), colorspace=fitz.csGRAY, alpha=False)
        import io
        img = Image.open(io.BytesIO(pix.tobytes('png'))).convert('L')
    if img.width > max_width:
        h = round(img.height * max_width / img.width)
        img = img.resize((max_width, h), Image.Resampling.LANCZOS)
    # Mild contrast normalization only; no aggressive thresholding that can erase diacritics.
    img = ImageOps.autocontrast(img, cutoff=1)
    return img


def ocr_page(img: Image.Image, lang: str, psm: int) -> tuple[str, float | None, int]:
    config = f'--oem 1 --psm {psm}'
    data = pytesseract.image_to_data(img, lang=lang, config=config, output_type=Output.DICT)
    grouped: dict[tuple[int, int, int], list[tuple[int, str]]] = {}
    confidences: list[float] = []
    count = 0
    for i, token in enumerate(data.get('text', [])):
        token = (token or '').strip()
        try:
            conf = float(data['conf'][i])
        except (ValueError, TypeError, KeyError):
            conf = -1
        if token and conf >= 0:
            key = (int(data['block_num'][i]), int(data['par_num'][i]), int(data['line_num'][i]))
            grouped.setdefault(key, []).append((int(data['word_num'][i]), token))
            confidences.append(conf)
            count += 1
    lines = []
    for key in sorted(grouped):
        words = [w for _, w in sorted(grouped[key], key=lambda x: x[0])]
        if words:
            lines.append(' '.join(words))
    text = '\n'.join(lines).strip()
    mean = round(sum(confidences) / len(confidences), 2) if confidences else None
    return text, mean, count


def load_completed(output: Path) -> set[int]:
    done: set[int] = set()
    if not output.exists():
        return done
    with output.open('r', encoding='utf-8') as f:
        for line in f:
            try:
                rec = json.loads(line)
                done.add(int(rec['pdf_physical_page']))
            except Exception:
                continue
    return done


def main() -> int:
    ap = argparse.ArgumentParser(description='OCR a scanned Arabic Hadith PDF to page-level JSONL.')
    ap.add_argument('--pdf', required=True, help='Path to input PDF')
    ap.add_argument('--book-id', required=True, help='e.g. sahih_al_bukhari or sunan_ibn_majah')
    ap.add_argument('--output', required=True, help='Output JSONL path')
    ap.add_argument('--language', default='ara', help='Tesseract language, default ara')
    ap.add_argument('--psm', type=int, default=4, help='Tesseract page segmentation mode, default 4')
    ap.add_argument('--dpi', type=int, default=180, help='Render DPI for non-image pages, default 180')
    ap.add_argument('--max-width', type=int, default=1600, help='Maximum OCR image width, default 1600')
    ap.add_argument('--start-page', type=int, default=1, help='1-based first physical PDF page')
    ap.add_argument('--end-page', type=int, default=None, help='1-based last physical PDF page, inclusive')
    ap.add_argument('--limit', type=int, default=None, help='Maximum pages to process in this run')
    ap.add_argument('--resume', action='store_true', help='Skip physical pages already present in output JSONL')
    ap.add_argument('--manifest', default=None, help='Optional books.json to copy source SHA256 from')
    args = ap.parse_args()

    pdf = Path(args.pdf).expanduser().resolve()
    out = Path(args.output).expanduser().resolve()
    if not pdf.exists():
        raise SystemExit(f'PDF not found: {pdf}')
    out.parent.mkdir(parents=True, exist_ok=True)
    digest = sha256_file(pdf)
    doc = fitz.open(pdf)
    total = len(doc)
    start = max(1, args.start_page)
    end = min(total, args.end_page or total)
    if start > end:
        raise SystemExit('start-page must be <= end-page')
    done = load_completed(out) if args.resume else set()
    version = str(pytesseract.get_tesseract_version())
    processed = 0
    errors_path = out.with_suffix('.errors.jsonl')
    started = time.time()
    mode = 'a' if args.resume and out.exists() else 'w'
    with out.open(mode, encoding='utf-8') as fout, errors_path.open('a', encoding='utf-8') as ferr:
        for physical_page in range(start, end + 1):
            if physical_page in done:
                continue
            try:
                img = image_for_page(doc, physical_page - 1, args.dpi, args.max_width)
                text, mean_conf, word_count = ocr_page(img, args.language, args.psm)
                rec: dict[str, Any] = {
                    'record_type': 'source_page_ocr',
                    'book_id': args.book_id,
                    'source_file': pdf.name,
                    'source_pdf_sha256': digest,
                    'pdf_physical_page': physical_page,
                    'pdf_page_total': total,
                    'printed_page_number': None,
                    'printed_page_number_status': 'not_detected',
                    'text_ocr': text,
                    'ocr': {
                        'engine': 'Tesseract OCR',
                        'engine_version': version,
                        'language': args.language,
                        'psm': args.psm,
                        'dpi': args.dpi,
                        'max_image_width': args.max_width,
                        'mean_confidence': mean_conf,
                        'recognized_word_count': word_count,
                        'status': 'ocr_completed_unverified' if text else 'ocr_empty'
                    },
                    'verification': {
                        'status': 'unverified',
                        'reviewer': None,
                        'verified_at': None,
                        'notes': 'OCR candidate only. Compare against the original scanned PDF page before using as canonical Hadith text.'
                    },
                    'segmentation': {
                        'status': 'not_segmented',
                        'hadith_record_ids': []
                    },
                    'source_reference': {
                        'pdf_file': pdf.name,
                        'physical_page': physical_page,
                        'page_image_in_source_pdf': True
                    }
                }
                fout.write(json.dumps(rec, ensure_ascii=False) + '\n')
                fout.flush()
                processed += 1
                if processed % 10 == 0 or physical_page == end:
                    elapsed = time.time() - started
                    print(f'[{args.book_id}] processed={processed} page={physical_page}/{total} elapsed={elapsed:.1f}s', flush=True)
                if args.limit and processed >= args.limit:
                    break
            except Exception as exc:
                err = {'book_id': args.book_id, 'source_file': pdf.name, 'pdf_physical_page': physical_page, 'error': repr(exc)}
                ferr.write(json.dumps(err, ensure_ascii=False) + '\n')
                ferr.flush()
                print(f'ERROR page {physical_page}: {exc}', file=sys.stderr, flush=True)
    print(f'Done. New pages={processed}; output={out}; source_sha256={digest}')
    return 0

if __name__ == '__main__':
    raise SystemExit(main())
