# Panduan Menyambungkan Hura Hura Laundry ke MySQL Laragon

Aplikasi ini **berjalan di browser/cloud saat diakses lewat AI Studio**. Karena Laragon berjalan di laptop/PC Windows Anda (`127.0.0.1:3306`), untuk menyambungkannya secara langsung Anda perlu menjalankan project ini secara lokal di laptop Anda.

## Langkah 1 — Jalankan MySQL di Laragon
1. Buka aplikasi **Laragon** di Windows.
2. Klik tombol **Start All** (pastikan **MySQL** menyala, default port `3306`, user `root`, password kosong).
3. *(Opsional)* Klik tombol **Database** di Laragon (HeidiSQL) jika ingin melihat isi tabel secara visual.

## Langkah 2 — Siapkan Folder Project di Laptop
1. Unduh/ekstrak project ini ke folder laptop Anda (misal: `C:\laragon\www\laundry-hura`).
2. Pastikan **Node.js** (v18+) sudah terpasang (buka **Terminal** di Laragon lalu ketik `node -v`).
3. Salin file `.env.example` menjadi `.env` di folder root project:
   ```env
   MYSQL_HOST=127.0.0.1
   MYSQL_PORT=3306
   MYSQL_USER=root
   MYSQL_PASSWORD=
   MYSQL_DATABASE=laundry_hura
   ```
   *(Jika MySQL Laragon Anda memakai password atau port berbeda, sesuaikan isi `.env` tersebut.)*

## Langkah 3 — Import SQL & Tes Koneksi
Anda **tidak wajib** import manual karena server otomatis membuat database & 8 tabel saat pertama jalan, atau Anda bisa import file `database/laundry_hura.sql` lewat HeidiSQL/phpMyAdmin.

Di **Terminal Laragon** (di dalam folder project), jalankan:
```bash
npm install
npm run db:check
```
Jika muncul `[SUKSES] Terhubung ke MySQL Laragon`, artinya database `laundry_hura` sudah siap!

## Langkah 4 — Jalankan Aplikasi
```bash
npm run dev
```
Buka browser lalu akses **`http://localhost:3000`**. Di halaman **Masuk** dan dashboard **Owner**, indikator database akan otomatis menampilkan **`MySQL Laragon Aktif (laundry_hura)`**.
