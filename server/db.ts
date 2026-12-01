import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import mysql from 'mysql2/promise';
import { createSeedState } from '../src/utils/seedData';
import { calculateOrderTotal } from '../src/utils/industrialMath';
import type {
  AppState,
  CapacityConfig,
  Employee,
  MaterialItem,
  OperationalCostConfig,
  Order,
  OrderStatus,
  PaymentMethod,
  ServiceItem,
  SupplierShipment,
  SystemSettings,
  User,
  UserRole,
  WeeklyDemandPoint,
} from '../src/types/laundry';
import { filterWorkspaceForRole, sanitizeUser } from './dbLogic';

export type DatabaseMode = 'mysql' | 'local-json';

interface StoredUser extends User {
  passwordHash: string;
}

interface StoredState extends Omit<AppState, 'users'> {
  users: StoredUser[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const LOCAL_DB_FILE = path.join(DATA_DIR, 'local-db.json');

let pool: mysql.Pool | null = null;
let activeMode: DatabaseMode = 'local-json';
let mysqlConfigSummary = {
  host: process.env.MYSQL_HOST || '127.0.0.1',
  port: Number(process.env.MYSQL_PORT) || 3306,
  database: process.env.MYSQL_DATABASE || 'laundry_hura',
};

function sanitizeDbName(raw: string): string {
  const cleaned = raw.trim();
  return /^[a-zA-Z0-9_]+$/.test(cleaned) ? cleaned : 'laundry_hura';
}

function buildSeedStoredState(): StoredState {
  const seed = createSeedState();
  const defaultHash = bcrypt.hashSync('123', 10);
  const users: StoredUser[] = seed.users.map((u) => {
    const rawPwd = u.password || '123';
    const hash = rawPwd === '123' ? defaultHash : bcrypt.hashSync(rawPwd, 10);
    const { password: _omit, ...rest } = u;
    return {
      ...rest,
      passwordHash: hash,
    };
  });
  return {
    ...seed,
    users,
  };
}

function readLocalDb(): StoredState {
  if (!fs.existsSync(LOCAL_DB_FILE)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const seeded = buildSeedStoredState();
    fs.writeFileSync(LOCAL_DB_FILE, JSON.stringify(seeded, null, 2), 'utf8');
    return seeded;
  }
  try {
    const raw = fs.readFileSync(LOCAL_DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredState>;
    const fallback = buildSeedStoredState();
    return {
      users: parsed.users && parsed.users.length > 0 ? parsed.users : fallback.users,
      services: parsed.services && parsed.services.length > 0 ? parsed.services : fallback.services,
      orders: parsed.orders ? parsed.orders : fallback.orders,
      materials: parsed.materials ? parsed.materials : fallback.materials,
      shipments: parsed.shipments ? parsed.shipments : fallback.shipments,
      costs: parsed.costs ? { ...fallback.costs, ...parsed.costs } : fallback.costs,
      capacity: parsed.capacity ? { ...fallback.capacity, ...parsed.capacity } : fallback.capacity,
      weeklyHistory:
        parsed.weeklyHistory && parsed.weeklyHistory.length > 0
          ? parsed.weeklyHistory
          : fallback.weeklyHistory,
      employees: parsed.employees ? parsed.employees : fallback.employees,
      settings: parsed.settings ? { ...fallback.settings, ...parsed.settings } : fallback.settings,
    };
  } catch {
    const seeded = buildSeedStoredState();
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(LOCAL_DB_FILE, JSON.stringify(seeded, null, 2), 'utf8');
    return seeded;
  }
}

function writeLocalDb(state: StoredState): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(LOCAL_DB_FILE, JSON.stringify(state, null, 2), 'utf8');
}

async function ensureMySqlSchema(conn: mysql.Connection, dbName: string): Promise<void> {
  await conn.query(
    `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
  );
  await conn.query(`USE \`${dbName}\``);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS users (
      id VARCHAR(64) NOT NULL PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      username VARCHAR(64) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      role ENUM('pembeli', 'supplier', 'admin', 'owner') NOT NULL DEFAULT 'pembeli',
      phone VARCHAR(32) NOT NULL,
      email VARCHAR(150) NOT NULL UNIQUE,
      address VARCHAR(250) NULL,
      company_name VARCHAR(120) NULL,
      active TINYINT(1) NOT NULL DEFAULT 1,
      created_at VARCHAR(64) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS services (
      id VARCHAR(64) NOT NULL PRIMARY KEY,
      name VARCHAR(80) NOT NULL,
      unit VARCHAR(16) NOT NULL,
      price DOUBLE NOT NULL DEFAULT 0,
      variable_cost_per_unit DOUBLE NOT NULL DEFAULT 0,
      estimated_hours DOUBLE NOT NULL DEFAULT 24,
      processing_hours_per_unit DOUBLE NOT NULL DEFAULT 0.5,
      description VARCHAR(300) NOT NULL,
      category ENUM('Kiloan', 'Satuan', 'Khusus') NOT NULL DEFAULT 'Kiloan',
      popular TINYINT(1) NOT NULL DEFAULT 0
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS orders (
      id VARCHAR(64) NOT NULL PRIMARY KEY,
      invoice_number VARCHAR(40) NOT NULL UNIQUE,
      customer_id VARCHAR(64) NOT NULL,
      customer_name VARCHAR(100) NOT NULL,
      customer_phone VARCHAR(32) NOT NULL,
      service_id VARCHAR(64) NOT NULL,
      service_name VARCHAR(80) NOT NULL,
      unit VARCHAR(16) NOT NULL,
      quantity DOUBLE NOT NULL,
      unit_price DOUBLE NOT NULL,
      pickup_delivery TINYINT(1) NOT NULL DEFAULT 0,
      delivery_fee DOUBLE NOT NULL DEFAULT 0,
      total_price DOUBLE NOT NULL,
      notes VARCHAR(300) NOT NULL DEFAULT '',
      status ENUM('Diterima', 'Dicuci', 'Dikeringkan', 'Disetrika', 'Siap Diambil', 'Selesai') NOT NULL DEFAULT 'Diterima',
      payment_method ENUM('Transfer Bank', 'E-Wallet', 'QRIS', 'Bayar di Tempat') NOT NULL DEFAULT 'QRIS',
      payment_status ENUM('Belum Bayar', 'Lunas') NOT NULL DEFAULT 'Belum Bayar',
      paid_at VARCHAR(64) NULL,
      created_at VARCHAR(64) NOT NULL,
      estimated_done_at VARCHAR(64) NOT NULL,
      completed_at VARCHAR(64) NULL,
      is_rework TINYINT(1) NOT NULL DEFAULT 0,
      has_complaint TINYINT(1) NOT NULL DEFAULT 0
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS materials (
      id VARCHAR(64) NOT NULL PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      unit VARCHAR(24) NOT NULL,
      stock DOUBLE NOT NULL DEFAULT 0,
      unit_price DOUBLE NOT NULL DEFAULT 0,
      daily_usage_avg DOUBLE NOT NULL DEFAULT 1,
      daily_usage_std DOUBLE NOT NULL DEFAULT 0.2,
      lead_time_days INT NOT NULL DEFAULT 3,
      ordering_cost DOUBLE NOT NULL DEFAULT 35000,
      holding_cost_per_year DOUBLE NOT NULL DEFAULT 4000,
      supplier_id VARCHAR(64) NOT NULL,
      supplier_name VARCHAR(120) NOT NULL,
      last_updated VARCHAR(64) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS shipments (
      id VARCHAR(64) NOT NULL PRIMARY KEY,
      batch_number VARCHAR(50) NOT NULL,
      supplier_id VARCHAR(64) NOT NULL,
      supplier_name VARCHAR(120) NOT NULL,
      material_id VARCHAR(64) NULL,
      material_name VARCHAR(100) NOT NULL,
      quantity DOUBLE NOT NULL,
      unit VARCHAR(24) NOT NULL,
      unit_price DOUBLE NOT NULL,
      total_value DOUBLE NOT NULL,
      delivery_date VARCHAR(20) NOT NULL,
      status ENUM('Menunggu', 'Disetujui', 'Ditolak') NOT NULL DEFAULT 'Menunggu',
      notes VARCHAR(300) NULL,
      reviewed_by VARCHAR(100) NULL,
      reviewed_at VARCHAR(64) NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS employees (
      id VARCHAR(64) NOT NULL PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      position VARCHAR(100) NOT NULL,
      shift VARCHAR(64) NOT NULL,
      work_days VARCHAR(60) NOT NULL,
      phone VARCHAR(32) NOT NULL,
      monthly_salary DOUBLE NOT NULL DEFAULT 0,
      status ENUM('Aktif', 'Cuti') NOT NULL DEFAULT 'Aktif'
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS weekly_history (
      id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      week_label VARCHAR(40) NOT NULL,
      orders_count INT NOT NULL DEFAULT 0,
      revenue DOUBLE NOT NULL DEFAULT 0,
      defect_count INT NOT NULL DEFAULT 0,
      sample_size INT NOT NULL DEFAULT 0
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS app_configs (
      config_key VARCHAR(32) NOT NULL PRIMARY KEY,
      config_json LONGTEXT NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

async function seedMySqlTables(targetPool: mysql.Pool, forceReset = false): Promise<void> {
  const seed = buildSeedStoredState();
  if (forceReset) {
    await targetPool.execute('DELETE FROM orders');
    await targetPool.execute('DELETE FROM shipments');
    await targetPool.execute('DELETE FROM materials');
    await targetPool.execute('DELETE FROM employees');
    await targetPool.execute('DELETE FROM weekly_history');
    await targetPool.execute('DELETE FROM services');
    await targetPool.execute('DELETE FROM users');
    await targetPool.execute('DELETE FROM app_configs');
  }

  const [userRows] = await targetPool.execute<mysql.RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM users');
  if (Number(userRows[0]?.cnt ?? 0) === 0) {
    for (const u of seed.users) {
      await targetPool.execute(
        `INSERT IGNORE INTO users (id, name, username, password_hash, role, phone, email, address, company_name, active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          u.id,
          u.name,
          u.username,
          u.passwordHash,
          u.role,
          u.phone,
          u.email,
          u.address ?? null,
          u.companyName ?? null,
          u.active ? 1 : 0,
          u.createdAt,
        ]
      );
    }
  }

  const [svcRows] = await targetPool.execute<mysql.RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM services');
  if (Number(svcRows[0]?.cnt ?? 0) === 0) {
    for (const s of seed.services) {
      await targetPool.execute(
        `INSERT IGNORE INTO services (id, name, unit, price, variable_cost_per_unit, estimated_hours, processing_hours_per_unit, description, category, popular)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          s.id,
          s.name,
          s.unit,
          s.price,
          s.variableCostPerUnit,
          s.estimatedHours,
          s.processingHoursPerUnit,
          s.description,
          s.category,
          s.popular ? 1 : 0,
        ]
      );
    }
  }

  const [matRows] = await targetPool.execute<mysql.RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM materials');
  if (Number(matRows[0]?.cnt ?? 0) === 0) {
    for (const m of seed.materials) {
      await targetPool.execute(
        `INSERT IGNORE INTO materials (id, name, unit, stock, unit_price, daily_usage_avg, daily_usage_std, lead_time_days, ordering_cost, holding_cost_per_year, supplier_id, supplier_name, last_updated)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          m.id,
          m.name,
          m.unit,
          m.stock,
          m.unitPrice,
          m.dailyUsageAvg,
          m.dailyUsageStd,
          m.leadTimeDays,
          m.orderingCost,
          m.holdingCostPerYear,
          m.supplierId,
          m.supplierName,
          m.lastUpdated,
        ]
      );
    }
  }

  const [ordRows] = await targetPool.execute<mysql.RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM orders');
  if (Number(ordRows[0]?.cnt ?? 0) === 0) {
    for (const o of seed.orders) {
      await targetPool.execute(
        `INSERT IGNORE INTO orders (id, invoice_number, customer_id, customer_name, customer_phone, service_id, service_name, unit, quantity, unit_price, pickup_delivery, delivery_fee, total_price, notes, status, payment_method, payment_status, paid_at, created_at, estimated_done_at, completed_at, is_rework, has_complaint)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          o.id,
          o.invoiceNumber,
          o.customerId,
          o.customerName,
          o.customerPhone,
          o.serviceId,
          o.serviceName,
          o.unit,
          o.quantity,
          o.unitPrice,
          o.pickupDelivery ? 1 : 0,
          o.deliveryFee,
          o.totalPrice,
          o.notes,
          o.status,
          o.paymentMethod,
          o.paymentStatus,
          o.paidAt ?? null,
          o.createdAt,
          o.estimatedDoneAt,
          o.completedAt ?? null,
          o.isRework ? 1 : 0,
          o.hasComplaint ? 1 : 0,
        ]
      );
    }
  }

  const [shpRows] = await targetPool.execute<mysql.RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM shipments');
  if (Number(shpRows[0]?.cnt ?? 0) === 0) {
    for (const sh of seed.shipments) {
      await targetPool.execute(
        `INSERT IGNORE INTO shipments (id, batch_number, supplier_id, supplier_name, material_id, material_name, quantity, unit, unit_price, total_value, delivery_date, status, notes, reviewed_by, reviewed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          sh.id,
          sh.batchNumber,
          sh.supplierId,
          sh.supplierName,
          sh.materialId ?? null,
          sh.materialName,
          sh.quantity,
          sh.unit,
          sh.unitPrice,
          sh.totalValue,
          sh.deliveryDate,
          sh.status,
          sh.notes ?? null,
          sh.reviewedBy ?? null,
          sh.reviewedAt ?? null,
        ]
      );
    }
  }

  const [empRows] = await targetPool.execute<mysql.RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM employees');
  if (Number(empRows[0]?.cnt ?? 0) === 0) {
    for (const e of seed.employees) {
      await targetPool.execute(
        `INSERT IGNORE INTO employees (id, name, position, shift, work_days, phone, monthly_salary, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [e.id, e.name, e.position, e.shift, e.workDays, e.phone, e.monthlySalary, e.status]
      );
    }
  }

  const [wkRows] = await targetPool.execute<mysql.RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM weekly_history');
  if (Number(wkRows[0]?.cnt ?? 0) === 0) {
    for (const w of seed.weeklyHistory) {
      await targetPool.execute(
        `INSERT INTO weekly_history (week_label, orders_count, revenue, defect_count, sample_size)
         VALUES (?, ?, ?, ?, ?)`,
        [w.weekLabel, w.ordersCount, w.revenue, w.defectCount, w.sampleSize]
      );
    }
  }

  const configPairs: [string, unknown][] = [
    ['costs', seed.costs],
    ['capacity', seed.capacity],
    ['settings', seed.settings],
  ];
  for (const [k, v] of configPairs) {
    await targetPool.execute(
      `INSERT IGNORE INTO app_configs (config_key, config_json) VALUES (?, ?)`,
      [k, JSON.stringify(v)]
    );
  }
}

export async function initDatabase(): Promise<DatabaseMode> {
  const host = process.env.MYSQL_HOST || '127.0.0.1';
  const port = Number(process.env.MYSQL_PORT) || 3306;
  const user = process.env.MYSQL_USER || 'root';
  const password = process.env.MYSQL_PASSWORD ?? '';
  const database = sanitizeDbName(process.env.MYSQL_DATABASE || 'laundry_hura');

  mysqlConfigSummary = { host, port, database };

  try {
    const bootConn = await mysql.createConnection({
      host,
      port,
      user,
      password,
      connectTimeout: 1500,
    });
    await ensureMySqlSchema(bootConn, database);
    await bootConn.end();

    const nextPool = mysql.createPool({
      host,
      port,
      user,
      password,
      database,
      waitForConnections: true,
      connectionLimit: 10,
      connectTimeout: 2500,
    });
    await seedMySqlTables(nextPool, false);
    pool = nextPool;
    activeMode = 'mysql';
    console.log(`[DB] Terhubung ke MySQL Laragon (${host}:${port}/${database})`);
    return activeMode;
  } catch {
    pool = null;
    activeMode = 'local-json';
    readLocalDb();
    console.log('[DB] MySQL Laragon belum aktif/terjangkau — memakai penyimpanan lokal mandiri (data/local-db.json).');
    return activeMode;
  }
}

export function getDatabaseInfo() {
  return {
    mode: activeMode,
    mysql: mysqlConfigSummary,
  };
}

function mapUserRow(row: mysql.RowDataPacket): StoredUser {
  return {
    id: String(row.id),
    name: String(row.name),
    username: String(row.username),
    passwordHash: String(row.password_hash),
    role: row.role as UserRole,
    phone: String(row.phone),
    email: String(row.email),
    address: row.address ? String(row.address) : undefined,
    companyName: row.company_name ? String(row.company_name) : undefined,
    active: Boolean(row.active),
    createdAt: String(row.created_at),
  };
}

function mapServiceRow(row: mysql.RowDataPacket): ServiceItem {
  return {
    id: String(row.id),
    name: String(row.name),
    unit: row.unit as ServiceItem['unit'],
    price: Number(row.price),
    variableCostPerUnit: Number(row.variable_cost_per_unit),
    estimatedHours: Number(row.estimated_hours),
    processingHoursPerUnit: Number(row.processing_hours_per_unit),
    description: String(row.description),
    category: row.category as ServiceItem['category'],
    popular: Boolean(row.popular),
  };
}

function mapOrderRow(row: mysql.RowDataPacket): Order {
  return {
    id: String(row.id),
    invoiceNumber: String(row.invoice_number),
    customerId: String(row.customer_id),
    customerName: String(row.customer_name),
    customerPhone: String(row.customer_phone),
    serviceId: String(row.service_id),
    serviceName: String(row.service_name),
    unit: String(row.unit),
    quantity: Number(row.quantity),
    unitPrice: Number(row.unit_price),
    pickupDelivery: Boolean(row.pickup_delivery),
    deliveryFee: Number(row.delivery_fee),
    totalPrice: Number(row.total_price),
    notes: String(row.notes ?? ''),
    status: row.status as OrderStatus,
    paymentMethod: row.payment_method as PaymentMethod,
    paymentStatus: row.payment_status as Order['paymentStatus'],
    paidAt: row.paid_at ? String(row.paid_at) : undefined,
    createdAt: String(row.created_at),
    estimatedDoneAt: String(row.estimated_done_at),
    completedAt: row.completed_at ? String(row.completed_at) : undefined,
    isRework: Boolean(row.is_rework),
    hasComplaint: Boolean(row.has_complaint),
  };
}

function mapMaterialRow(row: mysql.RowDataPacket): MaterialItem {
  return {
    id: String(row.id),
    name: String(row.name),
    unit: String(row.unit),
    stock: Number(row.stock),
    unitPrice: Number(row.unit_price),
    dailyUsageAvg: Number(row.daily_usage_avg),
    dailyUsageStd: Number(row.daily_usage_std),
    leadTimeDays: Number(row.lead_time_days),
    orderingCost: Number(row.ordering_cost),
    holdingCostPerYear: Number(row.holding_cost_per_year),
    supplierId: String(row.supplier_id),
    supplierName: String(row.supplier_name),
    lastUpdated: String(row.last_updated),
  };
}

function mapShipmentRow(row: mysql.RowDataPacket): SupplierShipment {
  return {
    id: String(row.id),
    batchNumber: String(row.batch_number),
    supplierId: String(row.supplier_id),
    supplierName: String(row.supplier_name),
    materialId: row.material_id ? String(row.material_id) : undefined,
    materialName: String(row.material_name),
    quantity: Number(row.quantity),
    unit: String(row.unit),
    unitPrice: Number(row.unit_price),
    totalValue: Number(row.total_value),
    deliveryDate: String(row.delivery_date),
    status: row.status as SupplierShipment['status'],
    notes: row.notes ? String(row.notes) : undefined,
    reviewedBy: row.reviewed_by ? String(row.reviewed_by) : undefined,
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : undefined,
  };
}

function mapEmployeeRow(row: mysql.RowDataPacket): Employee {
  return {
    id: String(row.id),
    name: String(row.name),
    position: String(row.position),
    shift: row.shift as Employee['shift'],
    workDays: String(row.work_days),
    phone: String(row.phone),
    monthlySalary: Number(row.monthly_salary),
    status: row.status as Employee['status'],
  };
}

async function loadFullStoredState(): Promise<StoredState> {
  if (activeMode === 'mysql' && pool) {
    const [uRows] = await pool.execute<mysql.RowDataPacket[]>('SELECT * FROM users');
    const [sRows] = await pool.execute<mysql.RowDataPacket[]>('SELECT * FROM services');
    const [oRows] = await pool.execute<mysql.RowDataPacket[]>(
      'SELECT * FROM orders ORDER BY created_at DESC'
    );
    const [mRows] = await pool.execute<mysql.RowDataPacket[]>('SELECT * FROM materials');
    const [shRows] = await pool.execute<mysql.RowDataPacket[]>(
      'SELECT * FROM shipments ORDER BY delivery_date DESC'
    );
    const [eRows] = await pool.execute<mysql.RowDataPacket[]>('SELECT * FROM employees');
    const [wRows] = await pool.execute<mysql.RowDataPacket[]>(
      'SELECT * FROM weekly_history ORDER BY id ASC'
    );
    const [cfgRows] = await pool.execute<mysql.RowDataPacket[]>('SELECT * FROM app_configs');

    const seed = createSeedState();
    const cfgMap = new Map<string, string>();
    for (const row of cfgRows) {
      cfgMap.set(String(row.config_key), String(row.config_json));
    }

    return {
      users: uRows.map(mapUserRow),
      services: sRows.map(mapServiceRow),
      orders: oRows.map(mapOrderRow),
      materials: mRows.map(mapMaterialRow),
      shipments: shRows.map(mapShipmentRow),
      employees: eRows.map(mapEmployeeRow),
      weeklyHistory: wRows.map(
        (r): WeeklyDemandPoint => ({
          weekLabel: String(r.week_label),
          ordersCount: Number(r.orders_count),
          revenue: Number(r.revenue),
          defectCount: Number(r.defect_count),
          sampleSize: Number(r.sample_size),
        })
      ),
      costs: cfgMap.has('costs')
        ? (JSON.parse(cfgMap.get('costs')!) as OperationalCostConfig)
        : seed.costs,
      capacity: cfgMap.has('capacity')
        ? (JSON.parse(cfgMap.get('capacity')!) as CapacityConfig)
        : seed.capacity,
      settings: cfgMap.has('settings')
        ? (JSON.parse(cfgMap.get('settings')!) as SystemSettings)
        : seed.settings,
    };
  }
  return readLocalDb();
}

export async function getPublicCatalog(): Promise<{
  services: ServiceItem[];
  settings: SystemSettings;
  dbInfo: ReturnType<typeof getDatabaseInfo>;
}> {
  const full = await loadFullStoredState();
  return {
    services: full.services,
    settings: full.settings,
    dbInfo: getDatabaseInfo(),
  };
}

export async function authenticateUser(
  role: UserRole,
  identifier: string,
  password: string
): Promise<{ user?: User; error?: string }> {
  const trimmed = identifier.trim().toLowerCase();
  const full = await loadFullStoredState();

  const matchesByIdentifier = full.users.filter(
    (u) => u.username.toLowerCase() === trimmed || u.email.toLowerCase() === trimmed
  );

  for (const candidate of matchesByIdentifier) {
    const validPwd = await bcrypt.compare(password, candidate.passwordHash);
    if (!validPwd) continue;
    if (candidate.role !== role) {
      return {
        error: `Akun "${identifier.trim()}" terdaftar sebagai peran ${candidate.role.toUpperCase()}. Klik kotak peran ${candidate.role.toUpperCase()} di atas lalu tekan Masuk.`,
      };
    }
    if (!candidate.active) {
      return { error: 'Akun ini sedang dinonaktifkan oleh Admin.' };
    }
    return { user: sanitizeUser(candidate) };
  }

  return { error: `Akun tidak ditemukan atau password salah untuk peran ${role.toUpperCase()}.` };
}

export async function getUserById(userId: string): Promise<User | null> {
  const full = await loadFullStoredState();
  const found = full.users.find((u) => u.id === userId);
  return found ? sanitizeUser(found) : null;
}

export async function getWorkspaceForUser(user: User): Promise<AppState> {
  const full = await loadFullStoredState();
  const rawState: AppState = {
    ...full,
    users: full.users.map(sanitizeUser),
  };
  return filterWorkspaceForRole(rawState, user);
}

export async function registerSelfUser(payload: {
  name: string;
  username: string;
  password: string;
  role: 'pembeli' | 'supplier';
  phone: string;
  email: string;
  address?: string;
  companyName?: string;
}): Promise<{ user?: User; error?: string }> {
  const full = await loadFullStoredState();
  const dupUsername = full.users.some(
    (u) => u.username.toLowerCase() === payload.username.toLowerCase()
  );
  if (dupUsername) {
    return { error: 'Username sudah digunakan, silakan pilih username lain.' };
  }
  const dupEmail = full.users.some((u) => u.email.toLowerCase() === payload.email.toLowerCase());
  if (dupEmail) {
    return { error: 'Email ini sudah terdaftar. Silakan masuk lewat tab Masuk.' };
  }

  const passwordHash = await bcrypt.hash(payload.password, 10);
  const newUser: StoredUser = {
    id: `usr-${Date.now()}`,
    name: payload.name,
    username: payload.username,
    passwordHash,
    role: payload.role,
    phone: payload.phone,
    email: payload.email,
    address: payload.address,
    companyName: payload.companyName,
    active: true,
    createdAt: new Date().toISOString(),
  };

  if (activeMode === 'mysql' && pool) {
    await pool.execute(
      `INSERT INTO users (id, name, username, password_hash, role, phone, email, address, company_name, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newUser.id,
        newUser.name,
        newUser.username,
        newUser.passwordHash,
        newUser.role,
        newUser.phone,
        newUser.email,
        newUser.address ?? null,
        newUser.companyName ?? null,
        1,
        newUser.createdAt,
      ]
    );
  } else {
    full.users.push(newUser);
    writeLocalDb(full);
  }

  return { user: sanitizeUser(newUser) };
}

export async function createUserByAdmin(payload: {
  name: string;
  username: string;
  password: string;
  role: UserRole;
  phone: string;
  email: string;
}): Promise<{ user?: User; error?: string }> {
  const full = await loadFullStoredState();
  if (full.users.some((u) => u.username.toLowerCase() === payload.username.toLowerCase())) {
    return { error: 'Username sudah digunakan.' };
  }
  if (full.users.some((u) => u.email.toLowerCase() === payload.email.toLowerCase())) {
    return { error: 'Email sudah digunakan.' };
  }

  const passwordHash = await bcrypt.hash(payload.password || '123456', 10);
  const newUser: StoredUser = {
    id: `usr-${Date.now()}`,
    name: payload.name,
    username: payload.username,
    passwordHash,
    role: payload.role,
    phone: payload.phone,
    email: payload.email,
    active: true,
    createdAt: new Date().toISOString(),
  };

  if (activeMode === 'mysql' && pool) {
    await pool.execute(
      `INSERT INTO users (id, name, username, password_hash, role, phone, email, address, company_name, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, 1, ?)`,
      [
        newUser.id,
        newUser.name,
        newUser.username,
        newUser.passwordHash,
        newUser.role,
        newUser.phone,
        newUser.email,
        newUser.createdAt,
      ]
    );
  } else {
    full.users.push(newUser);
    writeLocalDb(full);
  }

  return { user: sanitizeUser(newUser) };
}

export async function toggleUserActive(userId: string): Promise<User | null> {
  const full = await loadFullStoredState();
  const target = full.users.find((u) => u.id === userId);
  if (!target) return null;
  target.active = !target.active;

  if (activeMode === 'mysql' && pool) {
    await pool.execute('UPDATE users SET active = ? WHERE id = ?', [target.active ? 1 : 0, userId]);
  } else {
    writeLocalDb(full);
  }
  return sanitizeUser(target);
}

export async function createOrderForUser(
  user: User,
  payload: {
    serviceId: string;
    quantity: number;
    pickupDelivery: boolean;
    notes: string;
    paymentMethod: PaymentMethod;
  }
): Promise<Order | null> {
  const full = await loadFullStoredState();
  const svc = full.services.find((s) => s.id === payload.serviceId) ?? full.services[0];
  if (!svc) return null;

  const now = Date.now();
  const deliveryFee = payload.pickupDelivery ? full.settings.deliveryFee : 0;
  const totalPrice = calculateOrderTotal(
    svc.price,
    payload.quantity,
    payload.pickupDelivery,
    full.settings.deliveryFee
  );
  const estDone = new Date(now + svc.estimatedHours * 3600 * 1000).toISOString();
  const invoiceNumber = `INV-HH-${String(202620 + full.orders.length)}-${String(now).slice(-3)}`;

  const newOrder: Order = {
    id: `ord-${now}`,
    invoiceNumber,
    customerId: user.id,
    customerName: user.name,
    customerPhone: user.phone,
    serviceId: svc.id,
    serviceName: svc.name,
    unit: svc.unit,
    quantity: payload.quantity,
    unitPrice: svc.price,
    pickupDelivery: payload.pickupDelivery,
    deliveryFee,
    totalPrice,
    notes: payload.notes,
    status: 'Diterima',
    paymentMethod: payload.paymentMethod,
    paymentStatus: 'Belum Bayar',
    createdAt: new Date(now).toISOString(),
    estimatedDoneAt: estDone,
  };

  if (activeMode === 'mysql' && pool) {
    await pool.execute(
      `INSERT INTO orders (id, invoice_number, customer_id, customer_name, customer_phone, service_id, service_name, unit, quantity, unit_price, pickup_delivery, delivery_fee, total_price, notes, status, payment_method, payment_status, paid_at, created_at, estimated_done_at, completed_at, is_rework, has_complaint)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL, 0, 0)`,
      [
        newOrder.id,
        newOrder.invoiceNumber,
        newOrder.customerId,
        newOrder.customerName,
        newOrder.customerPhone,
        newOrder.serviceId,
        newOrder.serviceName,
        newOrder.unit,
        newOrder.quantity,
        newOrder.unitPrice,
        newOrder.pickupDelivery ? 1 : 0,
        newOrder.deliveryFee,
        newOrder.totalPrice,
        newOrder.notes,
        newOrder.status,
        newOrder.paymentMethod,
        newOrder.paymentStatus,
        newOrder.createdAt,
        newOrder.estimatedDoneAt,
      ]
    );
  } else {
    full.orders.unshift(newOrder);
    writeLocalDb(full);
  }

  return newOrder;
}

export async function updateOrderPaymentMethod(
  orderId: string,
  user: User,
  paymentMethod: PaymentMethod
): Promise<{ order?: Order; forbidden?: boolean }> {
  const full = await loadFullStoredState();
  const order = full.orders.find((o) => o.id === orderId);
  if (!order) return {};
  if (user.role !== 'admin' && user.role !== 'owner' && order.customerId !== user.id) {
    return { forbidden: true };
  }
  order.paymentMethod = paymentMethod;

  if (activeMode === 'mysql' && pool) {
    await pool.execute('UPDATE orders SET payment_method = ? WHERE id = ?', [paymentMethod, orderId]);
  } else {
    writeLocalDb(full);
  }
  return { order };
}

export async function updateOrderStatus(
  orderId: string,
  status: OrderStatus
): Promise<Order | null> {
  const full = await loadFullStoredState();
  const order = full.orders.find((o) => o.id === orderId);
  if (!order) return null;

  order.status = status;
  order.completedAt = status === 'Selesai' ? new Date().toISOString() : undefined;

  if (activeMode === 'mysql' && pool) {
    await pool.execute('UPDATE orders SET status = ?, completed_at = ? WHERE id = ?', [
      order.status,
      order.completedAt ?? null,
      orderId,
    ]);
  } else {
    writeLocalDb(full);
  }
  return order;
}

export async function toggleOrderPayment(orderId: string): Promise<Order | null> {
  const full = await loadFullStoredState();
  const order = full.orders.find((o) => o.id === orderId);
  if (!order) return null;

  const nextStatus = order.paymentStatus === 'Lunas' ? 'Belum Bayar' : 'Lunas';
  order.paymentStatus = nextStatus;
  order.paidAt = nextStatus === 'Lunas' ? new Date().toISOString() : undefined;

  if (activeMode === 'mysql' && pool) {
    await pool.execute('UPDATE orders SET payment_status = ?, paid_at = ? WHERE id = ?', [
      order.paymentStatus,
      order.paidAt ?? null,
      orderId,
    ]);
  } else {
    writeLocalDb(full);
  }
  return order;
}

export async function updateService(
  serviceId: string,
  price: number,
  estimatedHours: number
): Promise<ServiceItem | null> {
  const full = await loadFullStoredState();
  const svc = full.services.find((s) => s.id === serviceId);
  if (!svc) return null;

  svc.price = price;
  svc.estimatedHours = estimatedHours;

  if (activeMode === 'mysql' && pool) {
    await pool.execute('UPDATE services SET price = ?, estimated_hours = ? WHERE id = ?', [
      price,
      estimatedHours,
      serviceId,
    ]);
  } else {
    writeLocalDb(full);
  }
  return svc;
}

export async function createShipment(
  user: User,
  payload: {
    materialName: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    deliveryDate: string;
    batchNumber: string;
    notes: string;
  }
): Promise<SupplierShipment> {
  const full = await loadFullStoredState();
  const matchedMat = full.materials.find(
    (m) => m.name.toLowerCase() === payload.materialName.toLowerCase()
  );

  const shipment: SupplierShipment = {
    id: `shp-${Date.now()}`,
    batchNumber: payload.batchNumber,
    supplierId: user.id,
    supplierName: user.companyName || user.name,
    materialId: matchedMat?.id,
    materialName: payload.materialName,
    quantity: payload.quantity,
    unit: payload.unit,
    unitPrice: payload.unitPrice,
    totalValue: Math.round(payload.quantity * payload.unitPrice),
    deliveryDate: payload.deliveryDate,
    status: 'Menunggu',
    notes: payload.notes,
  };

  if (activeMode === 'mysql' && pool) {
    await pool.execute(
      `INSERT INTO shipments (id, batch_number, supplier_id, supplier_name, material_id, material_name, quantity, unit, unit_price, total_value, delivery_date, status, notes, reviewed_by, reviewed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`,
      [
        shipment.id,
        shipment.batchNumber,
        shipment.supplierId,
        shipment.supplierName,
        shipment.materialId ?? null,
        shipment.materialName,
        shipment.quantity,
        shipment.unit,
        shipment.unitPrice,
        shipment.totalValue,
        shipment.deliveryDate,
        shipment.status,
        shipment.notes ?? null,
      ]
    );
  } else {
    full.shipments.unshift(shipment);
    writeLocalDb(full);
  }
  return shipment;
}

export async function reviewShipment(
  shipmentId: string,
  decision: 'Disetujui' | 'Ditolak',
  reviewerName: string
): Promise<{ shipment: SupplierShipment; material?: MaterialItem } | null> {
  const full = await loadFullStoredState();
  const target = full.shipments.find((s) => s.id === shipmentId);
  if (!target || target.status !== 'Menunggu') return null;

  target.status = decision;
  target.reviewedBy = reviewerName;
  target.reviewedAt = new Date().toISOString();

  let updatedMaterial: MaterialItem | undefined;
  let isNewMaterial = false;

  if (decision === 'Disetujui') {
    const existingMat = full.materials.find(
      (m) =>
        m.id === target.materialId || m.name.toLowerCase() === target.materialName.toLowerCase()
    );
    if (existingMat) {
      existingMat.stock += target.quantity;
      existingMat.unitPrice = target.unitPrice;
      existingMat.lastUpdated = new Date().toISOString();
      updatedMaterial = existingMat;
    } else {
      isNewMaterial = true;
      updatedMaterial = {
        id: `mat-${Date.now()}`,
        name: target.materialName,
        unit: target.unit,
        stock: target.quantity,
        unitPrice: target.unitPrice,
        dailyUsageAvg: 2,
        dailyUsageStd: 0.5,
        leadTimeDays: 3,
        orderingCost: 35000,
        holdingCostPerYear: 4000,
        supplierId: target.supplierId,
        supplierName: target.supplierName,
        lastUpdated: new Date().toISOString(),
      };
      full.materials.push(updatedMaterial);
    }
  }

  if (activeMode === 'mysql' && pool) {
    await pool.execute(
      'UPDATE shipments SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?',
      [target.status, target.reviewedBy, target.reviewedAt, shipmentId]
    );
    if (updatedMaterial) {
      if (isNewMaterial) {
        await pool.execute(
          `INSERT INTO materials (id, name, unit, stock, unit_price, daily_usage_avg, daily_usage_std, lead_time_days, ordering_cost, holding_cost_per_year, supplier_id, supplier_name, last_updated)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            updatedMaterial.id,
            updatedMaterial.name,
            updatedMaterial.unit,
            updatedMaterial.stock,
            updatedMaterial.unitPrice,
            updatedMaterial.dailyUsageAvg,
            updatedMaterial.dailyUsageStd,
            updatedMaterial.leadTimeDays,
            updatedMaterial.orderingCost,
            updatedMaterial.holdingCostPerYear,
            updatedMaterial.supplierId,
            updatedMaterial.supplierName,
            updatedMaterial.lastUpdated,
          ]
        );
      } else {
        await pool.execute(
          'UPDATE materials SET stock = ?, unit_price = ?, last_updated = ? WHERE id = ?',
          [
            updatedMaterial.stock,
            updatedMaterial.unitPrice,
            updatedMaterial.lastUpdated,
            updatedMaterial.id,
          ]
        );
      }
    }
  } else {
    writeLocalDb(full);
  }

  return { shipment: target, material: updatedMaterial };
}

export async function updateConfig(
  key: 'costs' | 'capacity' | 'settings',
  patch: Partial<OperationalCostConfig> | Partial<CapacityConfig> | Partial<SystemSettings>
): Promise<OperationalCostConfig | CapacityConfig | SystemSettings> {
  const full = await loadFullStoredState();
  const nextVal = { ...full[key], ...patch };
  (full[key] as unknown) = nextVal;

  if (activeMode === 'mysql' && pool) {
    await pool.execute(
      `INSERT INTO app_configs (config_key, config_json) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE config_json = VALUES(config_json)`,
      [key, JSON.stringify(nextVal)]
    );
  } else {
    writeLocalDb(full);
  }
  return nextVal as OperationalCostConfig | CapacityConfig | SystemSettings;
}

export async function addEmployee(payload: Omit<Employee, 'id'>): Promise<Employee> {
  const full = await loadFullStoredState();
  const created: Employee = { ...payload, id: `emp-${Date.now()}` };

  if (activeMode === 'mysql' && pool) {
    await pool.execute(
      `INSERT INTO employees (id, name, position, shift, work_days, phone, monthly_salary, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        created.id,
        created.name,
        created.position,
        created.shift,
        created.workDays,
        created.phone,
        created.monthlySalary,
        created.status,
      ]
    );
  } else {
    full.employees.push(created);
    writeLocalDb(full);
  }
  return created;
}

export async function toggleEmployeeStatus(id: string): Promise<Employee | null> {
  const full = await loadFullStoredState();
  const target = full.employees.find((e) => e.id === id);
  if (!target) return null;

  target.status = target.status === 'Aktif' ? 'Cuti' : 'Aktif';

  if (activeMode === 'mysql' && pool) {
    await pool.execute('UPDATE employees SET status = ? WHERE id = ?', [target.status, id]);
  } else {
    writeLocalDb(full);
  }
  return target;
}

export async function changeEmployeeShift(
  id: string,
  shift: Employee['shift']
): Promise<Employee | null> {
  const full = await loadFullStoredState();
  const target = full.employees.find((e) => e.id === id);
  if (!target) return null;

  target.shift = shift;

  if (activeMode === 'mysql' && pool) {
    await pool.execute('UPDATE employees SET shift = ? WHERE id = ?', [shift, id]);
  } else {
    writeLocalDb(full);
  }
  return target;
}

export async function resetDatabaseToSeed(): Promise<AppState> {
  if (activeMode === 'mysql' && pool) {
    await seedMySqlTables(pool, true);
  } else {
    const seeded = buildSeedStoredState();
    writeLocalDb(seeded);
  }
  const full = await loadFullStoredState();
  return {
    ...full,
    users: full.users.map(sanitizeUser),
  };
}
