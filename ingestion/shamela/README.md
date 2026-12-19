# ISNAD — Shamela Universal Mapping & Import Kit

Paket ini menyiapkan **mapping dan jalur impor** untuk membawa data Maktabah Shamela yang diperoleh secara sah ke skema ISNAD. Paket ini bukan salinan atau distribusi seluruh perpustakaan Shamela.

## Apa yang didukung

1. **Shamela v4 extracted per-book JSON/JSONL**: `book_metadata.json`, `pages.jsonl`, `toc.jsonl`, dan `manifest.json`. Importer juga bisa memindai folder full-library yang berisi banyak direktori buku.
2. **Legacy book JSON**: format hasil ekstraksi dengan `parts[].pages[]` dan `table_of_contents`.
3. **Legacy `.bok`**: file Access/Jet MDB yang namanya berekstensi `.bok`, melalui `mdbtools` (`mdb-tables`, `mdb-export`). Kolom dan tabel dideteksi secara dinamis; tabel tambahan disimpan sebagai auxiliary rows supaya tidak hilang.
4. **Shamela v4 API**: mapping menjelaskan integrasinya, tetapi API key tidak disertakan. Akses langsung memerlukan kredensial resmi yang sah dan konfigurasi server-side.

## Isi paket

- `isnad_shamela_mapping_v1.json` — spesifikasi mapping dan sumber data.
- `schema_postgresql.sql` — skema PostgreSQL kanonik ISNAD.
- `import_shamela.py` — importer Python untuk format JSON/JSONL dan `.bok`.
- `requirements.txt` — dependensi Python (importer inti menggunakan standard library; `.bok` memerlukan `mdbtools` sistem).
- `sample_v4/` — contoh kecil struktur input dan output yang aman untuk uji coba.

## Penting: jangan menyamakan import dengan verifikasi hadis

Importer mempertahankan teks sumber. Ia **tidak otomatis**:
- memisahkan sanad dan matan dari paragraf halaman;
- memverifikasi kesinambungan sanad;
- mengidentifikasi setiap nama rawi sebagai orang yang sama;
- menentukan status sahih/hasan/daif;
- membuktikan bahwa teks digital cocok dengan edisi cetak tertentu.

Sebuah `hno`/`Hno` hanya menjadi kandidat nomor hadis dari metadata sumber. Isi teks tetap disimpan utuh pada `body_original_ar`; kolom `sanad_original_ar` dan `matan_original_ar` dibiarkan kosong sampai dipisahkan dan ditinjau dengan metode yang dapat dipertanggungjawabkan.

## 1. Persiapan Python

Python 3.10+ direkomendasikan.

```bash
python3 --version
```

Tidak ada package Python wajib untuk mengimpor JSON/JSONL. Untuk membaca `.bok` pada macOS:

```bash
brew install mdbtools
mdb-tables --version
mdb-export --help
```

Pada Linux, pasang paket `mdbtools` dari package manager distro.

## 2. Contoh impor satu buku hasil ekstraksi v4

Folder harus berisi file seperti ini:

```text
bukhari-book/
├── manifest.json
├── book_metadata.json
├── toc.jsonl
└── pages.jsonl
```

Jalankan:

```bash
python3 import_shamela.py ./bukhari-book --output ./isnad_export
```

## 3. Impor full corpus hasil ekstraksi v4

Folder full corpus yang mempunyai banyak folder buku dan masing-masing berisi `book_metadata.json` dapat dipindai rekursif:

```bash
python3 import_shamela.py /path/to/shamela-extracted --output ./isnad_full_export
```

Importer memproses per buku dan menulis JSONL. Ini lebih aman untuk koleksi besar daripada menggabungkan semua halaman ke satu file JSON raksasa.

File global JSONL yang dikenal di `_meta/` akan disalin jika ada, bukan diinterpretasikan tanpa validasi. File Parquet belum dikonversi otomatis oleh skrip ini.

## 4. Impor legacy JSON

```bash
python3 import_shamela.py ./book.json --adapter legacy-json --output ./isnad_export
```

