# Upload checklist for Emergent

Upload these three items to the ISNAD project:

1. `ISNAD_Hadith_PDF_Ingestion_Kit.zip` (this developer integration package)
2. `Shahih Bbukhari.pdf` (original 56 MB source file)
3. `Sunan Ibn Majjah.pdf` (original 42 MB source file)

After uploading, provide `prompts/EMERGENT_IMPORT_PROMPT.md` to the project agent. Tell it to implement the importer in small batches, first testing 5–10 pages and showing the original page beside OCR before running the complete 3,321-page process.

Do not paste the whole OCR output into a single prompt. Let the backend worker produce JSONL incrementally and store each page in the database.
