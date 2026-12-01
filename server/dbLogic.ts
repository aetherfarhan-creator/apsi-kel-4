import crypto from 'crypto';
import type {
  AppState,
  CapacityConfig,
  Employee,
  OperationalCostConfig,
  OrderStatus,
  PaymentMethod,
  SystemSettings,
  User,
  UserRole,
} from '../src/types/laundry';

export interface SessionPayload {
  userId: string;
  role: UserRole;
  exp: number;
}

const VALID_ROLES: UserRole[] = ['pembeli', 'supplier', 'admin', 'owner'];
const VALID_ORDER_STATUSES: OrderStatus[] = [
  'Diterima',
  'Dicuci',
  'Dikeringkan',
  'Disetrika',
  'Siap Diambil',
  'Selesai',
];
const VALID_PAYMENT_METHODS: PaymentMethod[] = [
  'Transfer Bank',
  'E-Wallet',
  'QRIS',
  'Bayar di Tempat',
];
const VALID_SHIFTS: Employee['shift'][] = [
  'Pagi (07:00 - 15:00)',
  'Siang (13:00 - 21:00)',
  'Full Shift (08:00 - 17:00)',
];

// Fallback key stays in process memory only if SESSION_SECRET is unset
const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : EPHEMERAL_SESSION_SECRET;
}

export function createSessionToken(
  user: Pick<User, 'id' | 'role'>,
  ttlMs = 7 * 24 * 60 * 60 * 1000
): string {
  const payload: SessionPayload = {
    userId: user.id,
    role: user.role,
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Partial<SessionPayload>;
    if (
      typeof parsed.userId !== 'string' ||
      !VALID_ROLES.includes(parsed.role as UserRole) ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return parsed as SessionPayload;
  } catch {
    return null;
  }
}

export function sanitizeUser(user: User & { passwordHash?: string }): User {
  const { password: _pwd, passwordHash: _hash, ...safe } = user;
  return safe;
}

export function clampStr(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  return value.trim().slice(0, maxLen);
}

export function isValidRole(role: unknown): role is UserRole {
  return typeof role === 'string' && VALID_ROLES.includes(role as UserRole);
}

export function isValidOrderStatus(status: unknown): status is OrderStatus {
  return typeof status === 'string' && VALID_ORDER_STATUSES.includes(status as OrderStatus);
}

export function isValidPaymentMethod(method: unknown): method is PaymentMethod {
  return typeof method === 'string' && VALID_PAYMENT_METHODS.includes(method as PaymentMethod);
}

export function validateRegistrationPayload(body: unknown): {
  ok: true;
  data: {
    name: string;
    username: string;
    password: string;
    role: 'pembeli' | 'supplier';
    phone: string;
    email: string;
    address?: string;
    companyName?: string;
  };
} | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Payload pendaftaran tidak valid.' };
  }
  const b = body as Record<string, unknown>;
  const name = clampStr(b.name, 100);
  const username = clampStr(b.username, 64);
  const password = typeof b.password === 'string' ? b.password : '';
  const phone = clampStr(b.phone, 32);
  const email = clampStr(b.email, 150).toLowerCase();
  const role = b.role === 'supplier' ? 'supplier' : b.role === 'pembeli' ? 'pembeli' : null;

  if (!role) return { ok: false, error: 'Pendaftaran mandiri hanya untuk peran Pembeli atau Supplier.' };
  if (name.length < 2) return { ok: false, error: 'Nama lengkap minimal 2 karakter.' };
  if (username.length < 2 || !/^[a-zA-Z0-9._-]+$/.test(username)) {
    return { ok: false, error: 'Username minimal 2 karakter (huruf, angka, titik, garis bawah).' };
  }
  if (password.length < 6 || password.length > 128) {
    return { ok: false, error: 'Password minimal 6 karakter.' };
  }
  if (phone.length < 4) return { ok: false, error: 'Nomor HP wajib diisi.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: 'Format email tidak valid.' };
  }

  return {
    ok: true,
    data: {
      name,
      username,
      password,
      role,
      phone,
      email,
      address: role === 'pembeli' ? clampStr(b.address, 250) : undefined,
      companyName: role === 'supplier' ? clampStr(b.companyName, 120) || name : undefined,
    },
  };
}

