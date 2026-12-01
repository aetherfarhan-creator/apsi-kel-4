import type {
  AppState,
  Employee,
  MaterialItem,
  Order,
  OrderStatus,
  PaymentMethod,
  ServiceItem,
  SupplierShipment,
  SystemSettings,
  User,
  UserRole,
} from '../types/laundry';

export interface DbInfo {
  mode: 'mysql' | 'local-json';
  mysql: {
    host: string;
    port: number;
    database: string;
  };
}

async function apiRequest<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(url, { ...options, headers });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Permintaan gagal (${res.status}).`);
  }
  return data;
}

export function fetchPublicCatalog() {
  return apiRequest<{
    services: ServiceItem[];
    settings: SystemSettings;
    dbInfo: DbInfo;
  }>('/api/catalog');
}

export function loginWithPassword(payload: {
  role: UserRole;
  identifier: string;
  password: string;
}) {
  return apiRequest<{
    user: User;
    token: string;
    workspace: AppState;
    dbInfo: DbInfo;
  }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function registerAccount(payload: {
  name: string;
  username: string;
  password: string;
  role: 'pembeli' | 'supplier';
  phone: string;
  email: string;
  address?: string;
  companyName?: string;
}) {
  return apiRequest<{
    user: User;
    token: string;
    workspace: AppState;
    dbInfo: DbInfo;
  }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchWorkspace(token: string) {
  return apiRequest<{ workspace: AppState; dbInfo: DbInfo }>('/api/workspace', {}, token);
}

export function apiCreateOrder(
  token: string,
  payload: {
    serviceId: string;
    quantity: number;
    pickupDelivery: boolean;
    notes: string;
    paymentMethod: PaymentMethod;
  }
) {
  return apiRequest<{ order: Order }>(
    '/api/orders',
    { method: 'POST', body: JSON.stringify(payload) },
    token
  );
}

export function apiUpdateOrderPaymentMethod(
  token: string,
  orderId: string,
  paymentMethod: PaymentMethod
) {
  return apiRequest<{ order: Order }>(
    `/api/orders/${encodeURIComponent(orderId)}/payment-method`,
    { method: 'PATCH', body: JSON.stringify({ paymentMethod }) },
    token
  );
}

export function apiUpdateOrderStatus(token: string, orderId: string, status: OrderStatus) {
  return apiRequest<{ order: Order }>(
    `/api/orders/${encodeURIComponent(orderId)}/status`,
    { method: 'PATCH', body: JSON.stringify({ status }) },
    token
  );
}

export function apiToggleOrderPayment(token: string, orderId: string) {
  return apiRequest<{ order: Order }>(
    `/api/orders/${encodeURIComponent(orderId)}/payment-toggle`,
    { method: 'PATCH' },
    token
  );
}

export function apiUpdateService(
  token: string,
  serviceId: string,
  price: number,
  estimatedHours: number
) {
  return apiRequest<{ service: ServiceItem }>(
    `/api/services/${encodeURIComponent(serviceId)}`,
    { method: 'PATCH', body: JSON.stringify({ price, estimatedHours }) },
    token
  );
}

export function apiCreateShipment(
  token: string,
  payload: {
    materialName: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    deliveryDate: string;
    batchNumber: string;
    notes: string;
  }
) {
  return apiRequest<{ shipment: SupplierShipment }>(
    '/api/shipments',
    { method: 'POST', body: JSON.stringify(payload) },
    token
  );
}

export function apiReviewShipment(
  token: string,
  shipmentId: string,
  decision: 'Disetujui' | 'Ditolak'
) {
  return apiRequest<{ shipment: SupplierShipment; material?: MaterialItem }>(
    `/api/shipments/${encodeURIComponent(shipmentId)}/review`,
    { method: 'PATCH', body: JSON.stringify({ decision }) },
    token
  );
}

export function apiCreateUserByAdmin(
  token: string,
  payload: {
    name: string;
    username: string;
    password: string;
    role: UserRole;
    phone: string;
    email: string;
  }
) {
  return apiRequest<{ user: User }>(
    '/api/users',
    { method: 'POST', body: JSON.stringify(payload) },
    token
  );
}

export function apiToggleUserActive(token: string, userId: string) {
  return apiRequest<{ user: User }>(
    `/api/users/${encodeURIComponent(userId)}/toggle-active`,
    { method: 'PATCH' },
    token
  );
}

export function apiUpdateCosts(token: string, patch: Partial<AppState['costs']>) {
  return apiRequest<{ costs: AppState['costs'] }>(
    '/api/configs/costs',
    { method: 'PATCH', body: JSON.stringify(patch) },
    token
  );
}

export function apiUpdateCapacity(token: string, patch: Partial<AppState['capacity']>) {
  return apiRequest<{ capacity: AppState['capacity'] }>(
    '/api/configs/capacity',
    { method: 'PATCH', body: JSON.stringify(patch) },
    token
  );
}

export function apiUpdateSettings(token: string, patch: Partial<AppState['settings']>) {
  return apiRequest<{ settings: AppState['settings'] }>(
    '/api/configs/settings',
    { method: 'PATCH', body: JSON.stringify(patch) },
    token
  );
}

export function apiAddEmployee(token: string, emp: Omit<Employee, 'id'>) {
  return apiRequest<{ employee: Employee }>(
    '/api/employees',
    { method: 'POST', body: JSON.stringify(emp) },
    token
  );
}

export function apiToggleEmployeeStatus(token: string, id: string) {
  return apiRequest<{ employee: Employee }>(
    `/api/employees/${encodeURIComponent(id)}/toggle-status`,
    { method: 'PATCH' },
    token
  );
}

export function apiChangeEmployeeShift(
  token: string,
  id: string,
  shift: Employee['shift']
) {
  return apiRequest<{ employee: Employee }>(
    `/api/employees/${encodeURIComponent(id)}/shift`,
    { method: 'PATCH', body: JSON.stringify({ shift }) },
    token
  );
}

export function apiResetDatabase(token: string) {
  return apiRequest<{ workspace: AppState }>(
    '/api/reset',
    { method: 'POST' },
    token
  );
}
