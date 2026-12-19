-- ISNAD source-aware scanned Hadith corpus schema (PostgreSQL)
-- OCR text is explicitly unverified until checked against source page images.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS source_books (
  book_id TEXT PRIMARY KEY,
  canonical_title_ar TEXT NOT NULL,
  title_latin TEXT,
  author_as_shown_ar TEXT,
  author_latin TEXT,
  author_dates_as_shown TEXT,
  edition_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  source_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS source_files (
  source_file_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id TEXT NOT NULL REFERENCES source_books(book_id),
  original_filename TEXT NOT NULL,
  storage_uri TEXT NOT NULL,
  sha256 CHAR(64) NOT NULL,
  pdf_page_total INTEGER NOT NULL CHECK (pdf_page_total > 0),
  file_size_bytes BIGINT,
  pdf_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(book_id, sha256)
);

CREATE TABLE IF NOT EXISTS source_pages (
  source_page_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_file_id UUID NOT NULL REFERENCES source_files(source_file_id) ON DELETE CASCADE,
  pdf_physical_page INTEGER NOT NULL CHECK (pdf_physical_page > 0),
  printed_page_label TEXT,
  page_image_uri TEXT,
  page_sha256 CHAR(64),
  page_kind TEXT NOT NULL DEFAULT 'unknown',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(source_file_id, pdf_physical_page)
);

CREATE TABLE IF NOT EXISTS page_ocr (
  page_ocr_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_page_id UUID NOT NULL REFERENCES source_pages(source_page_id) ON DELETE CASCADE,
  ocr_engine TEXT NOT NULL,
  ocr_engine_version TEXT,
  language_code TEXT NOT NULL DEFAULT 'ara',
  psm INTEGER,
  render_dpi INTEGER,
  ocr_text_raw TEXT NOT NULL DEFAULT '',
  mean_confidence NUMERIC(5,2),
  recognized_word_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('ocr_completed_unverified','ocr_empty','ocr_error')),
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified','needs_manual_review','verified_against_scan','rejected')),
  reviewer TEXT,
  verified_at TIMESTAMPTZ,
  verification_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(source_page_id, ocr_engine, ocr_engine_version, language_code, psm)
);

CREATE INDEX IF NOT EXISTS idx_page_ocr_text_search ON page_ocr USING GIN (to_tsvector('simple', ocr_text_raw));
CREATE INDEX IF NOT EXISTS idx_source_pages_file_page ON source_pages(source_file_id, pdf_physical_page);

CREATE TABLE IF NOT EXISTS hadith_records (
  hadith_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_book_id TEXT NOT NULL REFERENCES source_books(book_id),
  book_number TEXT,
  chapter_number TEXT,
  chapter_title_ar TEXT,
  hadith_number_printed TEXT,
  hadith_number_editorial TEXT,
  full_hadith_ar_original TEXT,
  sanad_ar_original TEXT,
  matan_ar_original TEXT,
  segmentation_status TEXT NOT NULL DEFAULT 'not_segmented' CHECK (segmentation_status IN ('not_segmented','machine_candidate_unverified','human_verified')),
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified','needs_manual_review','verified_against_scan','verified_by_subject_expert')),
  verified_by TEXT,
  verified_at TIMESTAMPTZ,
  source_text_sha256 CHAR(64),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS hadith_source_locations (
  hadith_source_location_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hadith_id UUID NOT NULL REFERENCES hadith_records(hadith_id) ON DELETE CASCADE,
  source_page_id UUID NOT NULL REFERENCES source_pages(source_page_id),
  printed_volume TEXT,
  printed_page TEXT,
  page_region JSONB,
  source_note TEXT,
  UNIQUE(hadith_id, source_page_id, printed_volume, printed_page)
);

CREATE TABLE IF NOT EXISTS narrators (
  narrator_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name_ar TEXT NOT NULL,
  name_normalized TEXT,
  transliteration TEXT,
  kunya TEXT,
  nisbah TEXT,
  death_hijri TEXT,
  death_gregorian TEXT,
  tabaqah TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  verification_status TEXT NOT NULL DEFAULT 'unverified'
);

CREATE TABLE IF NOT EXISTS hadith_sanad_nodes (
  sanad_node_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hadith_id UUID NOT NULL REFERENCES hadith_records(hadith_id) ON DELETE CASCADE,
  source_page_id UUID REFERENCES source_pages(source_page_id),
  sanad_route_key TEXT NOT NULL DEFAULT 'main',
  sequence_no INTEGER NOT NULL CHECK (sequence_no > 0),
  narrator_id UUID REFERENCES narrators(narrator_id),
  name_as_written_ar TEXT NOT NULL,
  transmission_formula_ar TEXT,
  verification_status TEXT NOT NULL DEFAULT 'unverified',
  UNIQUE(hadith_id, sanad_route_key, sequence_no)
);

CREATE TABLE IF NOT EXISTS sanad_scholar_assessments (
  assessment_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  narrator_id UUID REFERENCES narrators(narrator_id),
  hadith_id UUID REFERENCES hadith_records(hadith_id),
  scholar_name_ar TEXT,
  scholar_name_latin TEXT,
  assessment_text_ar TEXT NOT NULL,
  assessment_translation TEXT,
  source_work TEXT NOT NULL,
  volume TEXT,
  page TEXT,
  verification_status TEXT NOT NULL DEFAULT 'unverified',
  source_page_id UUID REFERENCES source_pages(source_page_id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (narrator_id IS NOT NULL OR hadith_id IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS import_jobs (
  import_job_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id TEXT NOT NULL REFERENCES source_books(book_id),
  source_file_id UUID REFERENCES source_files(source_file_id),
  job_type TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','running','completed','completed_with_errors','failed','cancelled')),
  total_pages INTEGER,
  processed_pages INTEGER NOT NULL DEFAULT 0,
  failed_pages INTEGER NOT NULL DEFAULT 0,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_summary TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS import_job_pages (
  import_job_id UUID NOT NULL REFERENCES import_jobs(import_job_id) ON DELETE CASCADE,
  pdf_physical_page INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','processing','completed','failed','skipped')),
  error_message TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(import_job_id, pdf_physical_page)
);