export function validateCreateOrderPayload(body: unknown): {
  ok: true;
  data: {
    serviceId: string;
    quantity: number;
    pickupDelivery: boolean;
    notes: string;
    paymentMethod: PaymentMethod;
  };
} | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Data pesanan tidak valid.' };
  }
  const b = body as Record<string, unknown>;
  const serviceId = clampStr(b.serviceId, 64);
  const quantity = Number(b.quantity);
  const pickupDelivery = Boolean(b.pickupDelivery);
  const notes = clampStr(b.notes, 300);
  const paymentMethod = b.paymentMethod;

  if (!serviceId) return { ok: false, error: 'Layanan wajib dipilih.' };
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 10000) {
    return { ok: false, error: 'Jumlah pesanan harus lebih dari 0.' };
  }
  if (!isValidPaymentMethod(paymentMethod)) {
    return { ok: false, error: 'Metode pembayaran tidak valid.' };
  }

  return {
    ok: true,
    data: {
      serviceId,
      quantity: Math.round(quantity * 100) / 100,
      pickupDelivery,
      notes,
      paymentMethod,
    },
  };
}

export function validateShipmentPayload(body: unknown): {
  ok: true;
  data: {
    materialName: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    deliveryDate: string;
    batchNumber: string;
    notes: string;
  };
} | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Data pengiriman bahan tidak valid.' };
  }
  const b = body as Record<string, unknown>;
  const materialName = clampStr(b.materialName, 100);
  const quantity = Number(b.quantity);
  const unit = clampStr(b.unit, 24);
  const unitPrice = Number(b.unitPrice);
  const deliveryDate = clampStr(b.deliveryDate, 20);
  const batchNumber = clampStr(b.batchNumber, 50);
  const notes = clampStr(b.notes, 300);

  if (materialName.length < 2) return { ok: false, error: 'Nama bahan wajib diisi.' };
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100000) {
    return { ok: false, error: 'Jumlah pengiriman harus lebih dari 0.' };
  }
  if (!unit) return { ok: false, error: 'Satuan bahan wajib diisi.' };
  if (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 100_000_000) {
    return { ok: false, error: 'Harga satuan tidak valid.' };
  }
  if (!batchNumber) return { ok: false, error: 'Nomor batch wajib diisi.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate)) {
    return { ok: false, error: 'Format tanggal pengiriman tidak valid (YYYY-MM-DD).' };
  }

  return {
    ok: true,
    data: {
      materialName,
      quantity,
      unit,
      unitPrice,
      deliveryDate,
      batchNumber,
      notes,
    },
  };
}

export function validateEmployeePayload(body: unknown): {
  ok: true;
  data: Omit<Employee, 'id'>;
} | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Data karyawan tidak valid.' };
  }
  const b = body as Record<string, unknown>;
  const name = clampStr(b.name, 100);
  const position = clampStr(b.position, 100);
  const shift = b.shift as Employee['shift'];
  const workDays = clampStr(b.workDays, 60);
  const phone = clampStr(b.phone, 32);
  const monthlySalary = Number(b.monthlySalary);
  const status = b.status === 'Cuti' ? 'Cuti' : 'Aktif';

  if (name.length < 2 || position.length < 2) {
    return { ok: false, error: 'Nama dan posisi karyawan wajib diisi.' };
  }
  if (!VALID_SHIFTS.includes(shift)) {
    return { ok: false, error: 'Shift kerja tidak valid.' };
  }
  if (!Number.isFinite(monthlySalary) || monthlySalary < 0) {
    return { ok: false, error: 'Gaji bulanan tidak valid.' };
  }

  return {
    ok: true,
    data: {
      name,
      position,
      shift,
      workDays: workDays || 'Senin - Sabtu',
      phone: phone || '-',
      monthlySalary: Math.round(monthlySalary),
      status,
    },
  };
}

