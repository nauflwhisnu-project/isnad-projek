-- ISNAD Unified PostgreSQL Schema Bootstrap
-- Menyelesaikan benturan nama tabel (source_pages, hadith_records, narrators, import_jobs)
-- antara ingestion/pdf_ocr/sql/schema.sql dan ingestion/shamela/schema_postgresql.sql
-- dengan memisahkan keduanya ke schema PostgreSQL yang berbeda.
--
-- Cara pakai dari root workspace:
--   psql "$DATABASE_URL" -f docs/schema_unified_postgresql.sql

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Schema untuk pipeline PDF scan & OCR
CREATE SCHEMA IF NOT EXISTS isnad_pdf;
SET search_path TO isnad_pdf, public;
\i ingestion/pdf_ocr/sql/schema.sql

-- 2. Schema untuk pipeline Maktabah Shamela
CREATE SCHEMA IF NOT EXISTS isnad_shamela;
SET search_path TO isnad_shamela, public;
\i ingestion/shamela/schema_postgresql.sql

-- Reset search_path
SET search_path TO public;
