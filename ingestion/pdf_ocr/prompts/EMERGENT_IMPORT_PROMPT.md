# EMERGENT IMPLEMENTATION PROMPT — ISNAD SCANNED HADITH CORPUS

Integrate this ingestion package into the existing ISNAD application. Preserve the existing UI and working functionality. Do not claim that the full Hadith corpus has already been imported or verified.

## Source files to register

The application owner will upload these exact scan PDFs to private server storage:

1. `Shahih Bbukhari.pdf` — 1,753 physical PDF pages — book ID `sahih_al_bukhari`.
2. `Sunan Ibn Majjah.pdf` — 1,568 physical PDF pages — book ID `sunan_ibn_majah`.

Use `metadata/books.json` as the observed source metadata and verify each file against the SHA-256 in that file. If a hash does not match, stop and ask for the correct source file; do not import under a misleading identity.

Important: the title page of the supplied Sunan Ibn Majah scan labels it `الجزء الأول` (Part/Volume One). Do not represent it as the complete multi-part work.

## Implement these backend capabilities

1. Add private source-PDF registration and storage.
2. Add an admin-only import screen with book selection, source filename, SHA-256, page count, page range, OCR language, PSM, DPI, and max image width.
3. Run OCR as a background job, never inside a normal HTTP request. Process small page batches, persist progress, support retries, pause/resume, and page-level error logs.
4. Use the supplied `tools/ocr_pdf_to_jsonl.py` as the reference implementation. Ensure the worker has PyMuPDF, Tesseract and Arabic traineddata (`ara`).
5. Write one JSONL record per physical PDF page. Do not store the whole book as one huge JSON response.
6. Save the exact source PDF page locator, PDF SHA-256, OCR engine/version, OCR confidence, raw OCR output, and verification status.
7. Keep OCR text separate from canonical Hadith text. Never overwrite raw OCR during editing.
8. Provide an admin review screen with the original source page image/PDF viewer beside the OCR text. Reviewers must be able to edit a verified transcription while preserving the original OCR revision.
9. Do not automatically infer hadith boundaries, sanad/matan division, narrator identities, grading, or printed page numbers from low-confidence OCR. These require separate validation.
10. Once a human verifies a Hadith segment, create a canonical Hadith record and attach one or more source-page locations. Store sanad and matan independently only when their boundaries have been checked.
11. Preserve unknown source tables/metadata and source text. Do not discard source information because it does not fit a known field.
12. Add full-text search over OCR text with a visible label that results may be unverified. Do not show them as canonical Hadith records until reviewed.
13. Add import analytics: total pages, processed pages, errors, OCR confidence distribution, pending review pages, verified pages, and segmented Hadith count.

## Required statuses

- `pending_ocr`
- `ocr_completed_unverified`
- `needs_manual_review`
- `verified_against_scan`
- `verified_by_subject_expert`
- `ocr_error`

Only records in `verified_against_scan` or `verified_by_subject_expert` may be promoted to a canonical display of the source text. A scholarly quality assessment is a separate record and must not be inferred from OCR status.

## Database

Use `sql/schema.sql` as the proposed PostgreSQL schema. Adapt names if the current ISNAD database already has equivalent tables; do not create duplicate parallel user/auth systems. Maintain foreign keys and unique source-page identifiers.

## Sample records

The `samples/` directory contains only one OCR sample page for each source PDF:
- Bukhari physical PDF page 22.
- Ibn Majah physical PDF page 4.

These samples are deliberately marked `unverified`. They are smoke-test records, not the complete text and not a validated Hadith dataset.

## Acceptance tests

- Both PDFs can be registered and their hashes/page counts checked.
- An admin can start a page-range OCR job.
- OCR continues after a worker restart without duplicating completed pages.
- A reviewer can open the original page and compare it with OCR text.
- OCR edits do not destroy the raw OCR or original scan.
- Page OCR can be searched and is visibly labeled unverified.
- A Hadith cannot be marked verified without a reviewer and source-page reference.
- Sanad/matan records preserve their source page links.
- The Sunan Ibn Majah file is clearly labeled as Part/Volume One according to its title page.
- User-facing search never describes OCR candidate text as verified source text.

Do not fabricate results, source details, printed pagination, or Hadith segmentation. Complete integration with a small test range first; then process the complete source PDFs in resumable batches.