## 5. Impor file `.bok`

```bash
python3 import_shamela.py "./صحيح البخاري.bok" --adapter bok --output ./isnad_bukhari_export
```

Importer memanggil `mdb-tables` untuk mendeteksi tabel, membaca `Main`, tabel konten `b<BkId>`, TOC `t<BkId>`, lalu mempertahankan tabel pendukung (contoh: `Shorts`, `men_u`, `men_b`, `oShr`, `oShrooh`, `abc`, `nBound`, `avPdf`, `sPdf`) sebagai baris auxiliary. Kolom dapat bervariasi menurut buku dan edisi; skrip hanya memetakan kolom yang dikenal dan menyimpan seluruh row sumber.

Encoding `.bok` dapat bervariasi. Skrip mencoba UTF-8 lalu fallback Windows Arabic CP1256 jika diperlukan. Tetap periksa sampel hasil Arab sebelum masuk produksi.

## 6. Output JSONL

Folder output akan memuat:

| File | Isi |
|---|---|
| `books.jsonl` | Metadata buku dan identitas sumber |
| `editions.jsonl` | Kartu bibliografi/edisi yang tersedia |
| `authors.jsonl` | Data penulis yang berhasil dipetakan |
| `categories.jsonl` | Kategori sumber |
| `pages.jsonl` | Teks halaman asli, jilid, halaman cetak, footnote, payload sumber |
| `toc_nodes.jsonl` | Struktur daftar isi |
| `source_auxiliary_rows.jsonl` | Tabel pendukung yang belum dinormalisasi |
| `hadith_records_unsegmented.jsonl` | Kandidat hadis dengan nomor eksplisit dari sumber; sanad/matan belum dipisah |
| `import_report.json` | Jumlah data, error, ukuran dan SHA-256 output |

JSONL adalah JSON Lines: satu objek JSON per baris. Cocok untuk streaming/batch import. Untuk mengunggah ke backend ISNAD, buat job backend yang membaca file-file ini secara bertahap dan melakukan upsert berdasarkan source ID yang stabil.

## 7. Memuat skema PostgreSQL

Contoh:

```bash
psql "$DATABASE_URL" -f schema_postgresql.sql
```

Skema ini adalah fondasi kanonik, bukan migrasi yang otomatis cocok dengan database ISNAD yang sudah berjalan. Developer harus membandingkan nama tabel, tipe data, foreign key, dan strategi ID dengan skema produksi yang ada sebelum menerapkannya.

## 8. Jalur Shamela v4 API

Untuk integrasi live:

1. Minta akses dan API key melalui kanal resmi Shamela.
2. Simpan key hanya pada backend melalui secret/environment variable.
3. Ambil master metadata/katalog, lalu simpan versi dan snapshot.
4. Ambil data buku per ID dalam batch.
5. Ubah hasil API ke field canonical pada mapping JSON ini.
6. Catat versi, checksum, waktu impor dan hasil validasi.
7. Hormati rate limit, ketentuan akses, hak cipta, dan batas redistribusi.

Jangan mengarang URL endpoint atau menampilkan status "Connected" sebelum request resmi benar-benar berhasil.

## 9. Catatan hak penggunaan

Sebelum memasukkan seluruh korpus ke ISNAD yang akan dipublikasikan atau dimonetisasi, pastikan izin, ketentuan layanan, dan hak penggunaan/redistribusi setiap data. Fakta bahwa sebuah file dapat diunduh atau dibaca tidak otomatis memberikan hak untuk mengemas ulang atau menjual teksnya.

## 10. Uji cepat

```bash
python3 -m py_compile import_shamela.py
python3 import_shamela.py ./sample_v4 --output ./sample_output
python3 -m json.tool ./sample_output/import_report.json > /dev/null
```

Jika berhasil, file `import_report.json` menampilkan rekap proses. Tetap lakukan spot-check teks Arab dan metadata sebelum menandai data sebagai `text_checked`, `edition_compared`, atau `expert_verified`.
