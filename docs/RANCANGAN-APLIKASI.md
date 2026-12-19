# RANCANGAN APLIKASI — ISNAD

> Draf ini mengikuti kerangka Tahap 1 dari `Panduan Tugas Proyek Aplikasi Hadis — Mata Kuliah Hadis dan Teknologi`. Bagian bertanda `[PERLU DIPUTUSKAN]` perlu diisi/disepakati tim.

## Deskripsi singkat
ISNAD adalah prototipe aplikasi hadis dan korpus sumber yang mengutamakan keterlacakan (*provenance*): setiap teks terhubung ke identitas kitab, halaman sumber/checksum, dan status verifikasi.

## Masalah yang dijawab
[PERLU DIPUTUSKAN — contoh: banyaknya kutipan hadis tanpa sumber jelas di media sosial, atau sulitnya membedakan teks OCR mentah dengan teks terverifikasi.]

## Segmen pengguna
[PERLU DIPUTUSKAN — mahasiswa, peneliti muda, pengguna usia 17–25 tahun yang mengakses dari ponsel/laptop.]

## Fitur utama
- **Beranda:** ringkasan status korpus, daftar kitab terindeks, dan peringatan integritas ilmiah.
- **Daftar & Pencarian:** pencarian lintas judul kitab, teks Arab, locator, dan SHA-256 dengan filter sumber.
- **Detail:** tampilan teks Arab RTL, metadata sumber, status verifikasi, status segmentasi, dan payload asli.
- `[PERLU DIPUTUSKAN — fitur tambahan sesuai topik kelompok dari panduan]`

## Konsep ilmu hadis yang diterapkan
- Pemisahan tegas antara **teks sumber asli** dan **hasil olahan/OCR**.
- Tidak memisahkan **sanad** dan **matan** secara otomatis tanpa review manusia.
- Tidak menentukan status **sahih/hasan/dha'if** tanpa rujukan ulama & kitab yang tercatat.

## Sumber data
- **Dataset GitHub:** `[PERLU DIPUTUSKAN — mis. https://github.com/gadingnst/hadith-api atau lainnya]`
- **Verifikasi:** Maktabah Syamilah (`shamela.ws` / MCP `https://mcp.shamela.ws`)
- **Pipeline internal:**
  - `ingestion/pdf_ocr/` — OCR PDF scan (belum penuh; 2 sampel `unverified`).
  - `ingestion/shamela/` — mapping & importer Maktabah Shamela (`sample_v4` tersedia untuk uji).
- **Tabel Kerja Hadis (data terverifikasi):** `[PERLU DIPUTUSKAN — tautan Google Sheets]`

## Aturan konten
- Hanya menampilkan hadis terverifikasi sebagai teks kanonis.
- Setiap rekaman OCR wajib menampilkan label `unverified`.
- `Sunan Ibn Majah` PDF saat ini wajib diberi keterangan `الجزء الأول` (Part/Volume One).
- AI tidak boleh mengarang atau mengubah teks hadis.

## Gaya tampilan
- Bersih, kontras jelas, nyaman di ponsel, teks Arab RTL menggunakan font Arabic yang mudah dibaca.
- Palet saat ini di `app/styles.css`: hijau tua (`#14532d`), krem terang (`#f6f4ef`), aksen peringatan oranye (`#9a3412` / `#fff7ed`).
- `[PERLU DIPUTUSKAN — referensi Pinterest final tim]`

## Platform dan batasan teknis
- Prototipe lokal `app/` berjalan murni dengan HTML/CSS/JS tanpa instalasi tambahan.
- Runner `run.py` berjalan dengan Python 3.9+ standard library.
- Dapat di-deploy sebagai situs statis di Netlify Drop atau GitHub Pages.

## Rencana pengembangan
- Menjalankan OCR penuh di server/worker dengan Tesseract Arabic + antarmuka review berdampingan dengan scan.
- Menghubungkan database PostgreSQL memakai `docs/schema_unified_postgresql.sql`.
- Menambahkan modul Tabel Kerja Hadis terverifikasi & visualisasi sanad.

## Tim
- `[PERLU DIPUTUSKAN — Nama, NIM, dan peran masing-masing anggota]`
