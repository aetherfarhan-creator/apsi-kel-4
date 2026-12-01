-- ============================================================================
-- Hura Hura Laundry — Skema & Data Awal MySQL / MariaDB (Siap untuk Laragon)
-- Cara import di Laragon:
--   1. Jalankan Laragon (Start All) -> buka Database (HeidiSQL / phpMyAdmin)
--   2. Import atau jalankan file SQL ini
--   3. Salin .env.example menjadi .env dan sesuaikan MYSQL_* jika perlu
--   4. Jalankan: npm install && npm run dev
-- Password default semua akun demo di bawah adalah: 123
-- ============================================================================

CREATE DATABASE IF NOT EXISTS `laundry_hura`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `laundry_hura`;

CREATE TABLE IF NOT EXISTS `users` (
  `id` VARCHAR(64) NOT NULL PRIMARY KEY,
  `name` VARCHAR(100) NOT NULL,
  `username` VARCHAR(64) NOT NULL UNIQUE,
  `password_hash` VARCHAR(255) NOT NULL,
  `role` ENUM('pembeli', 'supplier', 'admin', 'owner') NOT NULL DEFAULT 'pembeli',
  `phone` VARCHAR(32) NOT NULL,
  `email` VARCHAR(150) NOT NULL UNIQUE,
  `address` VARCHAR(250) NULL,
  `company_name` VARCHAR(120) NULL,
  `active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` VARCHAR(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `services` (
  `id` VARCHAR(64) NOT NULL PRIMARY KEY,
  `name` VARCHAR(80) NOT NULL,
  `unit` VARCHAR(16) NOT NULL,
  `price` DOUBLE NOT NULL DEFAULT 0,
  `variable_cost_per_unit` DOUBLE NOT NULL DEFAULT 0,
  `estimated_hours` DOUBLE NOT NULL DEFAULT 24,
  `processing_hours_per_unit` DOUBLE NOT NULL DEFAULT 0.5,
  `description` VARCHAR(300) NOT NULL,
  `category` ENUM('Kiloan', 'Satuan', 'Khusus') NOT NULL DEFAULT 'Kiloan',
  `popular` TINYINT(1) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `orders` (
  `id` VARCHAR(64) NOT NULL PRIMARY KEY,
  `invoice_number` VARCHAR(40) NOT NULL UNIQUE,
  `customer_id` VARCHAR(64) NOT NULL,
  `customer_name` VARCHAR(100) NOT NULL,
  `customer_phone` VARCHAR(32) NOT NULL,
  `service_id` VARCHAR(64) NOT NULL,
  `service_name` VARCHAR(80) NOT NULL,
  `unit` VARCHAR(16) NOT NULL,
  `quantity` DOUBLE NOT NULL,
  `unit_price` DOUBLE NOT NULL,
  `pickup_delivery` TINYINT(1) NOT NULL DEFAULT 0,
  `delivery_fee` DOUBLE NOT NULL DEFAULT 0,
  `total_price` DOUBLE NOT NULL,
  `notes` VARCHAR(300) NOT NULL DEFAULT '',
  `status` ENUM('Diterima', 'Dicuci', 'Dikeringkan', 'Disetrika', 'Siap Diambil', 'Selesai') NOT NULL DEFAULT 'Diterima',
  `payment_method` ENUM('Transfer Bank', 'E-Wallet', 'QRIS', 'Bayar di Tempat') NOT NULL DEFAULT 'QRIS',
  `payment_status` ENUM('Belum Bayar', 'Lunas') NOT NULL DEFAULT 'Belum Bayar',
  `paid_at` VARCHAR(64) NULL,
  `created_at` VARCHAR(64) NOT NULL,
  `estimated_done_at` VARCHAR(64) NOT NULL,
  `completed_at` VARCHAR(64) NULL,
  `is_rework` TINYINT(1) NOT NULL DEFAULT 0,
  `has_complaint` TINYINT(1) NOT NULL DEFAULT 0,
  INDEX `idx_orders_customer` (`customer_id`),
  INDEX `idx_orders_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `materials` (
  `id` VARCHAR(64) NOT NULL PRIMARY KEY,
  `name` VARCHAR(100) NOT NULL,
  `unit` VARCHAR(24) NOT NULL,
  `stock` DOUBLE NOT NULL DEFAULT 0,
  `unit_price` DOUBLE NOT NULL DEFAULT 0,
  `daily_usage_avg` DOUBLE NOT NULL DEFAULT 1,
  `daily_usage_std` DOUBLE NOT NULL DEFAULT 0.2,
  `lead_time_days` INT NOT NULL DEFAULT 3,
  `ordering_cost` DOUBLE NOT NULL DEFAULT 35000,
  `holding_cost_per_year` DOUBLE NOT NULL DEFAULT 4000,
  `supplier_id` VARCHAR(64) NOT NULL,
  `supplier_name` VARCHAR(120) NOT NULL,
  `last_updated` VARCHAR(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `shipments` (
  `id` VARCHAR(64) NOT NULL PRIMARY KEY,
  `batch_number` VARCHAR(50) NOT NULL,
  `supplier_id` VARCHAR(64) NOT NULL,
  `supplier_name` VARCHAR(120) NOT NULL,
  `material_id` VARCHAR(64) NULL,
  `material_name` VARCHAR(100) NOT NULL,
  `quantity` DOUBLE NOT NULL,
  `unit` VARCHAR(24) NOT NULL,
  `unit_price` DOUBLE NOT NULL,
  `total_value` DOUBLE NOT NULL,
  `delivery_date` VARCHAR(20) NOT NULL,
  `status` ENUM('Menunggu', 'Disetujui', 'Ditolak') NOT NULL DEFAULT 'Menunggu',
  `notes` VARCHAR(300) NULL,
  `reviewed_by` VARCHAR(100) NULL,
  `reviewed_at` VARCHAR(64) NULL,
  INDEX `idx_shipments_supplier` (`supplier_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `employees` (
  `id` VARCHAR(64) NOT NULL PRIMARY KEY,
  `name` VARCHAR(100) NOT NULL,
  `position` VARCHAR(100) NOT NULL,
  `shift` VARCHAR(64) NOT NULL,
  `work_days` VARCHAR(60) NOT NULL,
  `phone` VARCHAR(32) NOT NULL,
  `monthly_salary` DOUBLE NOT NULL DEFAULT 0,
  `status` ENUM('Aktif', 'Cuti') NOT NULL DEFAULT 'Aktif'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `weekly_history` (
  `id` INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `week_label` VARCHAR(40) NOT NULL,
  `orders_count` INT NOT NULL DEFAULT 0,
  `revenue` DOUBLE NOT NULL DEFAULT 0,
  `defect_count` INT NOT NULL DEFAULT 0,
  `sample_size` INT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `app_configs` (
  `config_key` VARCHAR(32) NOT NULL PRIMARY KEY,
  `config_json` LONGTEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Data pengguna awal (password default: 123)
INSERT IGNORE INTO `users` (`id`, `name`, `username`, `password_hash`, `role`, `phone`, `email`, `address`, `company_name`, `active`, `created_at`) VALUES
('usr-pembeli-1', 'Siti Nurhaliza', 'pembeli', '$2b$10$Jaduvv2zm4CMmzXMpQTzK.SaCLBFhlUL6Kon8Ld3ouEFAcxrJkiL.', 'pembeli', '0812-3456-7801', 'siti.nurhaliza@contoh.id', 'Jl. Melati No. 14, Caturtunggal, Sleman, Yogyakarta', NULL, 1, '2026-10-15T00:00:00.000Z'),
('usr-pembeli-2', 'Budi Santoso', 'budi.santoso', '$2b$10$Jaduvv2zm4CMmzXMpQTzK.SaCLBFhlUL6Kon8Ld3ouEFAcxrJkiL.', 'pembeli', '0813-9876-5402', 'budi.s@contoh.id', 'Jl. Seturan Raya No. 12, Sleman', NULL, 1, '2026-10-28T00:00:00.000Z'),
('usr-pembeli-3', 'Rina Wijaya', 'rina.wijaya', '$2b$10$Jaduvv2zm4CMmzXMpQTzK.SaCLBFhlUL6Kon8Ld3ouEFAcxrJkiL.', 'pembeli', '0856-1122-3344', 'rina.w@contoh.id', 'Jl. Gejayan No. 88, Depok, Sleman', NULL, 1, '2026-11-08T00:00:00.000Z'),
('usr-supplier-1', 'Ahmad Fauzi', 'supplier', '$2b$10$Jaduvv2zm4CMmzXMpQTzK.SaCLBFhlUL6Kon8Ld3ouEFAcxrJkiL.', 'supplier', '0821-7788-9900', 'fauzi@bersihnusantara.id', NULL, 'PT Bersih Nusantara', 1, '2026-09-30T00:00:00.000Z'),
('usr-supplier-2', 'Dewi Lestari', 'dewi.supplier', '$2b$10$Jaduvv2zm4CMmzXMpQTzK.SaCLBFhlUL6Kon8Ld3ouEFAcxrJkiL.', 'supplier', '0819-3344-5566', 'dewi@wangisentosa.id', NULL, 'CV Wangi Sentosa', 1, '2026-10-05T00:00:00.000Z'),
('usr-supplier-3', 'Hendra Gunawan', 'hendra.supplier', '$2b$10$Jaduvv2zm4CMmzXMpQTzK.SaCLBFhlUL6Kon8Ld3ouEFAcxrJkiL.', 'supplier', '0817-2233-4455', 'hendra@kemasanjaya.id', NULL, 'UD Kemasan Jaya', 1, '2026-10-10T00:00:00.000Z'),
('usr-admin-1', 'Wahyu Hafidz', 'wahyu', '$2b$10$Jaduvv2zm4CMmzXMpQTzK.SaCLBFhlUL6Kon8Ld3ouEFAcxrJkiL.', 'admin', '085710006762', 'wahyu@hurahura.id', NULL, NULL, 1, '2026-08-31T00:00:00.000Z'),
('usr-admin-2', 'Kezia Yanfa', 'kezia', '$2b$10$Jaduvv2zm4CMmzXMpQTzK.SaCLBFhlUL6Kon8Ld3ouEFAcxrJkiL.', 'admin', '085710006763', 'kezia@hurahura.id', NULL, NULL, 1, '2026-09-02T00:00:00.000Z'),
('usr-admin-3', 'Alya Dhea', 'alya', '$2b$10$Jaduvv2zm4CMmzXMpQTzK.SaCLBFhlUL6Kon8Ld3ouEFAcxrJkiL.', 'admin', '085710006764', 'alya@hurahura.id', NULL, NULL, 1, '2026-09-05T00:00:00.000Z'),
('usr-owner-1', 'Farhan Maulana', 'farhan', '$2b$10$Jaduvv2zm4CMmzXMpQTzK.SaCLBFhlUL6Kon8Ld3ouEFAcxrJkiL.', 'owner', '085710006762', 'farhan@hurahura.id', NULL, NULL, 1, '2026-08-01T00:00:00.000Z'),
('usr-owner-2', 'Nashrul Fatir', 'nashrul', '$2b$10$Jaduvv2zm4CMmzXMpQTzK.SaCLBFhlUL6Kon8Ld3ouEFAcxrJkiL.', 'owner', '085710006765', 'nashrul@hurahura.id', NULL, NULL, 1, '2026-08-01T00:00:00.000Z');

-- Layanan laundry
INSERT IGNORE INTO `services` (`id`, `name`, `unit`, `price`, `variable_cost_per_unit`, `estimated_hours`, `processing_hours_per_unit`, `description`, `category`, `popular`) VALUES
('svc-kiloan-reg', 'Kiloan Reguler', 'kg', 7500, 2900, 48, 0.45, 'Cuci bersih, kering higienis, lipat rapi dengan pewangi pilihan.', 'Kiloan', 1),
('svc-kiloan-exp', 'Kiloan Express', 'kg', 13500, 4600, 6, 0.35, 'Prioritas mesin terpisah selesai dalam 6 jam, siap pakai.', 'Kiloan', 1),
('svc-cuci-setrika', 'Cuci Setrika', 'kg', 9500, 3600, 36, 0.6, 'Paket lengkap cuci, kering, setrika uap rapi, dan packing plastik.', 'Kiloan', 1),
('svc-setrika-saja', 'Setrika Saja', 'kg', 6000, 2200, 24, 0.3, 'Setrika uap anti-kusut dengan pelicin pakaian premium.', 'Kiloan', 0),
('svc-dry-clean', 'Dry Cleaning', 'pcs', 38000, 14000, 48, 1.1, 'Perawatan khusus jas, kebaya, gaun pesta, dan bahan sutra sensitif.', 'Satuan', 0),
('svc-bedcover', 'Selimut / Bedcover', 'pcs', 32000, 11500, 48, 1.3, 'Cuci deep-clean tungau dan bakteri untuk bedcover, selimut, dan sprei.', 'Satuan', 0),
('svc-sepatu', 'Sepatu', 'pasang', 42000, 14500, 48, 1.4, 'Deep clean upper, midsole, tali, serta pengeringan suhu rendah.', 'Khusus', 0),
('svc-karpet', 'Karpet', 'm²', 22000, 7500, 72, 0.9, 'Sikat mesin ekstraktor, bilas bersih, anti-jamur dan bebas bau apek.', 'Khusus', 0);
