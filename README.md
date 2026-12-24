# ISNAD — Platform Riset Hadis & Workspace Korpus

**Telusuri Riwayat. Pahami Keilmuan.** — *Trace the Narration. Understand the Tradition.*

ISNAD adalah prototipe aplikasi riset hadis berbasis web yang memisahkan secara tegas antara **data sumber asli yang terverifikasi (`verified`)**, **kandidat hasil OCR mentah (`unverified`)**, **catatan peneliti**, dan **simulasi fitur**. Sistem ini dapat dijalankan:
- **Secara lokal (Mode Full):** memakai `run.py serve` + database **SQLite** (`data/output/isnad_local.db`) tanpa perlu `pip install`.
- **Secara publik / statis (Mode Vercel / GitHub Pages / Netlify Drop):** memakai folder `public/` dengan *fallback* otomatis ke `localStorage` browser agar tombol Daftar, Masuk, Paket, Kredit, Bookmark, dan Catatan Workspace tetap berfungsi.

---

## 1. Struktur Folder

```text
Isnad/
├── README.md                          # Panduan lengkap sistem & langkah deploy
├── vercel.json                        # Konfigurasi deploy statis ke Vercel (outputDirectory: public)
├── run.py                             # CLI runner & backend API lokal (Python 3.9+ stdlib + SQLite)
├── Makefile                           # Shortcut perintah (make status, test, build-public, serve)
├── .gitignore                         # Melindungi secrets/, .env, data/private/, data/output/, archive/
├── .env.example                       # Template environment variable
├── app/                               # Source code antarmuka web (HTML/CSS/JS, mobile-friendly, dark mode)
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── public/                            # Bundle statis siap deploy ke Vercel / GitHub Pages / Netlify
│   ├── index.html
│   ├── styles.css
│   ├── app.js
│   └── data/web_data.json
├── docs/
│   ├── Panduan Tugas Proyek Aplikasi Hadis — Mata Kuliah Hadis dan Teknologi(1).docx
│   ├── RANCANGAN-APLIKASI.md          # Kerangka rancangan aplikasi sesuai panduan mata kuliah
│   └── schema_unified_postgresql.sql  # Skema PostgreSQL terpadu (schema isnad_pdf + isnad_shamela)
├── ingestion/
│   ├── pdf_ocr/                       # Pipeline OCR PDF scan (eks ISNAD_Hadith_PDF_Ingestion)
│   └── shamela/                       # Mapping & importer Maktabah Shamela (eks isnad_shamela_mapping_package)
├── data/
│   ├── output/                        # web_data.json, shamela_demo/, dan isnad_local.db (lokal)
│   └── private/source_corpus/         # Tempat menyimpan PDF sumber asli (diabaikan Git)
├── secrets/
│   └── ISNAD_PRO_api_key.txt          # File kredensial privat (izin 600, diabaikan Git)
└── archive/
    └── zips/                          # Arsip 3 file ZIP asli
```

---

## 2. Langkah Menjalankan di Komputer Lokal

Prasyarat: **Python 3.9+** (tidak memerlukan `pip install` untuk runner & web app).

```bash
# Langkah 1: Cek struktur folder, tools lokal, dan file sumber
python3 run.py status

# Langkah 2: Jalankan seluruh pemeriksaan, import demo Shamela, build data web,
#            build bundle public/ (Vercel), dan inisialisasi database SQLite
python3 run.py test

# Langkah 3: Jalankan server web + API lokal
python3 run.py serve
```

Buka browser di **`http://127.0.0.1:8080`**.

> Jika ingin menggunakan port lain: `python3 run.py serve --port 3000`.
> Shortcut `Makefile` yang setara: `make status`, `make test`, `make build-public`, `make serve`.

---

## 3. Alur Fitur Sistem (End-to-End)

| Fitur / Halaman | Cara Pakai | Penyimpanan Lokal | Penyimpanan Vercel (Statis) |
|---|---|---|---|
| **Beranda / Fitur** | Hero, 2 koleksi inti (`صحيح البخاري` & `سنن ابن ماجه`), ilustrasi struktur sanad, grid fitur 3×2, toggle **dark mode** | Statis | Statis |
| **Cara Kerja** | Alur riset 5 langkah (`01`–`05`) | Statis | Statis |
| **Daftar / Buat Akun** | Klik **Mulai Gratis** → isi nama, email, sandi (min. 8 karakter). Dapat 5 kredit awal paket *Free* | SQLite (`PBKDF2-HMAC-SHA256` + salt) | `localStorage` (hash SHA-256) |
| **Masuk / Keluar** | Klik **Masuk** / **Keluar** (sesi tersimpan via cookie `HttpOnly` di lokal) | SQLite `sessions` | `localStorage` |
| **Harga & Paket** | Klik **Pilih paket** (`Free`, `Weekly`, `Monthly`, `Annual`). Aktif secara simulasi tanpa pembayaran | SQLite `users` & `credit_logs` | `localStorage` |
| **Korpus & Pencarian** | Cari berdasarkan nama kitab, teks Arab, locator, atau SHA-256; filter sumber (`pdf_ocr_sample` / `shamela_v4_sample`) | `web_data.json` | `public/data/web_data.json` |
| **Detail & Bookmark** | Lihat teks Arab RTL, status `UNVERIFIED OCR`, peringatan `الجزء الأول`, SHA-256, JSON asli, dan **Simpan Bookmark** | SQLite `bookmarks` | `localStorage` |
| **Research Workspace** | Buat/Edit/Hapus catatan riset, tautkan sitasi dari Detail, **Uji -1 kredit** (idempoten), **Ekspor `.md`**, **Cetak / PDF** | SQLite `notes` & `credit_logs` | `localStorage` |
| **Tentang** | Penjelasan misi, prinsip integritas ilmiah, cakupan koleksi, dan hak cipta | Statis | Statis |

