# RelayPost

Ekstensi Chrome (Manifest V3) untuk menulis sekali dan mengirim atau menjadwalkan postingan ke banyak grup Facebook dengan jeda aman — dilengkapi impor jadwal massal (CSV + Folder Foto), distribusi rolling, spintax, serta backend lisensi & Admin Panel berbasis **Vercel + Supabase**.

> **Panduan PDF & Contoh File:**
> - Panduan lengkap bergambar: [`Panduan-RelayPost.pdf`](Panduan-RelayPost.pdf)
> - Contoh CSV siap pakai: [`contoh-jadwal-massal.csv`](contoh-jadwal-massal.csv)
> - Template Excel bawaan ekstensi: [`assets/template-jadwal-massal.xlsx`](assets/template-jadwal-massal.xlsx)

---

## Fitur Utama

- **Posting Multi-Grup (Mode Aman & Mode Cepat)** — Kirim postingan ke banyak grup Facebook secara berurutan lewat **Mode Aman (Simulasi Manusia)** atau **Mode Cepat (Latar Belakang)**.
- **Impor Jadwal Massal (CSV + Folder Foto)** — Impor puluhan hingga ratusan jadwal sekaligus dari file CSV dan 1 folder induk foto. Mendukung subfolder per produk, multi-foto (`|`), pencarian nama file lintas subfolder, dan deteksi otomatis folder produk.
- **Distribusi Rolling & Broadcast** — Mode **Rolling** membagi tiap baris ke 1 grup secara bergiliran (maksimal *N* post unik per grup dengan produk berbeda), sedangkan **Broadcast** mengirim 1 jadwal ke seluruh grup terpilih.
- **Auto-Jadwal (Interval Menit & Slot Harian)** — Baris CSV tanpa tanggal/jam otomatis disebar ke beberapa hari menggunakan **Interval Menit** (misal `08:00–21:00` tiap 20 menit) atau **Slot Jam Harian** (misal `08:00, 12:00, 16:00, 20:00`).
- **Spintax & Multi-Versi** — Acak variasi kalimat `{opsi1|opsi2|opsi3}` otomatis di setiap grup agar isi postingan tidak identik.
- **Impor Grup Fleksibel** — Scan grup Facebook otomatis atau impor dari CSV/teks (mendukung format `facebook.com/groups/...`, `facebook.com/share/g/...`, dan `web.facebook.com/...`).
- **Komentar Pertama (First Comment)** — Tambahkan komentar otomatis setelah postingan berhasil terbit.
- **Manajemen Antrean & Auto-Cleanup Media** — Indikator hitung mundur jadwal berikutnya, tombol 1-klik **Jalankan Semua**, jeda/lanjutkan antrean, bersihkan jadwal selesai, dan pembersihan otomatis cache foto di IndexedDB setelah jadwal selesai.
- **Lokal & Privat** — Draft, media, daftar grup, dan riwayat tersimpan lokal di browser (`chrome.storage` & IndexedDB) tanpa pernah menyimpan password Facebook.

---

## Cara Install Ekstensi di Chrome

1. Clone atau unduh repositori ini:
   ```bash
   git clone https://github.com/Gunturaa/RelayPost-Extension-Chrome.git
   cd RelayPost-Extension-Chrome
   ```
2. Buka Google Chrome lalu kunjungi `chrome://extensions/`.
3. Aktifkan **Developer mode** di pojok kanan atas.
4. Klik **Load unpacked** lalu pilih folder root repositori ini.
5. Klik ikon **RelayPost** di toolbar Chrome atau tekan **`Alt+Shift+R`**.

> Setiap kali ada pembaruan kode lokal, buka `chrome://extensions/` lalu klik tombol **Reload (↻)** pada kartu **RelayPost**.

---

## Panduan Pemakaian RelayPost

### 1. Siapkan Akun Facebook & Daftar Grup Tujuan

1. Pastikan Chrome sudah login ke akun Facebook (atau sudah *switch* ke **Halaman / Page** yang ingin dipakai) dan sudah **bergabung (Join)** ke grup tujuan.
2. Di RelayPost, masukkan daftar grup dengan salah satu cara:
   - **Scan Grup Otomatis** dari akun Facebook yang sedang login.
   - **Tambah Link / CSV Grup** — tempel daftar link grup (satu baris satu link) atau unggah file `.csv`/`.txt` dengan format `nama_grup,link`. Mendukung link `facebook.com/groups/...` maupun link pendek `facebook.com/share/g/...`.
3. Centang **Simpan sebagai Kelompok Grup** agar daftar grup tersebut bisa dipilih ulang saat penjadwalan massal.

---

### 2. Posting Langsung (Tab *Buat Postingan*)

1. Tulis caption di editor. Kamu bisa menambahkan **spintax** dengan kurung kurawal `{...|...}`, contoh:
   ```text
   {Permisi|Misi|Izin} admin 🙏
   Ready stok hari ini, {minat langsung PM|chat aja kalau cocok|boleh tanya dulu}.
   ```
   RelayPost otomatis memilih kombinasi acak untuk setiap grup.
