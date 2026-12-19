-- ISNAD canonical ingestion schema (PostgreSQL)
-- Source-preserving foundation; adapt indexes/partitioning after measuring the actual corpus.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS source_catalogues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_name TEXT NOT NULL,
  source_product TEXT,
  source_version TEXT,
  source_url TEXT,
  access_basis TEXT,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  source_payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS authors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_catalogue_id UUID REFERENCES source_catalogues(id),
  source_author_id TEXT,
  name_ar_original TEXT,
  name_latin TEXT,
  death_hijri_original TEXT,
  death_ce INTEGER,
  biography_original TEXT,
  source_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (source_catalogue_id, source_author_id)
);

CREATE TABLE IF NOT EXISTS categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_catalogue_id UUID REFERENCES source_catalogues(id),
  source_category_id TEXT,
  name_ar_original TEXT NOT NULL,
  name_latin TEXT,
  parent_category_id UUID REFERENCES categories(id),
  source_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (source_catalogue_id, source_category_id)
);

CREATE TABLE IF NOT EXISTS books (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_catalogue_id UUID NOT NULL REFERENCES source_catalogues(id),
  source_book_id TEXT NOT NULL,
  shamela_id TEXT,
  title_ar_original TEXT NOT NULL,
  title_latin TEXT,
  book_type TEXT,
  category_id UUID REFERENCES categories(id),
  main_author_id UUID REFERENCES authors(id),
  printed_flag BOOLEAN,
  source_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (source_catalogue_id, source_book_id)
);
CREATE INDEX IF NOT EXISTS idx_books_title_ar ON books USING gin (to_tsvector('simple', coalesce(title_ar_original,'')));

CREATE TABLE IF NOT EXISTS editions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  edition_label_original TEXT,
  publisher_original TEXT,
  editor_original TEXT,
  publication_place_original TEXT,
  publication_year_hijri TEXT,
  publication_year_ce TEXT,
  volume_count INTEGER,
  printed_flag BOOLEAN,
  edition_verification_status TEXT NOT NULL DEFAULT 'unreviewed',
  bibliographic_card_original TEXT,
  source_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  CHECK (edition_verification_status IN ('unreviewed','machine_imported','text_checked','bibliography_checked','edition_compared','expert_verified','rejected'))
);

CREATE TABLE IF NOT EXISTS source_pages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  edition_id UUID REFERENCES editions(id),
  source_page_id TEXT NOT NULL,
  sequence_num BIGINT,
  volume_part_original TEXT,
  printed_page_num_original TEXT,
  body_original_ar TEXT,
  footnotes_original_ar TEXT,
  hints_original JSONB,
  services_raw JSONB,
  source_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  content_sha256 TEXT,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (book_id, source_page_id)
);
CREATE INDEX IF NOT EXISTS idx_source_pages_book_sequence ON source_pages(book_id, sequence_num);
CREATE INDEX IF NOT EXISTS idx_source_pages_hno_search ON source_pages(book_id, printed_page_num_original);

CREATE TABLE IF NOT EXISTS source_toc_nodes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  source_title_id TEXT,
  source_page_id TEXT,
  parent_toc_node_id UUID REFERENCES source_toc_nodes(id),
  title_ar_original TEXT NOT NULL,
  level_original INTEGER,
  sequence_num BIGINT,
  source_payload JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_toc_book_sequence ON source_toc_nodes(book_id, sequence_num);

CREATE TABLE IF NOT EXISTS source_person_mentions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  source_page_id TEXT,
  source_person_id TEXT,
  person_name_original_ar TEXT,
  mention_type TEXT,
  source_payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS narrators (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_catalogue_id UUID REFERENCES source_catalogues(id),
  source_person_id TEXT,
  name_ar_original TEXT NOT NULL,
  name_latin TEXT,
  kunya_original TEXT,
  nisbah_original TEXT,
  birth_hijri_original TEXT,
  death_hijri_original TEXT,
  tabaqah_original TEXT,
  biography_original TEXT,
  verification_status TEXT NOT NULL DEFAULT 'unreviewed',
  source_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  CHECK (verification_status IN ('unreviewed','machine_imported','text_checked','bibliography_checked','edition_compared','expert_verified','rejected'))
);
CREATE INDEX IF NOT EXISTS idx_narrators_name_ar ON narrators (name_ar_original);

CREATE TABLE IF NOT EXISTS hadith_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  edition_id UUID REFERENCES editions(id),
  source_page_id TEXT,
  source_hadith_number_original TEXT,
  hadith_number_numeric BIGINT,
  body_original_ar TEXT,
  sanad_original_ar TEXT,
  matan_original_ar TEXT,
  segmentation_status TEXT NOT NULL DEFAULT 'not_segmented',
  verification_status TEXT NOT NULL DEFAULT 'machine_imported',
  source_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  CHECK (segmentation_status IN ('not_segmented','candidate_segments','human_reviewed','verified')),
  CHECK (verification_status IN ('unreviewed','machine_imported','text_checked','bibliography_checked','edition_compared','expert_verified','rejected'))
);
CREATE INDEX IF NOT EXISTS idx_hadith_book_num ON hadith_records(book_id, hadith_number_numeric);

CREATE TABLE IF NOT EXISTS sanad_chains (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hadith_id UUID NOT NULL REFERENCES hadith_records(id) ON DELETE CASCADE,
  source_chain_id TEXT,
  chain_text_original_ar TEXT,
  chain_order_original INTEGER,
  verification_status TEXT NOT NULL DEFAULT 'unreviewed',
  source_payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS sanad_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chain_id UUID NOT NULL REFERENCES sanad_chains(id) ON DELETE CASCADE,
  sequence_no INTEGER NOT NULL,
  narrator_id UUID REFERENCES narrators(id),
  narrator_name_original_ar TEXT,
  transmission_formula_original_ar TEXT,
  source_link_type TEXT,
  verification_status TEXT NOT NULL DEFAULT 'unreviewed',
  UNIQUE(chain_id, sequence_no)
);

CREATE TABLE IF NOT EXISTS source_auxiliary_rows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id UUID NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  table_name TEXT NOT NULL,
  source_row_key TEXT,
  row_payload JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_aux_table ON source_auxiliary_rows(book_id, table_name);

CREATE TABLE IF NOT EXISTS import_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  adapter_id TEXT NOT NULL,
  source_file TEXT,
  source_checksum_sha256 TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'running',
  rows_read BIGINT NOT NULL DEFAULT 0,
  rows_written BIGINT NOT NULL DEFAULT 0,
  rows_rejected BIGINT NOT NULL DEFAULT 0,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  error_details TEXT
);