> **Catatan Auth Eksternal:** Tombol **Lanjutkan dengan Google** dan **Lupa kata sandi?** menampilkan pemberitahuan jujur karena mode lokal/statis belum terhubung ke Google OAuth Client ID/Secret maupun server email SMTP.

---

## 4. Langkah Push ke GitHub & Deploy ke Vercel

### A. Pastikan bundle `public/` terbaru
Setiap kali mengubah file di `app/` atau data, jalankan:
```bash
python3 run.py build-public
```

### B. Push ke GitHub
File sensitif (`secrets/`, `.env`, `data/private/`, `data/output/`, `archive/`) otomatis diabaikan oleh `.gitignore`.

```bash
git init
git add .
git commit -m "ISNAD web app siap deploy Vercel"
git branch -M main
git remote add origin https://github.com/<USERNAME>/<NAMA_REPO>.git
git push -u origin main
```

### C. Deploy ke Vercel
1. Masuk ke [vercel.com](https://vercel.com) → **Add New Project**.
2. Impor repositori GitHub yang baru di-push.
3. Konfigurasi otomatis terbaca dari `vercel.json` (`outputDirectory: public`, tanpa *build step* rumit).
4. Klik **Deploy** → bagikan URL publik (`https://...vercel.app`).

*(Alternatif lain: folder `public/` juga bisa langsung diseret ke **Netlify Drop** atau di-hosting di **GitHub Pages**.)*

---

## 5. Langkah Pipeline Data Lanjutan (Opsional)

### A. Impor Data Maktabah Shamela (`ingestion/shamela/`)
- Format Shamela v4 extracted JSON/JSONL atau legacy JSON (cukup Python stdlib):
  ```bash
  python3 run.py shamela-import /path/ke/folder_v4 --output ./data/output/shamela_export
  ```
- Format legacy `.bok` (memerlukan `mdbtools`):
  ```bash
  brew install mdbtools
  python3 run.py shamela-import "/path/ke/kitab.bok" --adapter bok --output ./data/output/bok_export
  ```

### B. OCR PDF Scan Penuh (`ingestion/pdf_ocr/`)
1. Simpan file sumber asli secara privat di `data/private/source_corpus/`:
   - `Shahih Bbukhari.pdf` (1.753 halaman fisik)
   - `Sunan Ibn Majjah.pdf` (1.568 halaman fisik — label judul: `الجزء الأول` / Part 1)
2. Pasang Tesseract bahasa Arab dan dependensi Python (atau gunakan `ingestion/pdf_ocr/Dockerfile`):
   ```bash
   brew install tesseract tesseract-lang
   python3 -m pip install -r ingestion/pdf_ocr/requirements.txt
   ```
3. Jalankan OCR bertahap (mendukung `--resume`):
   ```bash
   python3 run.py ocr \
     --pdf "./data/private/source_corpus/Shahih Bbukhari.pdf" \
     --book-id sahih_al_bukhari \
     --output "./data/output/sahih_al_bukhari_pages.jsonl" \
     --start-page 1 --end-page 10 --language ara --psm 4 --resume
   ```
4. Validasi hasil JSONL:
   ```bash
   python3 ingestion/pdf_ocr/tools/validate_jsonl.py ./data/output/sahih_al_bukhari_pages.jsonl
   ```

### C. Memuat Skema PostgreSQL Terpadu
Untuk menghindari benturan nama tabel antara kedua paket sumber (`source_pages`, `hadith_records`, `narrators`, `import_jobs`), gunakan `docs/schema_unified_postgresql.sql` yang memisahkan keduanya ke schema `isnad_pdf` dan `isnad_shamela`:
```bash
psql "$DATABASE_URL" -f docs/schema_unified_postgresql.sql
```

---

## 6. Referensi Endpoint API Lokal (`run.py serve`)

| Method | Endpoint | Fungsi |
|---|---|---|
| `GET` | `/api/health` | Cek apakah backend SQLite lokal aktif |
| `GET` | `/api/plans` | Daftar paket & biaya kredit per tindakan |
| `POST` | `/api/auth/register` | Registrasi user baru (validasi & salted hash) |
| `POST` | `/api/auth/login` | Login & set cookie sesi `HttpOnly` |
| `POST` | `/api/auth/logout` | Hapus sesi aktif |
| `GET` | `/api/auth/me` | Profil user, paket aktif, dan sisa kredit |
| `POST` | `/api/auth/forgot` | Informasi reset sandi mode lokal |
| `GET` | `/api/auth/google` | Status integrasi Google OAuth (`501` di mode lokal) |
| `POST` | `/api/billing/select-plan` | Aktivasi simulasi paket lokal |
| `GET` / `POST` | `/api/bookmarks`, `/api/bookmarks/toggle` | Ambil & toggle bookmark korpus |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/notes`, `/api/notes/:id` | CRUD catatan di Research Workspace |
| `POST` / `GET` | `/api/credits/consume`, `/api/credits/logs` | Potong kredit idempoten & riwayat kredit |

---

## 7. Keamanan & Integritas Ilmiah

- **Jangan pernah commit/upload** `secrets/ISNAD_PRO_api_key.txt`, `.env`, `data/private/`, atau `data/output/isnad_local.db`.
- **Teks OCR bukan teks kanonis:** seluruh sampel OCR saat ini berstatus `unverified` (Bukhari hlm. 22: *confidence* `41.12`; Ibn Majah hlm. 4: *confidence* `48.33`).
- **Sunan Ibn Majah:** wajib ditandai sebagai `الجزء الأول` (Part/Volume One), bukan kitab lengkap.
- **Bukan sumber hadis AI:** jangan menambahkan teks hadis, nomor, atau status sahih/dha'if tanpa verifikasi ke sumber primer (kitab induk / Maktabah Syamilah).

---

## 8. Daftar Tugas & Luaran Mata Kuliah

Mengacu pada `docs/Panduan Tugas Proyek Aplikasi Hadis — Mata Kuliah Hadis dan Teknologi(1).docx` (Dosen Pengampu: **M. Alvin Nur Choironi, M.A**):

- **Tenggat pengumpulan:** **23 Desember 2026** (kelas A & B) dan **24 Desember 2026** (kelas C) pukul **23.59 WIB**.
- **Folder pengumpulan (Google Drive):** `HDT_[Kelas]_Kelompok[nomor]_[NamaPrototipe]` dengan akses lihat untuk dosen, berisi:
  - `01_Prototipe/` — berkas aplikasi web/HTML, tautan publik (GitHub Pages / Vercel / Netlify Drop), dan salinan ZIP kode sumber.
  - `02_Video/` — video demo **2–3 menit** (unggah ke YouTube mode *unlisted*, cantumkan tautan di slide penutup).
  - `03_Slide/` — **10 slide** presentasi konsep aplikasi (nama & deskripsi, masalah, segmen pengguna, fitur utama, konsep ilmu hadis, sumber data & aturan konten, gaya tampilan, rencana pengembangan, tim, penutup).
  - `04_file md/` — dokumen final `docs/RANCANGAN-APLIKASI.md`.
  - `05_Bukti_Kerja/` — dokumentasi rapat mingguan, notulen, tangkapan layar proses kerja (Papan Kerja, percakapan AI, pencarian Maktabah Syamilah), dan bukti uji coba pengguna. Beri nama `[tanggal]_[kegiatan]`.

### Checklist Tugas Tim & Perorangan
- [ ] **Verifikasi hadis:** minimal **5 hadis terverifikasi per anggota** (kelompok 6 orang = min. 30 hadis) lengkap dengan kitab, nomor, status, penilai, catatan takhrij, dan kolom *Diverifikasi oleh* (nama & NIM) di Tabel Kerja Hadis.
- [ ] **Cek ulang data GitHub:** 19 sampel dari `fawazahmed0/hadith-api` saat ini masih berstatus `needs_shamela_verification` — wajib dicocokkan ke Maktabah Syamilah sebelum diklaim terverifikasi.
- [ ] **Finalisasi `RANCANGAN-APLIKASI.md`:** lengkapi seluruh bagian bertanda `[PERLU DIPUTUSKAN]`.
- [ ] **Uji coba pengguna:** minimal **10 pengguna** dan simpan dokumentasinya di `05_Bukti_Kerja/`.
- [ ] **Logbook & transparansi AI:** setiap anggota mencatat alat AI yang dipakai, tugasnya, dan prompt utamanya (jangan masukkan NIM/nomor HP/alamat ke prompt AI).
- [ ] **Aktifkan tautan publik:** pastikan tautan Vercel / GitHub Pages bisa dibuka siapa saja tanpa login.

### Ringkasan Bobot Penilaian
| Aspek | Bobot |
|---|---|
| Fungsi prototipe | 40% |
| Ketepatan konten hadis | 15% |
| Penerapan konsep ilmu hadis | 15% |
| Relevansi & uji pengguna (min. 10) | 15% |
| Slide konsep & video demo | 15% |
| Tugas peran perorangan | 10% |

---

© 2026 Muhammad Naufal Whisnu & PT. Partha Digital Solutions. All rights reserved. Hak cipta berlaku untuk perangkat lunak dan desain ISNAD, bukan untuk teks hadis klasik.
