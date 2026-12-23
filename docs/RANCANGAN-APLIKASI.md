# RANCANGAN APLIKASI — ISNAD

> Versi Final (Prototipe Web) — disusun mengikuti kerangka Tahap 1 *Panduan Tugas Proyek Aplikasi Hadis (Mata Kuliah Hadis dan Teknologi)*.

## Nama prototipe
**ISNAD** — *Telusuri Riwayat. Pahami Keilmuan.* (*Trace the Narration. Understand the Tradition.*)

## Deskripsi singkat
ISNAD adalah platform riset hadis berbasis web yang mempermudah penelusuran teks hadis dengan tetap menjaga keterlacakan (*provenance*), integritas teks asli, atribusi bibliografi, dan batas tegas antara materi sumber primer dan penjelasan AI. Setiap rekaman data selalu disertai identitas kitab, lokasi sumber/nomor, checksum SHA-256, dan status verifikasinya.

## Masalah yang dijawab
- Banyaknya potongan kutipan "hadis" yang beredar di media sosial (TikTok, Instagram, WhatsApp) tanpa sumber kitab, nomor hadis, dan status penilaian ulama yang jelas.
- Sulitnya mahasiswa dan peneliti muda membedakan antara **teks sumber asli**, **hasil OCR mentah yang belum terverifikasi**, dan **penjelasan hasil AI**.
- Kebutuhan akan satu ruang kerja (*workspace*) sederhana untuk mencari hadis, menyimpan bookmark, dan menulis catatan verifikasi/sitasi secara rapi.

## Segmen pengguna
- **Target utama:** mahasiswa Ilmu Hadis, mahasiswa studi Islam, peneliti pemula, dosen, dan santri tingkat lanjut (usia 17–25+ tahun).
- **Kebiasaan & perangkat:** mencari referensi hadis untuk tugas kuliah/makalah atau mengecek kutipan daring melalui peramban ponsel maupun laptop.

## Fitur utama
- **Beranda / Landing Page:** ringkasan misi ISNAD, kartu dua koleksi inti (*Sahih al-Bukhari* & *Sunan Ibn Majah*) dengan hitungan data aktual, serta ilustrasi struktur sanad (berlabel jelas sebagai ilustrasi antarmuka).
- **Cara Kerja (Alur 01–05):** panduan alur riset dari *Cari*, *Baca dan periksa*, *Telusuri*, *Jelaskan*, hingga *Tulis dan ekspor*.
- **Daftar & Pencarian Korpus:** pencarian lintas nama kitab, teks Arab, terjemahan Indonesia, locator, dan SHA-256, dilengkapi filter sumber (`github_hadith_api`, `pdf_ocr_sample`, `shamela_v4_sample`).
- **Detail Hadis / Sumber:** tampilan teks Arab RTL yang jelas, terjemahan Indonesia (bila tersedia di dataset), badge penilaian ulama (dari sumber dataset), status verifikasi & segmentasi, SHA-256, serta inspeksi payload JSON asli.
- **Autentikasi & Research Workspace:** Daftar, Masuk, Keluar, Bookmark korpus, CRUD catatan/draf riset dengan sitasi otomatis dari halaman Detail, ekspor catatan ke `.md`, dan Cetak/PDF.
  - *Mode lokal (`run.py serve`):* database SQLite (`data/output/isnad_local.db`) dengan hashing sandi `PBKDF2-HMAC-SHA256` + *salt* dan cookie sesi `HttpOnly`.
  - *Mode statis (GitHub Pages / Vercel):* *fallback* otomatis ke `localStorage` browser agar fitur tetap dapat diuji publik tanpa login server.
- **Paket & Harga (Simulasi Lokal):** tampilan 4 paket dalam Rupiah (*Free*, *Weekly*, *Monthly*, *Annual*) dan tabel biaya kredit per tindakan dengan mekanisme *idempotency key* untuk fitur AI.
- **Mode Terang & Gelap (*Dark Mode*):** tombol toggle tema di navbar yang tersimpan di preferensi browser.

