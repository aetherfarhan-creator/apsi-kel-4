import 'dotenv/config';
import mysql from 'mysql2/promise';
import { initDatabase, getDatabaseInfo } from './db';

async function checkLaragon() {
  const host = process.env.MYSQL_HOST || '127.0.0.1';
  const port = Number(process.env.MYSQL_PORT) || 3306;
  const user = process.env.MYSQL_USER || 'root';
  const password = process.env.MYSQL_PASSWORD ?? '';
  const database = process.env.MYSQL_DATABASE || 'laundry_hura';

  console.log(`\nMengecek koneksi MySQL Laragon di ${host}:${port} (user: ${user}, db: ${database})...`);

  try {
    const conn = await mysql.createConnection({
      host,
      port,
      user,
      password,
      connectTimeout: 3000,
    });
    await conn.ping();
    await conn.end();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('\n[GAGAL] Tidak bisa terhubung ke MySQL Laragon.');
    console.error(`Detail error: ${msg}`);
    console.log('\nSolusi cepat:');
    console.log('1. Buka aplikasi Laragon lalu klik "Start All" (pastikan MySQL aktif di port 3306).');
    console.log('2. Pastikan file .env sudah dibuat dari .env.example dengan konfigurasi MYSQL_* yang benar.');
    console.log('3. Cek username/password di Laragon (default: user=root, password kosong).\n');
    process.exit(1);
  }

  const mode = await initDatabase();
  const info = getDatabaseInfo();

  if (mode === 'mysql') {
    console.log(
      `\n[SUKSES] Terhubung ke MySQL Laragon (${info.mysql.host}:${info.mysql.port}/${info.mysql.database}).`
    );
    console.log('Database dan seluruh 8 tabel + data awal sudah siap digunakan.');
    console.log('Jalankan "npm run dev" lalu buka http://localhost:3000\n');
    process.exit(0);
  } else {
    console.error('\n[PERINGATAN] Ping berhasil tetapi inisialisasi skema gagal. Cek hak akses user MySQL.\n');
    process.exit(1);
  }
}

void checkLaragon();
