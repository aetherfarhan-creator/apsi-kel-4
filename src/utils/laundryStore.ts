import type { Order } from '../types/laundry';

export const THEME_KEY = 'hura_hura_laundry_theme_v1';

export function exportOrdersToCsv(orders: Order[]): string {
  const header = [
    'No Invoice',
    'Tanggal Masuk',
    'Pelanggan',
    'Layanan',
    'Jumlah',
    'Satuan',
    'Antar Jemput',
    'Total (Rp)',
    'Status Pesanan',
    'Metode Bayar',
    'Status Bayar',
    'Estimasi Selesai',
  ];

  const escapeCsv = (val: string | number | boolean): string => {
    const str = String(val).replace(/"/g, '""');
    return `"${str}"`;
  };

  const rows = orders.map((o) =>
    [
      o.invoiceNumber,
      new Date(o.createdAt).toLocaleString('id-ID'),
      o.customerName,
      o.serviceName,
      o.quantity,
      o.unit,
      o.pickupDelivery ? 'Ya' : 'Tidak',
      o.totalPrice,
      o.status,
      o.paymentMethod,
      o.paymentStatus,
      new Date(o.estimatedDoneAt).toLocaleString('id-ID'),
    ]
      .map(escapeCsv)
      .join(',')
  );

  return [header.map(escapeCsv).join(','), ...rows].join('\n');
}
