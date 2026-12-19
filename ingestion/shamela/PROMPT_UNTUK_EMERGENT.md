# Prompt implementasi konektor Maktabah Shamela ke ISNAD

Lampirkan file berikut pada project ISNAD:
- `isnad_shamela_mapping_v1.json`
- `schema_postgresql.sql`
- `import_shamela.py`
- `README.md`

Lalu jalankan instruksi berikut:

---

Implementasikan integrasi impor Maktabah Shamela ke aplikasi ISNAD yang sudah ada dengan menjadikan `isnad_shamela_mapping_v1.json` sebagai kontrak mapping utama. Baca README dan kode importer terlebih dahulu. Jangan membangun ulang aplikasi dan jangan menghapus data atau tabel produksi yang sudah ada.

## Tujuan

Membuat pipeline yang dapat menerima data Shamela yang diperoleh secara sah, memvalidasi formatnya, mempertahankan teks dan metadata sumber, lalu mengimpor data ke database ISNAD secara bertahap dan dapat dilanjutkan (resumable).

## Sumber yang harus didukung

1. Shamela v4 extracted per-book JSON/JSONL: `book_metadata.json`, `pages.jsonl`, `toc.jsonl`, `manifest.json`.
2. Shamela v4 authorized API export: hanya setelah API key resmi tersedia. Simpan credential di backend secret/environment variable. Jangan menebak endpoint, jangan tampilkan status connected sebelum tes berhasil.
3. Legacy Shamela `.bok`: dukung melalui proses konversi server-side/worker yang terisolasi atau konversi awal ke SQLite/JSON menggunakan mdbtools. Deteksi tabel dan kolom secara dinamis, karena kolom tambahan dan tabel opsional berbeda antar kitab/edisi.
4. Legacy book JSON: dukung struktur `parts[].pages[]` dan `table_of_contents`.

## Fitur admin import

Buat menu admin “Shamela Data Import” dengan fungsi:
- Upload file atau arsip yang diizinkan.
- Pilih/auto-detect jenis format.
- Preview identitas kitab, pengarang, edisi, jumlah halaman, dan daftar isi.
- Tampilkan checksum SHA-256 dan ukuran file.
- Jalankan validasi sebelum impor.
- Tampilkan jumlah baris akan diimpor, duplikat, dan data yang ditolak.
- Jalankan impor per-batch/per-kitab, bukan memuat seluruh korpus ke RAM.
- Simpan progress, log, error, dan status job.
- Bisa melanjutkan job yang terputus tanpa membuat duplikat.
- Dukung dry-run/preview sebelum commit.
- Sediakan laporan impor yang dapat diunduh.

## Aturan integritas ilmiah wajib

- Simpan teks asli Arab tanpa normalisasi/perubahan di kolom sumber.
- Simpan teks normalized untuk pencarian pada field/index terpisah.
- Simpan body halaman utuh terlebih dahulu.
- Jangan memecah sanad dan matan secara otomatis hanya berdasarkan tebakan AI atau regex. Jika sumber tidak menyediakan field sanad/matan tersendiri, tandai `not_segmented` sampai ada proses segmentasi dan review.
- `hno`/`Hno` hanya merupakan nomor sumber jika kolom itu memang ada; jangan infer nomor hadis dari nomor halaman atau urutan hasil pencarian.
- Mention/index perawi bukan bukti identitas perawi. Jangan otomatis menggabungkan dua nama serupa sebagai orang yang sama tanpa dasar.
- Jangan menentukan status hadis dari keanggotaan kitab atau keluaran LLM.
- Setiap grading ulama harus menyimpan nama ulama, teks penilaian, kitab sumber, jilid/halaman atau lokasi, dan status verifikasi.
- Jangan mengklaim `muwafiq lil-matbu'` kecuali edisi cetak yang jelas sudah dibandingkan.
- Pertahankan beberapa edisi sebagai record terpisah. Jangan gabungkan halaman edisi yang berbeda.
- Data asli, hasil normalisasi pencarian, terjemahan, catatan user, dan keluaran AI harus disimpan terpisah.

## Pemetaan ke database ISNAD

Gunakan mapping JSON sebagai sumber kontrak. Sebelum menjalankan SQL, periksa skema database ISNAD yang sekarang. Buat migration non-destruktif; jangan menimpa tabel yang telah dipakai. Gunakan source IDs dan deterministic upsert keys untuk mencegah impor ganda. Pertahankan `source_payload` atau kolom JSONB setara agar field Shamela yang belum dipetakan tidak hilang.

## Skala dan performa

- Gunakan streaming JSONL reader.
- Batch insert dan pagination.
- Gunakan job queue/worker untuk impor besar.
- Simpan file mentah di object storage/private storage dengan kontrol akses.
- Simpan checksum dan import snapshot/version.
- Jangan menganggap seluruh korpus dapat dimasukkan ke satu JSON document.
- Untuk full-library import, estimasi storage, database, backup, bandwidth, dan biaya terlebih dahulu. Tampilkan hasil estimasi kepada admin.

## Keluaran yang harus dibuat

1. Source connector/adapters.
2. Admin upload/import interface.
3. Backend import job and validation service.
4. Database migrations non-destruktif.
5. Import logs and reject reports.
6. Search indexing pipeline yang terpisah dari teks sumber.
7. Test fixtures kecil berdasarkan struktur file contoh, bukan isi kitab palsu.
8. Dokumentasi konfigurasi dan cara menjalankan impor.

## Kriteria selesai

- Uji satu buku kecil terlebih dahulu.
- Verifikasi hitungan metadata, halaman, TOC, dan checksum.
- Spot-check teks Arab dengan sumber.
- Uji impor ulang untuk memastikan tidak membuat duplikat.
- Uji resume setelah job dihentikan.
- Uji file rusak/field hilang dan pastikan masuk reject log.
- Pastikan user biasa tidak dapat mengakses endpoint impor.
- Jangan tampilkan korpus sebagai terverifikasi sebelum proses review selesai.

Jangan membuat data kitab atau API response palsu. Jika credential atau file sumber belum tersedia, selesaikan kerangka konektor dan tampilkan status `credentials_required` atau `source_file_required` secara jujur.

---