2. *(Opsional)* Tambahkan foto/media dan **Komentar Pertama**.
3. Pilih **Grup Tujuan**.
4. Pilih **Mode Kirim** & **Jeda Antar Grup**:
   - **Aman (Simulasi Manusia):** membuka jendela Chrome, mengetik caption, dan mengunggah foto seperti interaksi manual *(disarankan)*.
   - **Cepat (Latar Belakang):** mengirim langsung di latar belakang *(lebih cepat, hanya disarankan untuk akun lama yang stabil)*.
5. Klik **Kirim Sekarang** atau **Jadwalkan**.

---

### 3. Impor Jadwal Massal (CSV + Folder Foto)

Fitur ini cocok untuk menjadwalkan puluhan sampai ratusan postingan sekaligus dari Excel/Google Sheets.

#### A. Format Kolom CSV

Gunakan [`contoh-jadwal-massal.csv`](contoh-jadwal-massal.csv) atau unduh template Excel langsung dari dalam ekstensi (`assets/template-jadwal-massal.xlsx`), lalu simpan sebagai **CSV UTF-8 (`.csv`)**.

| Kolom | Wajib? | Fungsi & Contoh |
|---|---|---|
| `caption` | Ya | Isi teks postingan (mendukung baris baru & spintax `{a\|b\|c}`). Header `Caption_Final` juga otomatis dikenali. |
| `foto` | Opsional | Nama subfolder (`Produk-A` → semua foto di dalam folder itu), beberapa file dipisah `\|` (`Produk-B/1.jpg\|Produk-B/2.jpg`), atau nama file langsung (`foto1.jpg` otomatis dicari ke semua subfolder). Jika kosong, RelayPost juga bisa membaca nama folder dari baris `💙 Nama Produk` di caption. |
| `komentar` | Opsional | Teks komentar pertama otomatis setelah posting terbit. |
| `tanggal` | Opsional | Format `YYYY-MM-DD` (misal `2026-12-10`). Kosongkan jika ingin dibagi otomatis oleh **Auto-Jadwal**. |
| `jam` | Opsional | Format `HH:MM` 24 jam (misal `14:30`). Kosongkan jika ingin dibagi otomatis oleh **Auto-Jadwal**. |
| `frekuensi` | Opsional | `once` (default), `daily`, `weekly`, atau `monthly`. |
| `label` | Opsional | Nama singkat jadwal agar mudah dipantau di daftar antrean. |
| `link_grup` | Opsional | Link grup khusus untuk baris tersebut (pisahkan dengan `\|` jika lebih dari satu). Jika kosong, otomatis memakai **Kelompok Grup Tujuan** di dropdown. |

#### B. Langkah Impor di RelayPost

1. Buka tab **Terjadwal** → klik **Impor Jadwal Massal (CSV + Folder Foto)** *(otomatis terbuka di tab penuh agar pemilihan folder tidak menutup popup)*.
2. **1. File CSV Jadwal:** unggah file `.csv` kamu (pemisah koma `,` maupun titik koma `;` dari Excel Indonesia otomatis dikenali).
3. **2. Folder Foto:** klik **Pilih Folder Foto** lalu pilih **1 folder induk** berisi semua subfolder/file foto produk *(file video otomatis diabaikan)*. Cek kotak pratinjau untuk memastikan **`Foto cocok: X/X baris · semua cocok!`**.
4. **3. Kelompok Grup Tujuan & Distribusi:**
   - **Rolling: 1 Grup / Baris (Beda Caption):** cocok jika kamu punya banyak caption/produk (misal 500 caption untuk 50 grup) dan ingin tiap grup mendapat maksimal *N* postingan (default **10**) dengan produk & caption berbeda secara bergiliran.
   - **Semua Grup / Baris (Broadcast):** cocok jika 1 baris jadwal ingin dikirim ke seluruh grup dalam kelompok terpilih (misal 1 sesi = 8 grup).
   - *(Jika CSV sudah memiliki kolom `link_grup`, RelayPost otomatis memakai link grup dari CSV tersebut.)*
5. **4. Tanggal Mulai & Pola Jam Auto-Jadwal** *(berlaku untuk baris yang kolom `tanggal`/`jam`-nya kosong)*:
   - **Interval Menit (Otomatis):** atur jam aktif (misal `08:00` – `21:00`) dan jeda antar jadwal (misal `20` menit).
   - **Slot Jam Harian (Manual):** isi jam tetap dipisah koma, misal `10:35, 12:45, 14:20, 15:59, 17:59, 18:50, 19:20`.
6. **5. Mode Kirim & Jeda Antar Grup:** pilih **Aman** atau **Cepat**, lalu atur jeda (menit).
7. Klik **Impor Semua ke Antrean Jadwal**.

---

### 4. Mengelola Antrean di Tab *Terjadwal*

