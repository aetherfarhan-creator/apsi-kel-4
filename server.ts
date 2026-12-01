import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import type { Employee, User, UserRole } from './src/types/laundry';
import {
  addEmployee,
  authenticateUser,
  changeEmployeeShift,
  createOrderForUser,
  createShipment,
  createUserByAdmin,
  getDatabaseInfo,
  getPublicCatalog,
  getUserById,
  getWorkspaceForUser,
  initDatabase,
  registerSelfUser,
  resetDatabaseToSeed,
  reviewShipment,
  toggleEmployeeStatus,
  toggleOrderPayment,
  toggleUserActive,
  updateConfig,
  updateOrderPaymentMethod,
  updateOrderStatus,
  updateService,
} from './server/db';
import {
  clampStr,
  createSessionToken,
  isValidOrderStatus,
  isValidPaymentMethod,
  isValidRole,
  pickCapacityPatch,
  pickCostsPatch,
  pickSettingsPatch,
  validateCreateOrderPayload,
  validateEmployeePayload,
  validateRegistrationPayload,
  validateShipmentPayload,
  verifySessionToken,
} from './server/dbLogic';

interface AuthedRequest extends Request {
  authUser?: User;
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : null;
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir. Silakan masuk kembali.' });
    return;
  }
  const user = await getUserById(payload.userId);
  if (!user || !user.active) {
    res.status(401).json({ error: 'Akun tidak ditemukan atau sedang dinonaktifkan.' });
    return;
  }
  req.authUser = user;
  next();
}

function requireRoles(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser || !roles.includes(req.authUser.role)) {
      res.status(403).json({ error: 'Anda tidak memiliki izin untuk aksi ini.' });
      return;
    }
    next();
  };
}