export function pickCostsPatch(body: unknown): Partial<OperationalCostConfig> {
  if (!body || typeof body !== 'object') return {};
  const b = body as Record<string, unknown>;
  const keys: (keyof OperationalCostConfig)[] = [
    'fixedRentPerMonth',
    'fixedSalariesPerMonth',
    'fixedMarketingAdminPerMonth',
    'hppMaterialSharePct',
    'hppDirectLaborPerOrder',
    'hppElectricityPerOrder',
    'hppWaterPerOrder',
    'hppGasPerOrder',
    'actualMonthlyMaterialCost',
    'actualMonthlyLaborCost',
    'actualMonthlyUtilityCost',
    'standardMonthlyMaterialCost',
    'standardMonthlyLaborCost',
    'standardMonthlyUtilityCost',
  ];
  const patch: Partial<OperationalCostConfig> = {};
  for (const key of keys) {
    if (key in b) {
      const val = Number(b[key]);
      if (Number.isFinite(val) && val >= 0) {
        patch[key] = key === 'hppMaterialSharePct' ? Math.min(100, val) : val;
      }
    }
  }
  return patch;
}

export function pickCapacityPatch(body: unknown): Partial<CapacityConfig> {
  if (!body || typeof body !== 'object') return {};
  const b = body as Record<string, unknown>;
  const keys: (keyof CapacityConfig)[] = [
    'washerCount',
    'washerCapacityKgPerDay',
    'dryerCount',
    'dryerCapacityKgPerDay',
    'ironStationCount',
    'ironCapacityKgPerDay',
    'dailyWashDemandKg',
    'dailyDryDemandKg',
    'dailyIronDemandKg',
    'arrivalRatePerHour',
    'serviceRatePerMachinePerHour',
    'operatingHoursPerDay',
    'machineAvailabilityPct',
    'machinePerformancePct',
    'totalLaborHoursPerWeek',
  ];
  const patch: Partial<CapacityConfig> = {};
  for (const key of keys) {
    if (key in b) {
      const val = Number(b[key]);
      if (Number.isFinite(val) && val >= 0) {
        patch[key] = val;
      }
    }
  }
  return patch;
}

export function pickSettingsPatch(body: unknown): Partial<SystemSettings> {
  if (!body || typeof body !== 'object') return {};
  const b = body as Record<string, unknown>;
  const patch: Partial<SystemSettings> = {};
  if (typeof b.storeName === 'string' && b.storeName.trim()) {
    patch.storeName = clampStr(b.storeName, 80);
  }
  if (typeof b.tagline === 'string' && b.tagline.trim()) {
    patch.tagline = clampStr(b.tagline, 140);
  }
  if (typeof b.address === 'string' && b.address.trim()) {
    patch.address = clampStr(b.address, 250);
  }
  if (typeof b.phone === 'string' && b.phone.trim()) {
    patch.phone = clampStr(b.phone, 32);
  }
  if (typeof b.operatingHours === 'string' && b.operatingHours.trim()) {
    patch.operatingHours = clampStr(b.operatingHours, 80);
  }
  if ('deliveryFee' in b) {
    const val = Number(b.deliveryFee);
    if (Number.isFinite(val) && val >= 0) patch.deliveryFee = Math.round(val);
  }
  if ('taxRatePct' in b) {
    const val = Number(b.taxRatePct);
    if (Number.isFinite(val) && val >= 0 && val <= 100) patch.taxRatePct = val;
  }
  if ('serviceLevelZ' in b) {
    const val = Number(b.serviceLevelZ);
    if (Number.isFinite(val) && val >= 0.5 && val <= 4) patch.serviceLevelZ = val;
  }
  return patch;
}

export function filterWorkspaceForRole(state: AppState, user: User): AppState {
  const safeCurrentUser = sanitizeUser(user);
  if (user.role === 'owner') {
    return {
      ...state,
      users: state.users.map(sanitizeUser),
    };
  }
  if (user.role === 'admin') {
    return {
      ...state,
      users: state.users.map(sanitizeUser),
    };
  }
  if (user.role === 'supplier') {
    return {
      ...state,
      users: [safeCurrentUser],
      orders: [],
      shipments: state.shipments.filter((s) => s.supplierId === user.id),
      employees: [],
    };
  }
  // pembeli
  return {
    ...state,
    users: [safeCurrentUser],
    orders: state.orders.filter((o) => o.customerId === user.id),
    materials: [],
    shipments: [],
    employees: [],
  };
}
