# ISNAD Hadith PDF Ingestion Package

Versi: 1.0.0  
Bahasa data: Arab (`ara`)  
Tujuan: mengimpor dua PDF scan yang diberikan ke pipeline korpus ISNAD secara terstruktur dan dapat dilacak kembali ke halaman sumber.

## Penting: status konversi

Dua file sumber adalah **PDF scan berbasis gambar**, bukan PDF berteskst (text layer). Karena itu teks tidak dapat diekstrak secara langsung. Paket ini berisi:

1. Metadata kitab yang ditranskripsikan dari halaman judul/hak cipta yang terlihat.
2. SHA-256 untuk mengikat metadata ke dua file sumber yang persis diberikan.
3. Manifest seluruh halaman fisik.
4. JSONL contoh OCR dari satu halaman isi per kitab, secara eksplisit berstatus `unverified`.
5. Pipeline OCR Python yang bisa dijalankan di backend/worker Emergent untuk seluruh halaman.
6. JSON Schema dan skema PostgreSQL untuk memisahkan scan sumber, OCR halaman, dan rekaman hadis yang sudah diverifikasi.

**Paket ini belum berisi transkripsi lengkap 3.321 halaman.** OCR penuh perlu dijalankan pada server/worker yang memiliki Tesseract Arabic. Hasil OCR juga bukan teks kanonis sebelum diperiksa terhadap scan.

## Identitas file sumber

| Book ID | Nama file sumber | Halaman PDF fisik | SHA-256 |
|---|---|---:|---|
| `sahih_al_bukhari` | `Shahih Bbukhari.pdf` | 1.753 | lihat `metadata/books.json` |
| `sunan_ibn_majah` | `Sunan Ibn Majjah.pdf` | 1.568 | lihat `metadata/books.json` |

Catatan penting: halaman judul PDF Sunan Ibn Majah menyebut `الجزء الأول` (bagian/jilid pertama). Jangan menandainya sebagai keseluruhan karya Sunan Ibn Majah tanpa file bagian/jilid lainnya.

## Struktur paket

```text
ISNAD_Hadith_PDF_Ingestion/
├── manifest.json
├── README.md
├── requirements.txt
├── Dockerfile
├── metadata/
│   ├── books.json
│   └── page_manifest.jsonl
├── schemas/
│   ├── page_ocr.schema.json
│   └── hadith_record.schema.json
├── sql/
│   └── schema.sql
├── tools/
│   ├── ocr_pdf_to_jsonl.py
│   └── validate_jsonl.py
├── samples/
│   ├── sahih_al_bukhari_sample_pages.jsonl
│   └── sunan_ibn_majah_sample_pages.jsonl
└── prompts/
    └── EMERGENT_IMPORT_PROMPT.md
```

## Cara memasukkan ke Emergent

1. Ekstrak ZIP paket ini ke project repository ISNAD.
2. Upload **dua PDF sumber asli** secara terpisah ke storage/server project (jangan mengubahnya menjadi gambar screenshot yang terpisah bila tidak diperlukan).
3. Simpan PDF di lokasi private seperti `private/source_corpus/`, bukan direktori publik.
4. Salin `prompts/EMERGENT_IMPORT_PROMPT.md` ke agent Emergent.
5. Minta Emergent menambahkan admin workflow untuk mendaftarkan PDF, membuat import job, menjalankan OCR per batch, menyimpan JSONL, dan menampilkan progress.
6. Pastikan Tesseract dengan bahasa `ara` terpasang di worker. `Dockerfile` dalam paket ini memberi contoh lingkungan Linux.
7. Uji terlebih dahulu pada halaman contoh yang tercantum di manifest sebelum memulai seluruh halaman.

## Menjalankan OCR lokal / server

Prasyarat: Python 3.10+, Tesseract OCR dengan traineddata Arabic (`ara`), dan dependencies di `requirements.txt`.

```bash
python -m pip install -r requirements.txt
```

Pada Ubuntu/Debian:

```bash
sudo apt-get update
sudo apt-get install -y tesseract-ocr tesseract-ocr-ara
```

