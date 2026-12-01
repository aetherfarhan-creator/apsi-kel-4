import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { LogOut, Moon, Sun, Menu, X } from 'lucide-react';
import type {
  AppState,
  Employee,
  Order,
  OrderStatus,
  PaymentMethod,
  User,
  UserRole,
} from './types/laundry';
import { createSeedState } from './utils/seedData';
import { THEME_KEY } from './utils/laundryStore';
import { calculateOrderTotal } from './utils/industrialMath';
import {
  apiAddEmployee,
  apiChangeEmployeeShift,
  apiCreateOrder,
  apiCreateShipment,
  apiCreateUserByAdmin,
  apiResetDatabase,
  apiReviewShipment,
  apiToggleEmployeeStatus,
  apiToggleOrderPayment,
  apiToggleUserActive,
  apiUpdateCapacity,
  apiUpdateCosts,
  apiUpdateOrderPaymentMethod,
  apiUpdateOrderStatus,
  apiUpdateService,
  apiUpdateSettings,
  fetchPublicCatalog,
  fetchWorkspace,
  loginWithPassword,
  registerAccount,
  type DbInfo,
} from './utils/apiClient';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPage } from './components/LandingPage';
import { AuthPage } from './components/AuthPage';
import { PembeliView, type PembeliTab } from './components/PembeliView';
import { SupplierView, type SupplierTab } from './components/SupplierView';
import { AdminView, type AdminTab } from './components/AdminView';
import { OwnerView, type OwnerTab } from './components/OwnerView';
import { ToastContainer, type ToastMessage } from './components/ToastContainer';

type Screen = 'landing' | 'auth' | 'dashboard';
type OwnerWorkspaceMode = 'owner' | 'admin' | 'pembeli' | 'supplier';

const ROLE_LABELS: Record<UserRole, string> = {
  pembeli: 'Pembeli',
  supplier: 'Supplier',
  admin: 'Admin',
  owner: 'Owner',
};

