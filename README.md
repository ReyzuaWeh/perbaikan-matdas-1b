# Pendataan Ujian Perbaikan Nilai & Remedial

Website pendataan peserta ujian perbaikan nilai dan remedial mahasiswa menggunakan **Astro + React + Tailwind CSS + Turso DB (libSQL)** dengan desain minimalis **Clean Swiss**.

## Fitur Utama

- **Validasi NIM Otomatis**: Memvalidasi NIM terhadap 33 data mahasiswa dari spreadsheet penilaian, dengan keterangan jelas bahwa huruf mutu dan nilai akhir yang ditampilkan adalah **nilai awal**.
- **Penentuan Kategori Otomatis**:
  - `A` / `A-`: Ditolak otomatis disertai penjelasan bahwa nilai sudah optimal.
  - `C`, `C+`, `B-`, `B`, `B+`: Masuk kategori **Ujian Perbaikan Nilai** (naik maks. 1 tingkat, mis. `B+` ke `A-` dengan syarat nilai ujian min. 86).
  - `D`, `E`: Masuk kategori **Ujian Remedial** (huruf mutu maks. `C`, syarat nilai ujian min. 60).
- **Cek Kelengkapan Tugas & Nilai**:
  - Tugas `T1`-`T13` yang bernilai `0` wajib melampirkan berkas **PDF** tugas terkait (disimpan ke Turso DB) beserta field opsional untuk nilai/keterangan yang belum masuk.
  - Komponen ujian yang kosong (`UAS` / `Pra UAS`) menyediakan field khusus untuk mengisi nilai atau memilih **Ujian Susulan**.
- **Panel Admin Penilaian Tugas (`/admin`)**: Dilindungi password (`ADMIN_PASSWORD`), session cookie `HttpOnly` berbasis database, rate limit login, dan validasi origin. Admin dapat melihat unggahan PDF dan menilai tugas `T1`-`T13` mahasiswa tanpa mengubah huruf mutu awal.
- **Kontak WhatsApp Kang Ilyas**: Klik nama **Kang Ilyas** untuk membuka WhatsApp dengan pesan siap kirim, dan otomatis menyertakan perkenalan nama + NIM jika mahasiswa sudah memvalidasi NIM.
- **Pengiriman Email Terjadwal Passwordless (Google OAuth2 / Gmail API)**: Mengirim daftar peserta perbaikan nilai dan remedial langsung lewat Gmail API tanpa password Gmail/App Password. Berjalan otomatis di background dari `.env` (`EMAIL_SEND_TIME="18:00"`) dan tidak ditampilkan di halaman mahasiswa.

## Konfigurasi Lingkungan (`.env`)

Salin `.env.example` menjadi `.env`:

```bash
cp .env.example .env
```

Isi konfigurasi utama:

```env
TURSO_DATABASE_URL="file:./data/pendataan.db"
TURSO_AUTH_TOKEN=""
PUBLIC_KANG_ILYAS_WHATSAPP="6281234567890"
ADMIN_PASSWORD="password-kuat-minimal-8-karakter"

GMAIL_USER="emailanda@gmail.com"
GMAIL_APP_PASSWORD="xxxx xxxx xxxx xxxx"
GMAIL_SENDER_NAME="Pendataan Ujian Semester 1"

# Atau alternatif OAuth2 tanpa App Password:
# GMAIL_CLIENT_ID="xxxx.apps.googleusercontent.com"
# GMAIL_CLIENT_SECRET="GOCSPX-xxxx"

EMAIL_TO="tujuan@example.com"
EMAIL_SEND_TIME="18:00"
EMAIL_SCHEDULE_ENABLED="true"
```

### Cara Aktivasi Gmail Passwordless (Google OAuth2)
1. Buka Google Cloud Console (`https://console.cloud.google.com/`), pilih/buat project, lalu aktifkan **Gmail API** di **APIs & Services > Library**.
2. Atur **OAuth consent screen** (jika status masih *Testing*, tambahkan alamat Gmail pengirim ke **Test users**).
3. Di **APIs & Services > Credentials > Create Credentials > OAuth client ID** (tipe **Web application**), tambahkan Authorized redirect URI:
   `http://localhost:4321/api/admin/gmail/callback`
4. Masukkan **Client ID** (`GMAIL_CLIENT_ID`) dan **Client Secret** (`GMAIL_CLIENT_SECRET`) ke `.env`.
5. Buka `/admin`, login memakai `ADMIN_PASSWORD`, lalu klik **Hubungkan Gmail (OAuth2)** untuk otorisasi akun Google tanpa password.

## Menjalankan Proyek

```bash
npm install
npm run dev
```

Build produksi (Vercel) atau standalone Node:

```bash
npm run build
# atau untuk server Node standalone:
npm run build:node
npm start
```

## Deploy ke Vercel

Proyek ini sudah dikonfigurasi dengan `@astrojs/vercel` dan `vercel.json` (termasuk Cron harian pukul `18:00 WIB` / `11:00 UTC` ke `/api/email/cron`).

1. Import repository ke **Vercel** (Framework Preset: **Astro**, Build Command: `npm run build`).
2. Isi Environment Variables di **Project Settings > Environment Variables**:
   - `TURSO_DATABASE_URL` (`libsql://...`, wajib untuk penyimpanan persisten di Vercel)
   - `TURSO_AUTH_TOKEN`
   - `ADMIN_PASSWORD` (minimal 8 karakter)
   - `PUBLIC_KANG_ILYAS_WHATSAPP`
   - Opsional email terjadwal: `GMAIL_USER` + `GMAIL_APP_PASSWORD` (atau `GMAIL_CLIENT_ID` + `GMAIL_CLIENT_SECRET`), `EMAIL_TO`, `EMAIL_SEND_TIME="18:00"`, `EMAIL_SCHEDULE_ENABLED="true"`, dan `CRON_SECRET`.
3. Jika memakai Gmail OAuth2, tambahkan `https://<domain-vercel>/api/admin/gmail/callback` pada Authorized redirect URIs di Google Cloud Console.