OCR seluruh PDF Sahih al-Bukhari:

```bash
python tools/ocr_pdf_to_jsonl.py \
  --pdf "./private/source_corpus/Shahih Bbukhari.pdf" \
  --book-id sahih_al_bukhari \
  --output "./data/ocr/sahih_al_bukhari_pages.jsonl" \
  --language ara --psm 4 --dpi 180 --max-width 1600 --resume
```

OCR seluruh PDF Sunan Ibn Majah:

```bash
python tools/ocr_pdf_to_jsonl.py \
  --pdf "./private/source_corpus/Sunan Ibn Majjah.pdf" \
  --book-id sunan_ibn_majah \
  --output "./data/ocr/sunan_ibn_majah_pages.jsonl" \
  --language ara --psm 4 --dpi 180 --max-width 1600 --resume
```

Contoh untuk batch pertama 1–100 halaman:

```bash
python tools/ocr_pdf_to_jsonl.py --pdf "./private/source_corpus/Shahih Bbukhari.pdf" --book-id sahih_al_bukhari --output "./data/ocr/sahih_al_bukhari_pages.jsonl" --start-page 1 --end-page 100 --language ara --psm 4 --max-width 1600 --resume
```

Gunakan `--resume` saat menjalankan batch berikutnya dengan output yang sama. Script melewati nomor halaman yang sudah ada di JSONL.

Validasi hasil JSONL:

```bash
python tools/validate_jsonl.py ./data/ocr/sahih_al_bukhari_pages.jsonl
python tools/validate_jsonl.py ./data/ocr/sunan_ibn_majah_pages.jsonl
```

## Makna field utama

- `pdf_physical_page`: nomor halaman fisik di file PDF, mulai dari 1. Ini adalah locator yang stabil untuk memeriksa scan.
- `printed_page_number`: kosong sampai nomor halaman cetak berhasil dideteksi dan diverifikasi secara terpisah.
- `text_ocr`: hasil OCR mentah; jangan dianggap transkripsi asli yang sudah benar.
- `ocr.mean_confidence`: skor confidence dari engine OCR, bukan tingkat kebenaran ilmiah.
- `verification.status`: harus `unverified` sampai pemeriksa membandingkan seluruh teks dengan gambar sumber.
- `segmentation.status`: `not_segmented` karena satu halaman dapat berisi beberapa hadis, penggalan hadis, syarah, catatan kaki, atau teks editorial.
- `source_pdf_sha256`: memastikan rekaman mengacu ke file sumber yang sama.

## Aturan untuk sanad dan matan

Jangan memisahkan sanad dan matan secara otomatis hanya dari OCR halaman. Satu halaman kitab bisa memuat lebih dari satu hadis, lanjutan sanad dari halaman sebelumnya, keterangan `أخرجه مسلم`, komentar, atau catatan kaki. Tahap segmentasi harus:

1. Mengusulkan batas hadis dan area halaman sebagai kandidat.
2. Menampilkan gambar scan asli di samping teks OCR.
3. Meminta pemeriksa memastikan nomor hadis, bab, sanad, matan, dan catatan kaki.
4. Menyimpan versi teks yang disetujui tanpa menimpa OCR mentah.
5. Memasukkan sanad node satu per satu hanya setelah urutannya tervalidasi.

## Kesesuaian edisi cetak

Metadata halaman judul/copyright yang terlihat dicatat di `metadata/books.json`. Data tersebut belum membuktikan secara independen bahwa semua halaman PDF identik dengan eksemplar cetak tertentu. ISNAD harus menyebut statusnya `edition_metadata_observed` atau `needs edition verification` sampai dilakukan pemeriksaan kolasi dengan eksemplar cetak.

## Kebijakan lisensi dan akses

PDF ini diunggah oleh pemilik percakapan sebagai bahan kerja. Sebelum ISNAD menayangkan teks penuh, mengizinkan download, atau mendistribusikan hasil OCR kepada publik, pastikan hak penggunaan, hak edisi/tahqiq, dan ketentuan penerbit. Simpan file sumber secara private dan terapkan kebijakan akses yang sesuai.