async function startServer() {
  await initDatabase();

  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Public health & catalog
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, db: getDatabaseInfo() });
  });

  app.get('/api/catalog', async (_req, res) => {
    try {
      const catalog = await getPublicCatalog();
      res.json(catalog);
    } catch {
      res.status(500).json({ error: 'Gagal memuat katalog layanan.' });
    }
  });

  const DIAGRAM_FILES: Record<string, { file: string; downloadName: string }> = {
    'dfd-0': {
      file: 'dfd_level_0_final_1795960034516.jpg',
      downloadName: 'dfd-level-0-hura-hura-laundry.jpg',
    },
    'dfd-1': {
      file: 'dfd_level_1_powerdesigner.png',
      downloadName: 'dfd-level-1-hura-hura-laundry.png',
    },
    erd: {
      file: 'erd_laundry_hura.png',
      downloadName: 'erd-hura-hura-laundry.png',
    },
  };

  app.get('/api/diagrams/:key', (req, res) => {
    const entry = DIAGRAM_FILES[String(req.params.key)];
    if (!entry) {
      res.status(404).json({ error: 'Diagram tidak ditemukan.' });
      return;
    }
    const candidates = [
      path.resolve(process.cwd(), 'src/assets/images', entry.file),
      path.resolve(process.cwd(), 'dist/src/assets/images', entry.file),
    ];
    const targetPath = candidates.find((p) => fs.existsSync(p));
    if (!targetPath) {
      res.status(404).json({ error: 'File diagram belum tersedia.' });
      return;
    }
    res.download(targetPath, entry.downloadName);
  });

  // Authentication
  app.post('/api/auth/login', async (req, res) => {
    try {
      const { role, identifier, password } = (req.body ?? {}) as Record<string, unknown>;
      if (!isValidRole(role) || typeof identifier !== 'string' || typeof password !== 'string') {
        res.status(400).json({ error: 'Peran, username/email, dan password wajib diisi.' });
        return;
      }
      const result = await authenticateUser(role, identifier, password);
      if (!result.user) {
        res.status(401).json({ error: result.error || 'Login gagal.' });
        return;
      }
      const token = createSessionToken(result.user);
      const workspace = await getWorkspaceForUser(result.user);
      res.json({
        user: result.user,
        token,
        workspace,
        dbInfo: getDatabaseInfo(),
      });
    } catch {
      res.status(500).json({ error: 'Terjadi kesalahan saat proses masuk.' });
    }
  });

  app.post('/api/auth/register', async (req, res) => {
    try {
      const parsed = validateRegistrationPayload(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const result = await registerSelfUser(parsed.data);
      if (!result.user) {
        res.status(409).json({ error: result.error || 'Gagal mendaftarkan akun.' });
        return;
      }
      const token = createSessionToken(result.user);
      const workspace = await getWorkspaceForUser(result.user);
      res.status(201).json({
        user: result.user,
        token,
        workspace,
        dbInfo: getDatabaseInfo(),
      });
    } catch {
      res.status(500).json({ error: 'Terjadi kesalahan saat pendaftaran.' });
    }
  });

  // Authenticated Workspace
  app.get('/api/workspace', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const workspace = await getWorkspaceForUser(req.authUser!);
      res.json({ workspace, dbInfo: getDatabaseInfo() });
    } catch {
      res.status(500).json({ error: 'Gagal memuat data workspace.' });
    }
  });

  // Orders
  app.post('/api/orders', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const parsed = validateCreateOrderPayload(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const order = await createOrderForUser(req.authUser!, parsed.data);
      if (!order) {
        res.status(404).json({ error: 'Layanan tidak ditemukan.' });
        return;
      }
      res.status(201).json({ order });
    } catch {
      res.status(500).json({ error: 'Gagal membuat pesanan.' });
    }
  });

  app.patch('/api/orders/:id/payment-method', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const paymentMethod = (req.body as Record<string, unknown>)?.paymentMethod;
      if (!isValidPaymentMethod(paymentMethod)) {
        res.status(400).json({ error: 'Metode pembayaran tidak valid.' });
        return;
      }
      const result = await updateOrderPaymentMethod(
        String(req.params.id),
        req.authUser!,
        paymentMethod
      );
      if (result.forbidden) {
        res.status(403).json({ error: 'Tidak diizinkan mengubah pesanan pelanggan lain.' });
        return;
      }
      if (!result.order) {
        res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
        return;
      }
      res.json({ order: result.order });
    } catch {
      res.status(500).json({ error: 'Gagal memperbarui metode pembayaran.' });
    }
  });

  app.patch(
    '/api/orders/:id/status',
    requireAuth,
    requireRoles('admin', 'owner'),
    async (req: AuthedRequest, res) => {
      try {
        const status = (req.body as Record<string, unknown>)?.status;
        if (!isValidOrderStatus(status)) {
          res.status(400).json({ error: 'Status pesanan tidak valid.' });
          return;
        }
        const order = await updateOrderStatus(String(req.params.id), status);
        if (!order) {
          res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
          return;
        }
        res.json({ order });
      } catch {
        res.status(500).json({ error: 'Gagal memperbarui status pesanan.' });
      }
    }
  );

  app.patch(
    '/api/orders/:id/payment-toggle',
    requireAuth,
    requireRoles('admin', 'owner'),
    async (req: AuthedRequest, res) => {
      try {
        const order = await toggleOrderPayment(String(req.params.id));
        if (!order) {
          res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
          return;
        }
        res.json({ order });
      } catch {
        res.status(500).json({ error: 'Gagal mengubah status pembayaran.' });
      }
    }
  );

  // Services
  app.patch(
    '/api/services/:id',
    requireAuth,
    requireRoles('admin', 'owner'),
    async (req: AuthedRequest, res) => {
      try {
        const b = (req.body ?? {}) as Record<string, unknown>;
        const price = Number(b.price);
        const estimatedHours = Number(b.estimatedHours);
        if (!Number.isFinite(price) || price < 0 || !Number.isFinite(estimatedHours) || estimatedHours <= 0) {
          res.status(400).json({ error: 'Tarif dan estimasi jam layanan tidak valid.' });
          return;
        }
        const service = await updateService(String(req.params.id), price, estimatedHours);
        if (!service) {
          res.status(404).json({ error: 'Layanan tidak ditemukan.' });
          return;
        }
        res.json({ service });
      } catch {
        res.status(500).json({ error: 'Gagal memperbarui layanan.' });
      }
    }
  );

  // Shipments
  app.post(
    '/api/shipments',
    requireAuth,
    requireRoles('supplier', 'owner'),
    async (req: AuthedRequest, res) => {
      try {
        const parsed = validateShipmentPayload(req.body);
        if (!parsed.ok) {
          res.status(400).json({ error: parsed.error });
          return;
        }
        const shipment = await createShipment(req.authUser!, parsed.data);
        res.status(201).json({ shipment });
      } catch {
        res.status(500).json({ error: 'Gagal menyimpan pengiriman bahan.' });
      }
    }
  );

  app.patch(
    '/api/shipments/:id/review',
    requireAuth,
    requireRoles('admin', 'owner'),
    async (req: AuthedRequest, res) => {
      try {
        const decision = (req.body as Record<string, unknown>)?.decision;
        if (decision !== 'Disetujui' && decision !== 'Ditolak') {
          res.status(400).json({ error: 'Keputusan harus Disetujui atau Ditolak.' });
          return;
        }
        const result = await reviewShipment(
          String(req.params.id),
          decision,
          req.authUser!.name
        );
        if (!result) {
          res.status(404).json({ error: 'Pengiriman tidak ditemukan atau sudah diproses.' });
          return;
        }
        res.json(result);
      } catch {
        res.status(500).json({ error: 'Gagal memproses verifikasi pengiriman.' });
      }
    }
  );

  // Users (Admin / Owner)
  app.post(
    '/api/users',
    requireAuth,
    requireRoles('admin', 'owner'),
    async (req: AuthedRequest, res) => {
      try {
        const b = (req.body ?? {}) as Record<string, unknown>;
        const role = b.role;
        if (!isValidRole(role)) {
          res.status(400).json({ error: 'Peran pengguna tidak valid.' });
          return;
        }
        if ((role === 'admin' || role === 'owner') && req.authUser!.role !== 'owner') {
          res.status(403).json({ error: 'Hanya Owner yang dapat menambah akun Admin atau Owner.' });
          return;
        }
        const name = clampStr(b.name, 100);
        const username = clampStr(b.username, 64);
        const password = typeof b.password === 'string' && b.password.length >= 3 ? b.password : '123456';
        const phone = clampStr(b.phone, 32) || '-';
        const email = clampStr(b.email, 150).toLowerCase();
        if (name.length < 2 || username.length < 2 || !email.includes('@')) {
          res.status(400).json({ error: 'Nama, username, dan email valid wajib diisi.' });
          return;
        }
        const result = await createUserByAdmin({ name, username, password, role, phone, email });
        if (!result.user) {
          res.status(409).json({ error: result.error || 'Gagal menambah pengguna.' });
          return;
        }
        res.status(201).json({ user: result.user });
      } catch {
        res.status(500).json({ error: 'Gagal menambah pengguna.' });
      }
    }
  );

  app.patch(
    '/api/users/:id/toggle-active',
    requireAuth,
    requireRoles('admin', 'owner'),
    async (req: AuthedRequest, res) => {
      try {
        const targetId = String(req.params.id);
        if (targetId === req.authUser!.id) {
          res.status(400).json({ error: 'Anda tidak dapat menonaktifkan akun yang sedang digunakan.' });
          return;
        }
        const user = await toggleUserActive(targetId);
        if (!user) {
          res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
          return;
        }
        res.json({ user });
      } catch {
        res.status(500).json({ error: 'Gagal mengubah status pengguna.' });
      }
    }
  );

  // Owner Configs & Employees
  app.patch(
    '/api/configs/costs',
    requireAuth,
    requireRoles('owner'),
    async (req: AuthedRequest, res) => {
      try {
        const patch = pickCostsPatch(req.body);
        const costs = await updateConfig('costs', patch);
        res.json({ costs });
      } catch {
        res.status(500).json({ error: 'Gagal memperbarui konfigurasi biaya.' });
      }
    }
  );

  app.patch(
    '/api/configs/capacity',
    requireAuth,
    requireRoles('owner'),
    async (req: AuthedRequest, res) => {
      try {
        const patch = pickCapacityPatch(req.body);
        const capacity = await updateConfig('capacity', patch);
        res.json({ capacity });
      } catch {
        res.status(500).json({ error: 'Gagal memperbarui konfigurasi kapasitas.' });
      }
    }
  );

  app.patch(
    '/api/configs/settings',
    requireAuth,
    requireRoles('owner'),
    async (req: AuthedRequest, res) => {
      try {
        const patch = pickSettingsPatch(req.body);
        const settings = await updateConfig('settings', patch);
        res.json({ settings });
      } catch {
        res.status(500).json({ error: 'Gagal memperbarui pengaturan toko.' });
      }
    }
  );

  app.post(
    '/api/employees',
    requireAuth,
    requireRoles('owner'),
    async (req: AuthedRequest, res) => {
      try {
        const parsed = validateEmployeePayload(req.body);
        if (!parsed.ok) {
          res.status(400).json({ error: parsed.error });
          return;
        }
        const employee = await addEmployee(parsed.data);
        res.status(201).json({ employee });
      } catch {
        res.status(500).json({ error: 'Gagal menambah karyawan.' });
      }
    }
  );

  app.patch(
    '/api/employees/:id/toggle-status',
    requireAuth,
    requireRoles('owner'),
    async (req: AuthedRequest, res) => {
      try {
        const employee = await toggleEmployeeStatus(String(req.params.id));
        if (!employee) {
          res.status(404).json({ error: 'Karyawan tidak ditemukan.' });
          return;
        }
        res.json({ employee });
      } catch {
        res.status(500).json({ error: 'Gagal mengubah status karyawan.' });
      }
    }
  );

  app.patch(
    '/api/employees/:id/shift',
    requireAuth,
    requireRoles('owner'),
    async (req: AuthedRequest, res) => {
      try {
        const shift = (req.body as Record<string, unknown>)?.shift as Employee['shift'];
        const validShifts: Employee['shift'][] = [
          'Pagi (07:00 - 15:00)',
          'Siang (13:00 - 21:00)',
          'Full Shift (08:00 - 17:00)',
        ];
        if (!validShifts.includes(shift)) {
          res.status(400).json({ error: 'Shift kerja tidak valid.' });
          return;
        }
        const employee = await changeEmployeeShift(String(req.params.id), shift);
        if (!employee) {
          res.status(404).json({ error: 'Karyawan tidak ditemukan.' });
          return;
        }
        res.json({ employee });
      } catch {
        res.status(500).json({ error: 'Gagal mengubah shift karyawan.' });
      }
    }
  );

  app.post(
    '/api/reset',
    requireAuth,
    requireRoles('owner'),
    async (_req: AuthedRequest, res) => {
      try {
        const workspace = await resetDatabaseToSeed();
        res.json({ workspace });
      } catch {
        res.status(500).json({ error: 'Gagal mereset database.' });
      }
    }
  );

  // Vite dev middleware or static dist serving
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (isProd && fs.existsSync(path.join(distDir, 'index.html'))) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Hura Hura Laundry server running at http://0.0.0.0:${port}`);
  });
}

void startServer();