## Konsep ilmu hadis yang diterapkan
- **Keterlacakan Sumber & Takhrij Dasar:** setiap rekaman diikat ke nama kitab, bab/section, nomor hadis, URL sumber/file fisik, dan hash SHA-256.
- **Integritas Teks Asli (*Raw Text Preservation*):** teks Arab asli disimpan utuh tanpa diubah; teks hasil OCR mentah selalu diberi label **`UNVERIFIED OCR`** dan tidak dicampur dengan teks terverifikasi.
- **Disiplin Segmentasi Sanad & Matan:** sistem tidak memisahkan sanad dan matan secara otomatis hanya dari OCR/AI (`not_segmented` sampai ditinjau manusia).
- **Atribusi Penilaian Ulama:** status kualitas hadis (*sahih/hasan/dha'if*) tidak ditentukan sendiri oleh AI atau keanggotaan kitab, melainkan ditampilkan sesuai penilaian ulama yang tercatat di sumber (contoh: Al-Albani, Muhammad Fuad Abd al-Baqi, Shuaib Al Arnaut, Zubair Ali Zai pada data *Sunan Ibn Majah*).

## Sumber data
- **Dataset GitHub (bahan mentah terbuka):**
  - [fawazahmed0/hadith-api](https://github.com/fawazahmed0/hadith-api) (lisensi *Unlicense*, diakses via jsDelivr CDN) — 19 sampel awal telah diimpor ke `ingestion/github_samples/hadith_samples.jsonl` (`Sahih al-Bukhari` #1–#10 & `Sunan Ibn Majah` #1–#6, #8–#10) dan berstatus `needs_shamela_verification`.
  - [gadingnst/hadith-api](https://github.com/gadingnst/hadith-api) (lisensi MIT) — teruji aktif (`HTTP 200`) sebagai sumber alternatif Arab + Indonesia.
- **Verifikasi sumber primer:** Maktabah Syamilah (`shamela.ws` / MCP `https://mcp.shamela.ws`).
- **Pipeline ingestion internal (siap dikembangkan ke skala penuh):**
  - `ingestion/pdf_ocr/` — pipeline OCR PDF scan Bahasa Arab (`Tesseract ara`) beserta 2 sampel `unverified` (Bukhari hlm. fisik 22 & Ibn Majah hlm. fisik 4 berlabel `الجزء الأول`).
  - `ingestion/shamela/` — spesifikasi mapping universal & importer Maktabah Shamela (`sample_v4` untuk uji struktur).
- **Tabel Kerja Hadis (Google Sheets kelompok):** *(tempel tautan Google Sheets tim di sini sebelum pengumpulan akhir)*
- **Kolom Tabel Kerja Hadis:** `No`, `Teks Arab`, `Terjemah`, `Kitab`, `Nomor`, `Status`, `Penilai`, `Catatan Takhrij`, `Diverifikasi oleh (Nama & NIM)`.

## Aturan konten
- **AI bukan sumber hadis:** tidak boleh menambah, mengubah, atau mengarang teks Arab, nomor hadis, nama perawi, maupun status sahih/dha'if.
- **Status jujur:** rekaman GitHub yang belum dicocokkan huruf demi huruf ke Maktabah Syamilah wajib berlabel `Perlu Cek Syamilah` (`needs_shamela_verification`).
- **Label OCR & Edisi:** sampel OCR wajib berlabel `UNVERIFIED OCR`, dan PDF *Sunan Ibn Majah* wajib ditandai **`الجزء الأول`** (*Part/Volume One*).
- **Kontrol teks:** `sample_v4` dari Shamela hanya digunakan sebagai fixture uji struktur, bukan sebagai dalil.

## Alur pengguna & daftar halaman
```text
Beranda (Hero & 2 Koleksi Inti)
  ├── Cara Kerja (Alur 01–05)
  ├── Harga (Paket & Biaya Kredit)
  ├── Tentang (Prinsip & Cakupan Koleksi)
  ├── Masuk / Buat Akun ──► Research Workspace (Catatan, Bookmark, Riwayat Kredit, Ekspor .md / PDF)
  └── Korpus (Daftar & Pencarian + Filter Sumber)
        └── Detail Hadis / Sumber (Teks Arab RTL, Terjemah, Grade Ulama, SHA-256, JSON Asli)
              ├── Simpan Bookmark
              └── Catat di Workspace (sitasi otomatis)
```

## Gaya tampilan
- **Suasana:** akademik, tenang, bersih, ramah baca untuk teks Arab panjang di ponsel maupun laptop.
- **Palet warna aktual (`app/styles.css`):**
  - Latar utama (terang): `#faf7f2` (krem hangat) | Permukaan kartu: `#ffffff` | Permukaan lembut: `#f5f1ea`
  - Teks utama / tombol primer: `#111827` (navy gelap) | Teks sekunder: `#4b5563` | Muted: `#6b7280`
  - Aksen perunggu/emas: `#9f8155` (terang) / `#c7a675` (gelap)
  - Peringatan verifikasi / OCR: latar `#fff7ed`, border `#fdba74`, teks `#9a3412`
  - Mode gelap: latar `#0f141b`, permukaan `#161d26`, teks `#f3f0ea`
- **Tipografi:** font sistem sans-serif (`Inter`, `Segoe UI`, `Roboto`) untuk Latin; font Arab RTL (`Traditional Arabic`, `Geeza Pro`, `Amiri`, `Scheherazade New`) dengan tinggi baris lega (`line-height: 2`).
- **Referensi Pinterest kelompok:** *(tempel tautan papan Pinterest tim jika diminta saat presentasi)*.

## Platform dan batasan teknis
- **Frontend:** HTML, CSS, dan JavaScript murni (`app/`), di-build ke `public/` tanpa bundler rumit.
- **Backend lokal opsional:** `run.py` (Python 3.9+ standard library + SQLite).
- **Database produksi (tahap lanjutan):** skema PostgreSQL terpadu di `docs/schema_unified_postgresql.sql` (`isnad_pdf` + `isnad_shamela`).
- **Hosting & repositori gratis:** GitHub (`https://github.com/nauflwhisnu-project/isnad-projek`), GitHub Pages (`.github/workflows/pages.yml`), dan Vercel (`vercel.json`).
- **Keamanan:** kredensial privat (`secrets/`, `.env`) dan PDF sumber (`data/private/`) diblokir oleh `.gitignore`.

## Rencana pengembangan
- Menyelesaikan verifikasi manual 30+ hadis (min. 5/anggota) ke Maktabah Syamilah dan mengimpor hasil Tabel Kerja Hadis final ke aplikasi.
- Menjalankan OCR penuh terhadap PDF *Sahih al-Bukhari* (1.753 hlm.) dan *Sunan Ibn Majah* (1.568 hlm.) di worker server dengan tampilan review berdampingan terhadap gambar scan.
- Mengaktifkan backend produksi berbasis PostgreSQL (`docs/schema_unified_postgresql.sql`), Google OAuth, dan integrasi AI berbasis sumber terverifikasi (RAG) dengan pemisahan tegas antara kutipan dan penjelasan AI.
- Menambahkan modul visualisasi graf pohon sanad interaktif dan profil rawi (*rijal*) berbasis data tervalidasi.

## Tim
- **Muhammad Naufal Whisnu** — *(lengkapi NIM & peran)*
- **PT. Partha Digital Solutions / Tim Pengembang** — *(tambahkan daftar lengkap Nama, NIM, dan peran seluruh anggota kelompok sebelum pengumpulan akhir)*