function AppContent() {
  const [state, setState] = useState<AppState>(() => createSeedState());
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [dbInfo, setDbInfo] = useState<DbInfo | null>(null);

  const [screen, setScreen] = useState<Screen>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') return 'auth';
    return 'landing';
  });

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(THEME_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Per-role navigation tabs
  const [pembeliTab, setPembeliTab] = useState<PembeliTab>('layanan');
  const [supplierTab, setSupplierTab] = useState<SupplierTab>('input');
  const [adminTab, setAdminTab] = useState<AdminTab>('ringkasan');
  const [ownerTab, setOwnerTab] = useState<OwnerTab>('eksekutif');
  const [ownerScope, setOwnerScope] = useState<OwnerWorkspaceMode>('owner');

  const tokenRef = useRef<string | null>(null);
  tokenRef.current = authToken;

  const notify = (type: ToastMessage['type'], text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, type, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  };

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      window.localStorage.setItem(THEME_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // Ignore
    }
  }, [darkMode]);

  // Load public catalog & settings from Express server on mount
  useEffect(() => {
    let active = true;
    void fetchPublicCatalog()
      .then((res) => {
        if (!active) return;
        setDbInfo(res.dbInfo);
        setState((prev) => ({
          ...prev,
          services: res.services,
          settings: res.settings,
        }));
      })
      .catch(() => {
        // Keep initial seed catalog if server is still starting
      });
    return () => {
      active = false;
    };
  }, []);

  const refreshWorkspace = async () => {
    const token = tokenRef.current;
    if (!token) return;
    try {
      const res = await fetchWorkspace(token);
      setDbInfo(res.dbInfo);
      setState(res.workspace);
      notify('success', 'Data berhasil dimuat ulang dari database.');
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Gagal memuat ulang data.');
    }
  };

  const handlePasswordLogin = async (payload: {
    role: UserRole;
    identifier: string;
    password: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await loginWithPassword(payload);
      setAuthToken(res.token);
      setCurrentUser(res.user);
      setDbInfo(res.dbInfo);
      setState(res.workspace);
      setOwnerScope('owner');
      setScreen('dashboard');
      setMobileMenuOpen(false);
      notify('success', `Selamat datang, ${res.user.name} (${ROLE_LABELS[res.user.role]})!`);
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Gagal masuk ke sistem.',
      };
    }
  };

  const handleSelfRegister = async (payload: {
    name: string;
    username: string;
    password: string;
    role: 'pembeli' | 'supplier';
    phone: string;
    email: string;
    address?: string;
    companyName?: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await registerAccount(payload);
      setAuthToken(res.token);
      setCurrentUser(res.user);
      setDbInfo(res.dbInfo);
      setState(res.workspace);
      setOwnerScope('owner');
      setScreen('dashboard');
      setMobileMenuOpen(false);
      notify('success', `Akun ${ROLE_LABELS[res.user.role]} berhasil didaftarkan!`);
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Gagal mendaftarkan akun.',
      };
    }
  };

  const handleLogout = () => {
    setAuthToken(null);
    setCurrentUser(null);
    setScreen('auth');
    setMobileMenuOpen(false);
    notify('info', 'Anda telah keluar dari sistem.');
  };

  // Pembeli actions
  const handleCreateOrder = (payload: {
    serviceId: string;
    quantity: number;
    pickupDelivery: boolean;
    notes: string;
    paymentMethod: PaymentMethod;
  }): Order => {
    const svc = state.services.find((s) => s.id === payload.serviceId) ?? state.services[0];
    const deliveryFee = payload.pickupDelivery ? state.settings.deliveryFee : 0;
    const totalPrice = calculateOrderTotal(
      svc.price,
      payload.quantity,
      payload.pickupDelivery,
      state.settings.deliveryFee
    );
    const now = Date.now();
    const estDone = new Date(now + svc.estimatedHours * 3600 * 1000).toISOString();
    const tempId = `ord-tmp-${now}`;

    const optimisticOrder: Order = {
      id: tempId,
      invoiceNumber: `INV-HH-${String(202620 + state.orders.length)}`,
      customerId: currentUser?.id ?? 'usr-pembeli-1',
      customerName: currentUser?.name ?? 'Pelanggan',
      customerPhone: currentUser?.phone ?? '-',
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

    setState((prev) => ({
      ...prev,
      orders: [optimisticOrder, ...prev.orders],
    }));

    const token = tokenRef.current;
    if (token) {
      void apiCreateOrder(token, payload)
        .then(({ order }) => {
          setState((prev) => ({
            ...prev,
            orders: prev.orders.map((o) => (o.id === tempId ? order : o)),
          }));
        })
        .catch((err) => {
          setState((prev) => ({
            ...prev,
            orders: prev.orders.filter((o) => o.id !== tempId),
          }));
          notify('error', err instanceof Error ? err.message : 'Gagal menyimpan pesanan.');
        });
    }

    return optimisticOrder;
  };

  const handlePayOrder = (orderId: string, method: PaymentMethod) => {
    setState((prev) => ({
      ...prev,
      orders: prev.orders.map((o) =>
        o.id === orderId ? { ...o, paymentMethod: method } : o
      ),
    }));
    const token = tokenRef.current;
    if (token) {
      void apiUpdateOrderPaymentMethod(token, orderId, method)
        .then(({ order }) => {
          setState((prev) => ({
            ...prev,
            orders: prev.orders.map((o) => (o.id === orderId ? order : o)),
          }));
        })
        .catch((err) => {
          notify('error', err instanceof Error ? err.message : 'Gagal memperbarui metode bayar.');
        });
    }
    notify(
      'info',
      `Metode pembayaran ${method} tersimpan. Status akan menjadi Lunas setelah diverifikasi Admin.`
    );
  };

  // Supplier actions
  const handleSubmitShipment = (payload: {
    materialName: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    deliveryDate: string;
    batchNumber: string;
    notes: string;
  }) => {
    const tempId = `shp-tmp-${Date.now()}`;
    const matchedMat = state.materials.find(
      (m) => m.name.toLowerCase() === payload.materialName.toLowerCase()
    );
    const optimisticShipment = {
      id: tempId,
      batchNumber: payload.batchNumber,
      supplierId: currentUser?.id ?? 'usr-supplier-1',
      supplierName: currentUser?.companyName || currentUser?.name || 'Supplier',
      materialId: matchedMat?.id,
      materialName: payload.materialName,
      quantity: payload.quantity,
      unit: payload.unit,
      unitPrice: payload.unitPrice,
      totalValue: Math.round(payload.quantity * payload.unitPrice),
      deliveryDate: payload.deliveryDate,
      status: 'Menunggu' as const,
      notes: payload.notes,
    };

    setState((prev) => ({
      ...prev,
      shipments: [optimisticShipment, ...prev.shipments],
    }));

    const token = tokenRef.current;
    if (token) {
      void apiCreateShipment(token, payload)
        .then(({ shipment }) => {
          setState((prev) => ({
            ...prev,
            shipments: prev.shipments.map((s) => (s.id === tempId ? shipment : s)),
          }));
        })
        .catch((err) => {
          setState((prev) => ({
            ...prev,
            shipments: prev.shipments.filter((s) => s.id !== tempId),
          }));
          notify('error', err instanceof Error ? err.message : 'Gagal mengirim data pasokan.');
        });
    }
  };

  // Admin actions
  const handleUpdateOrderStatus = (orderId: string, newStatus: OrderStatus) => {
    setState((prev) => ({
      ...prev,
      orders: prev.orders.map((o) =>
        o.id === orderId
          ? {
              ...o,
              status: newStatus,
              completedAt: newStatus === 'Selesai' ? new Date().toISOString() : undefined,
            }
          : o
      ),
    }));
    const token = tokenRef.current;
    if (token) {
      void apiUpdateOrderStatus(token, orderId, newStatus)
        .then(({ order }) => {
          setState((prev) => ({
            ...prev,
            orders: prev.orders.map((o) => (o.id === orderId ? order : o)),
          }));
        })
        .catch((err) => {
          notify('error', err instanceof Error ? err.message : 'Gagal mengubah status pesanan.');
        });
    }
    notify('success', `Status pesanan diperbarui ke "${newStatus}".`);
  };

  const handleToggleOrderPayment = (orderId: string) => {
    const target = state.orders.find((o) => o.id === orderId);
    const nextStatus = target?.paymentStatus === 'Lunas' ? 'Belum Bayar' : 'Lunas';
    setState((prev) => ({
      ...prev,
      orders: prev.orders.map((o) =>
        o.id === orderId
          ? {
              ...o,
              paymentStatus: nextStatus,
              paidAt: nextStatus === 'Lunas' ? new Date().toISOString() : undefined,
            }
          : o
      ),
    }));
    const token = tokenRef.current;
    if (token) {
      void apiToggleOrderPayment(token, orderId)
        .then(({ order }) => {
          setState((prev) => ({
            ...prev,
            orders: prev.orders.map((o) => (o.id === orderId ? order : o)),
          }));
        })
        .catch((err) => {
          notify('error', err instanceof Error ? err.message : 'Gagal mengubah status pembayaran.');
        });
    }
    notify('info', 'Status pembayaran pesanan diperbarui.');
  };

  const handleUpdateService = (serviceId: string, price: number, estimatedHours: number) => {
    setState((prev) => ({
      ...prev,
      services: prev.services.map((s) =>
        s.id === serviceId ? { ...s, price, estimatedHours } : s
      ),
    }));
    const token = tokenRef.current;
    if (token) {
      void apiUpdateService(token, serviceId, price, estimatedHours)
        .then(({ service }) => {
          setState((prev) => ({
            ...prev,
            services: prev.services.map((s) => (s.id === serviceId ? service : s)),
          }));
        })
        .catch((err) => {
          notify('error', err instanceof Error ? err.message : 'Gagal memperbarui tarif layanan.');
        });
    }
  };

  const handleReviewShipment = (shipmentId: string, decision: 'Disetujui' | 'Ditolak') => {
    const target = state.shipments.find((s) => s.id === shipmentId);
    if (!target || target.status !== 'Menunggu') return;

    const token = tokenRef.current;
    if (token) {
      void apiReviewShipment(token, shipmentId, decision)
        .then(({ shipment, material }) => {
          setState((prev) => {
            const updatedShipments = prev.shipments.map((s) =>
              s.id === shipmentId ? shipment : s
            );
            let updatedMaterials = prev.materials;
            if (material) {
              const exists = prev.materials.some((m) => m.id === material.id);
              updatedMaterials = exists
                ? prev.materials.map((m) => (m.id === material.id ? material : m))
                : [...prev.materials, material];
            }
            return {
              ...prev,
              shipments: updatedShipments,
              materials: updatedMaterials,
            };
          });
          notify(
            decision === 'Disetujui' ? 'success' : 'info',
            decision === 'Disetujui'
              ? `Batch ${target.batchNumber} disetujui & stok bertambah +${target.quantity} ${target.unit}.`
              : `Batch ${target.batchNumber} ditolak.`
          );
        })
        .catch((err) => {
          notify('error', err instanceof Error ? err.message : 'Gagal memverifikasi pengiriman.');
        });
    }
  };

  const handleToggleUserActive = (userId: string) => {
    if (userId === currentUser?.id) {
      notify('error', 'Anda tidak dapat menonaktifkan akun yang sedang digunakan.');
      return;
    }
    const token = tokenRef.current;
    if (token) {
      void apiToggleUserActive(token, userId)
        .then(({ user }) => {
          setState((prev) => ({
            ...prev,
            users: prev.users.map((u) => (u.id === userId ? user : u)),
          }));
          notify('info', 'Status aktif pengguna diperbarui.');
        })
        .catch((err) => {
          notify('error', err instanceof Error ? err.message : 'Gagal mengubah status pengguna.');
        });
    }
  };

  const handleAddUser = (payload: {
    name: string;
    username: string;
    password: string;
    role: UserRole;
    phone: string;
    email: string;
  }) => {
    const token = tokenRef.current;
    if (!token) return;
    void apiCreateUserByAdmin(token, payload)
      .then(({ user }) => {
        setState((prev) => ({
          ...prev,
          users: [...prev.users, user],
        }));
        notify('success', `Pengguna "${user.name}" berhasil ditambahkan ke database.`);
      })
      .catch((err) => {
        notify('error', err instanceof Error ? err.message : 'Gagal menambah pengguna.');
      });
  };

  // Owner actions
  const handleUpdateCosts = (patch: Partial<AppState['costs']>) => {
    setState((prev) => ({ ...prev, costs: { ...prev.costs, ...patch } }));
    const token = tokenRef.current;
    if (token) {
      void apiUpdateCosts(token, patch).catch((err) => {
        notify('error', err instanceof Error ? err.message : 'Gagal menyimpan biaya.');
      });
    }
  };

  const handleUpdateCapacity = (patch: Partial<AppState['capacity']>) => {
    setState((prev) => ({ ...prev, capacity: { ...prev.capacity, ...patch } }));
    const token = tokenRef.current;
    if (token) {
      void apiUpdateCapacity(token, patch).catch((err) => {
        notify('error', err instanceof Error ? err.message : 'Gagal menyimpan kapasitas.');
      });
    }
  };

  const handleAddEmployee = (emp: Omit<Employee, 'id'>) => {
    const token = tokenRef.current;
    if (!token) return;
    void apiAddEmployee(token, emp)
      .then(({ employee }) => {
        setState((prev) => ({
          ...prev,
          employees: [...prev.employees, employee],
        }));
      })
      .catch((err) => {
        notify('error', err instanceof Error ? err.message : 'Gagal menambah karyawan.');
      });
  };

  const handleToggleEmployeeStatus = (id: string) => {
    const token = tokenRef.current;
    if (!token) return;
    void apiToggleEmployeeStatus(token, id)
      .then(({ employee }) => {
        setState((prev) => ({
          ...prev,
          employees: prev.employees.map((e) => (e.id === id ? employee : e)),
        }));
        notify('info', 'Status karyawan diperbarui.');
      })
      .catch((err) => {
        notify('error', err instanceof Error ? err.message : 'Gagal mengubah status karyawan.');
      });
  };

  const handleChangeEmployeeShift = (id: string, shift: Employee['shift']) => {
    const token = tokenRef.current;
    if (!token) return;
    void apiChangeEmployeeShift(token, id, shift)
      .then(({ employee }) => {
        setState((prev) => ({
          ...prev,
          employees: prev.employees.map((e) => (e.id === id ? employee : e)),
        }));
        notify('success', 'Jadwal shift karyawan diperbarui.');
      })
      .catch((err) => {
        notify('error', err instanceof Error ? err.message : 'Gagal mengubah shift karyawan.');
      });
  };

  const handleUpdateSettings = (patch: Partial<AppState['settings']>) => {
    setState((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } }));
    const token = tokenRef.current;
    if (token) {
      void apiUpdateSettings(token, patch).catch((err) => {
        notify('error', err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.');
      });
    }
  };

  const handleResetDemoData = () => {
    const token = tokenRef.current;
    if (!token) return;
    void apiResetDatabase(token)
      .then(({ workspace }) => {
        setState(workspace);
        notify('success', 'Data database dikembalikan ke kondisi awal.');
      })
      .catch((err) => {
        notify('error', err instanceof Error ? err.message : 'Gagal mereset database.');
      });
  };

  // Compute role-specific navbar items
  const activeRole: UserRole = currentUser?.role ?? 'pembeli';
  const effectiveMode: OwnerWorkspaceMode = activeRole === 'owner' ? ownerScope : activeRole;

  const navItems: { id: string; label: string; active: boolean; onClick: () => void }[] = (() => {
    if (effectiveMode === 'pembeli') {
      return [
        { id: 'layanan', label: 'Layanan', active: pembeliTab === 'layanan', onClick: () => setPembeliTab('layanan') },
        { id: 'pesan', label: 'Buat Pesanan', active: pembeliTab === 'pesan', onClick: () => setPembeliTab('pesan') },
        { id: 'lacak', label: 'Waktu Tunggu', active: pembeliTab === 'lacak', onClick: () => setPembeliTab('lacak') },
        { id: 'pembayaran', label: 'Pembayaran', active: pembeliTab === 'pembayaran', onClick: () => setPembeliTab('pembayaran') },
        { id: 'riwayat', label: 'Riwayat', active: pembeliTab === 'riwayat', onClick: () => setPembeliTab('riwayat') },
      ];
    }
    if (effectiveMode === 'supplier') {
      return [
        { id: 'input', label: 'Input Bahan', active: supplierTab === 'input', onClick: () => setSupplierTab('input') },
        { id: 'riwayat', label: 'Riwayat Pengiriman', active: supplierTab === 'riwayat', onClick: () => setSupplierTab('riwayat') },
      ];
    }
    if (effectiveMode === 'admin') {
      return [
        { id: 'ringkasan', label: 'Ringkasan', active: adminTab === 'ringkasan', onClick: () => setAdminTab('ringkasan') },
        { id: 'pesanan', label: 'Pesanan', active: adminTab === 'pesanan', onClick: () => setAdminTab('pesanan') },
        { id: 'harga', label: 'Harga', active: adminTab === 'harga', onClick: () => setAdminTab('harga') },
        { id: 'bahan', label: 'Bahan & Stok', active: adminTab === 'bahan', onClick: () => setAdminTab('bahan') },
        { id: 'pengguna', label: 'Pengguna', active: adminTab === 'pengguna', onClick: () => setAdminTab('pengguna') },
        { id: 'laporan', label: 'Laporan', active: adminTab === 'laporan', onClick: () => setAdminTab('laporan') },
      ];
    }
    return [
      { id: 'eksekutif', label: 'Eksekutif', active: ownerTab === 'eksekutif', onClick: () => setOwnerTab('eksekutif') },
      { id: 'keuntungan', label: 'Keuntungan & BEP', active: ownerTab === 'keuntungan', onClick: () => setOwnerTab('keuntungan') },
      { id: 'operasional', label: 'Teknik Industri', active: ownerTab === 'operasional', onClick: () => setOwnerTab('operasional') },
      { id: 'rekomendasi', label: 'Rekomendasi', active: ownerTab === 'rekomendasi', onClick: () => setOwnerTab('rekomendasi') },
      { id: 'karyawan', label: 'Karyawan', active: ownerTab === 'karyawan', onClick: () => setOwnerTab('karyawan') },
      { id: 'pengaturan', label: 'Pengaturan', active: ownerTab === 'pengaturan', onClick: () => setOwnerTab('pengaturan') },
    ];
  })();

  const activeTabKey =
    effectiveMode === 'pembeli'
      ? `pembeli-${pembeliTab}`
      : effectiveMode === 'supplier'
        ? `supplier-${supplierTab}`
        : effectiveMode === 'admin'
          ? `admin-${adminTab}`
          : `owner-${ownerTab}`;

  return (
    <>
      {screen === 'landing' && (
        <motion.div
          key="screen-landing"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        >
          <LandingPage
            services={state.services}
            settings={state.settings}
            darkMode={darkMode}
            onToggleDarkMode={() => setDarkMode((d) => !d)}
            onGoToLogin={() => setScreen('auth')}
          />
        </motion.div>
      )}

      {screen === 'auth' && (
        <motion.div
          key="screen-auth"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        >
          <AuthPage
            darkMode={darkMode}
            dbInfo={dbInfo}
            onToggleDarkMode={() => setDarkMode((d) => !d)}
            onBackToLanding={() => setScreen('landing')}
            onPasswordLogin={handlePasswordLogin}
            onRegister={handleSelfRegister}
            onNotify={notify}
          />
        </motion.div>
      )}

      {screen === 'dashboard' && currentUser && (
        <motion.div
          key="screen-dashboard"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="bg-grade-app min-h-screen text-slate-900 dark:text-slate-100"
        >
          <header className="no-print sticky top-0 z-40 border-b border-slate-200/75 bg-white/85 backdrop-blur-xl dark:border-slate-800/75 dark:bg-[#070d1b]/85">
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
              <div className="flex items-center gap-4">
                <span className="font-display bg-gradient-to-r from-sky-600 to-indigo-600 bg-clip-text text-lg font-bold text-transparent whitespace-nowrap shrink-0 dark:from-sky-400 dark:to-cyan-300">
                  {state.settings.storeName}
                </span>

                <nav aria-label="Menu peran" className="hidden items-center gap-1 lg:flex">
                  {navItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={item.onClick}
                      className={`relative z-10 rounded-xl px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                        item.active
                          ? 'font-semibold text-sky-700 dark:text-sky-300'
                          : 'text-slate-600 hover:bg-slate-100/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white'
                      }`}
                    >
                      {item.active && (
                        <motion.span
                          layoutId="nav-active-pill"
                          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                          className="absolute inset-0 -z-10 rounded-xl bg-gradient-to-r from-sky-50 to-indigo-50 ring-1 ring-sky-200/60 dark:from-sky-950/80 dark:to-indigo-950/70 dark:ring-sky-800/60"
                        />
                      )}
                      {item.label}
                    </button>
                  ))}
                </nav>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <div className="hidden text-right sm:block">
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    {currentUser.name}
                  </p>
                  <p className="text-[11px] font-medium text-sky-600 dark:text-sky-400">
                    Peran: {ROLE_LABELS[currentUser.role]}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setDarkMode((d) => !d)}
                  aria-label={darkMode ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
                  className="rounded-xl border border-slate-200/90 bg-white/90 p-2 text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {darkMode ? (
                    <Sun className="h-4 w-4 text-amber-400" />
                  ) : (
                    <Moon className="h-4 w-4" />
                  )}
                </button>

                <motion.button
                  type="button"
                  onClick={handleLogout}
                  whileTap={{ scale: 0.97 }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/90 px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 whitespace-nowrap dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-rose-800 dark:hover:bg-rose-950/50 dark:hover:text-rose-300"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Logout
                </motion.button>

                <button
                  type="button"
                  onClick={() => setMobileMenuOpen((o) => !o)}
                  aria-label="Buka menu navigasi"
                  className="rounded-xl border border-slate-200 p-2 lg:hidden dark:border-slate-800"
                >
                  {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <AnimatePresence>
              {mobileMenuOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18 }}
                  className="border-t border-slate-200 bg-white/95 px-4 py-3 lg:hidden dark:border-slate-800 dark:bg-slate-950/95"
                >
                  <p className="mb-2 text-xs text-slate-500">
                    {currentUser.name} · {ROLE_LABELS[currentUser.role]}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {navItems.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          item.onClick();
                          setMobileMenuOpen(false);
                        }}
                        className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
                          item.active
                            ? 'bg-gradient-to-r from-sky-600 to-indigo-600 text-white'
                            : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </header>

          <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
            {currentUser.role === 'owner' && (
              <div className="no-print surface-card mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 px-4 py-2.5 dark:border-slate-800/80">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Akses Penuh Owner — Pilih Area Menu:
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'owner', label: 'Analisis Owner' },
                      { id: 'admin', label: 'Menu Admin' },
                      { id: 'pembeli', label: 'Menu Pembeli' },
                      { id: 'supplier', label: 'Menu Supplier' },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setOwnerScope(mode.id)}
                      className={`relative z-10 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        ownerScope === mode.id
                          ? 'text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {ownerScope === mode.id && (
                        <motion.span
                          layoutId="owner-scope-pill"
                          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                          className="absolute inset-0 -z-10 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 shadow-sm"
                        />
                      )}
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeTabKey}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              >
                {effectiveMode === 'pembeli' && (
                  <PembeliView
                    currentUser={currentUser}
                    services={state.services}
                    orders={state.orders}
                    settings={state.settings}
                    activeTab={pembeliTab}
                    onChangeTab={setPembeliTab}
                    onCreateOrder={handleCreateOrder}
                    onPayOrder={handlePayOrder}
                    onNotify={notify}
                  />
                )}

                {effectiveMode === 'supplier' && (
                  <SupplierView
                    currentUser={currentUser}
                    materials={state.materials}
                    shipments={state.shipments}
                    activeTab={supplierTab}
                    onChangeTab={setSupplierTab}
                    onSubmitShipment={handleSubmitShipment}
                    onNotify={notify}
                  />
                )}

                {effectiveMode === 'admin' &&
                  (currentUser.role === 'admin' || currentUser.role === 'owner') && (
                    <AdminView
                      state={state}
                      activeTab={adminTab}
                      onUpdateOrderStatus={handleUpdateOrderStatus}
                      onToggleOrderPayment={handleToggleOrderPayment}
                      onUpdateService={handleUpdateService}
                      onReviewShipment={handleReviewShipment}
                      onToggleUserActive={handleToggleUserActive}
                      onAddUser={handleAddUser}
                      onNotify={notify}
                    />
                  )}

                {effectiveMode === 'owner' && currentUser.role === 'owner' && (
                  <OwnerView
                    state={state}
                    darkMode={darkMode}
                    activeTab={ownerTab}
                    onUpdateCosts={handleUpdateCosts}
                    onUpdateCapacity={handleUpdateCapacity}
                    onAddEmployee={handleAddEmployee}
                    onToggleEmployeeStatus={handleToggleEmployeeStatus}
                    onChangeEmployeeShift={handleChangeEmployeeShift}
                    onUpdateSettings={handleUpdateSettings}
                    onResetDemoData={handleResetDemoData}
                    dbInfo={dbInfo}
                    onRefreshWorkspace={refreshWorkspace}
                    onNotify={notify}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </main>
        </motion.div>
      )}

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        <AppContent />
      </ErrorBoundary>
    </MotionConfig>
  );
}