- **Jalan Otomatis:** selama bagian atas tertulis **Penjadwal aktif**, semua jadwal berjalan otomatis saat jamnya tiba. Di bagian atas akan tampil hitung mundur jadwal berikutnya (misal: `Post berikutnya otomatis jam 11:33 (±4 mnt lagi)`).
- **Tombol `Jalankan Semua`:** jika ingin langsung memulai seluruh jadwal sekarang tanpa menunggu tanggal/jam di jadwal, klik **`Jalankan Semua`** lalu tentukan jeda antar jadwal (disarankan `5–20` menit). Jadwal #1 langsung berjalan, sisanya otomatis antre berurutan.
- **Tombol `Jalankan Sekarang` di kartu:** hanya tombol paksa manual jika ingin mendahulukan satu jadwal tertentu lebih cepat dari jamnya.
- **Jeda Semua / Bersihkan Selesai / Hapus Semua:** gunakan untuk menghentikan sementara seluruh antrean atau membersihkan jadwal yang sudah selesai.

---

## Catatan Operasional & Keamanan Akun

Agar jadwal berjalan lancar dan akun Facebook tetap aman:

1. **PC / Laptop Jangan Sleep Saat Jam Tayang**
   Ekstensi Chrome berhenti bekerja ketika komputer masuk mode *sleep* atau Chrome ditutup total. Matikan auto-sleep di pengaturan daya PC selama jadwal berjalan (RelayPost juga menggunakan `chrome.power` untuk membantu menjaga sistem tetap terjaga menjelang jadwal).
2. **Jangan Gunakan Akun Facebook Baru (< 30 Hari) untuk Auto-Posting**
   Akun baru memiliki *trust score* rendah dan sangat rawan terkena pembatasan/banned permanen jika langsung join banyak grup dan posting berulang. Gunakan akun berumur minimal **3–6 bulan** dengan aktivitas normal, atau lakukan *warming up* manual selama 2–4 minggu terlebih dahulu.
3. **Atur Volume & Jeda yang Wajar**
   - Mulai dari **5–10 post/hari per akun** dan naikkan bertahap.
   - Utamakan **Mode Aman (Simulasi Manusia)** dengan **jeda minimal 10–20 menit** antar posting.
   - Hindari menaruh **link eksternal yang sama persis** (link WA / affiliate) di setiap badan caption; arahkan calon pembeli untuk komentar/DM atau letakkan link di kolom `komentar`.
4. **Optimalkan Ukuran Foto**
   Gunakan foto berukuran wajar (disarankan **< 2 MB**, format `.jpg`) agar proses unggah ke Facebook cepat dan tidak gagal/timeout.

---

## Struktur Proyek

```text
.
├── manifest.json                 # Konfigurasi Chrome Extension (Manifest V3)
├── network-rules.json            # Aturan declarativeNetRequest
├── background/                   # Service worker (antrean, alarm jadwal, cleanup media, lisensi)
├── content/                      # Content scripts (scanner grup, poster mode aman, share button)
├── engine/                       # Mesin eksekusi pengiriman latar belakang
├── picker/                       # Media picker lokal
├── popup/                        # Antarmuka utama ekstensi & impor jadwal massal
├── shared/                       # Modul bersama (i18n, icons, license, media-db, spintax)
├── data/                         # Konfigurasi selector DOM
├── assets/                       # Ikon & template Excel bawaan ekstensi
├── contoh-jadwal-massal.csv      # Contoh file CSV impor jadwal massal
├── Panduan-RelayPost.pdf         # Buku panduan pemakaian bergambar (PDF)
└── web/                          # Website, License API (Vercel), Schema Supabase, & Admin Panel
```

---

## Setup Backend Lisensi & Admin Panel (`web/`)

Panduan deploy lengkap tersedia di [`web/README.md`](web/README.md). Ringkasnya:

1. **Supabase** — Jalankan [`web/supabase-schema.sql`](web/supabase-schema.sql) di **Supabase SQL Editor** untuk membuat tabel `relaypost_licenses` dan `relaypost_license_devices` (dengan RLS aktif).
2. **Vercel** — Deploy folder `web/` sebagai **Root Directory** dengan Framework Preset `Other`, lalu isi Environment Variables:
   - `SUPABASE_URL`
   - `SUPABASE_SECRET_KEY`
   - `ADMIN_PASSWORD` *(untuk login ke `/admin`)*
3. **Hubungkan Ekstensi** — Isi `verifyEndpoint` dan `checkoutUrl` di [`shared/license.js`](shared/license.js), serta tambahkan domain Vercel Anda ke `host_permissions` di [`manifest.json`](manifest.json).

> **Mode Uji Coba Lokal:** Selama `verifyEndpoint` di [`shared/license.js`](shared/license.js) dibiarkan kosong (`""`), fitur PRO dapat diuji secara offline menggunakan kode demo berawalan `RLY-PRO-`.

---

## Privasi, Keamanan & Disclaimer

- Ekstensi berjalan menggunakan sesi browser Anda sendiri dan **tidak pernah meminta atau menyimpan kata sandi Facebook**.
- Jangan pernah commit file `.env.local`, kunci rahasia (`SUPABASE_SECRET_KEY`, `ADMIN_PASSWORD`), atau data kampanye pribadi ke Git.
- Gunakan ekstensi ini secara bertanggung jawab serta patuhi aturan masing-masing grup dan Ketentuan Layanan Facebook.
