import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, GitBranch, X } from 'lucide-react';

interface DiagramItem {
  id: 'dfd-0' | 'dfd-1' | 'erd';
  heading: string;
  buttonLabel: string;
  imgSrc: string;
  downloadName: string;
  alt: string;
  note?: React.ReactNode;
}

const DIAGRAMS: DiagramItem[] = [
  {
    id: 'dfd-0',
    heading: '1. DFD Level 0 (Context Diagram)',
    buttonLabel: 'Unduh DFD Level 0',
    imgSrc: '/src/assets/images/dfd_level_0_final_1795960034516.jpg',
    downloadName: 'dfd-level-0-hura-hura-laundry.jpg',
    alt: 'DFD Level 0 Context Diagram Hura Hura Laundry',
  },
  {
    id: 'dfd-1',
    heading: '2. DFD Level 1 (Seimbang dengan Level 0, Label Lengkap & D1–D8 Berurutan)',
    buttonLabel: 'Unduh DFD Level 1',
    imgSrc: '/src/assets/images/dfd_level_1_powerdesigner.png',
    downloadName: 'dfd-level-1-hura-hura-laundry.png',
    alt: 'DFD Level 1 Hura Hura Laundry',
    note: (
      <>
        Catatan PowerDesigner: Setiap aliran masuk dan keluar telah dipisah dengan panah satu arah
        berlabel agar <strong>balanced</strong> dengan DFD Level 0, dan Data Store tersusun urut{' '}
        <strong>D1 (users)</strong> hingga <strong>D8 (app_configs)</strong>.
      </>
    ),
  },
  {
    id: 'erd',
    heading: '3. ERD / Physical Data Model (8 Tabel MySQL `laundry_hura`)',
    buttonLabel: 'Unduh ERD',
    imgSrc: '/src/assets/images/erd_laundry_hura.png',
    downloadName: 'erd-hura-hura-laundry.png',
    alt: 'ERD Physical Data Model Database MySQL Hura Hura Laundry',
    note: (
      <>
        Relasi utama (1 ke 0..N): <strong>users → orders</strong> (<code>customer_id</code>),{' '}
        <strong>services → orders</strong> (<code>service_id</code>),{' '}
        <strong>users → materials</strong> (<code>supplier_id</code>),{' '}
        <strong>users → shipments</strong> (<code>supplier_id</code>), dan{' '}
        <strong>materials → shipments</strong> (<code>material_id</code> opsional).
      </>
    ),
  },
];

async function imageUrlToPngBlob(url: string): Promise<Blob> {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error('Gagal memuat gambar');
  const rawBlob = await res.blob();
  if (rawBlob.type === 'image/png') return rawBlob;

  const img = new Image();
  const objectUrl = URL.createObjectURL(rawBlob);
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Gagal memproses gambar'));
      img.src = objectUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas tidak tersedia');
    ctx.drawImage(img, 0, 0);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Konversi PNG gagal'));
      }, 'image/png');
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function DfdGalleryModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ id: string; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleDownload = async (item: DiagramItem) => {
    setBusyId(item.id);
    setFeedback(null);
    try {
      const apiUrl = `/api/diagrams/${item.id}`;
      let res = await fetch(apiUrl, { cache: 'no-store' });
      if (!res.ok) {
        res = await fetch(item.imgSrc, { cache: 'no-store' });
      }
      if (!res.ok) throw new Error('File tidak ditemukan');
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = item.downloadName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
      setFeedback({
        id: item.id,
        text: 'Perintah unduh dikirim. Jika browser preview memblokir unduhan otomatis, gunakan tombol "Salin Gambar" atau klik kanan gambar → Simpan gambar.',
      });
    } catch {
      setFeedback({
        id: item.id,
        text: 'Gagal mengunduh otomatis. Gunakan tombol "Salin Gambar" lalu tempel (Ctrl+V) di Word/Paint, atau klik kanan gambar → Simpan gambar.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyImage = async (item: DiagramItem) => {
    setBusyId(`copy-${item.id}`);
    setFeedback(null);
    try {
      if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
        throw new Error('Clipboard gambar tidak didukung browser');
      }
      const pngBlob = await imageUrlToPngBlob(item.imgSrc);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
      setCopiedId(item.id);
      setFeedback({
        id: item.id,
        text: 'Gambar berhasil disalin! Tekan Ctrl+V di Word, PowerPoint, Paint, atau WhatsApp.',
      });
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === item.id ? null : prev));
      }, 3000);
    } catch {
      setFeedback({
        id: item.id,
        text: 'Browser memblokir salin otomatis. Silakan klik kanan langsung pada gambar → "Copy image" atau "Save image as".',
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="dfd-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl sm:p-8 dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-sky-100 text-sky-600 dark:bg-sky-950 dark:text-sky-400">
              <GitBranch className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="dfd-modal-title"
                className="font-heading text-xl font-bold text-slate-900 dark:text-white"
              >
                Diagram DFD &amp; ERD Hura Hura Laundry (Siap Salin ke PowerDesigner)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                DFD Level 0, DFD Level 1 &amp; ERD (Physical Data Model) sesuai skema MySQL Laragon
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup galeri DFD"
            className="rounded-xl border border-slate-200 p-2 text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          Tips: Jika unduhan file diblokir oleh jendela preview AI Studio, klik{' '}
          <strong>Salin Gambar</strong> lalu tempel (<code>Ctrl+V</code>) di Word/Paint, atau{' '}
          <strong>klik kanan langsung pada gambar → Save image as</strong>.
        </div>

        <div className="mt-6 space-y-8">
          {DIAGRAMS.map((item) => (
            <div
              key={item.id}
              className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-heading text-base font-bold text-slate-900 dark:text-white">
                  {item.heading}
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyImage(item)}
                    disabled={busyId === `copy-${item.id}`}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {copiedId === item.id ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedId === item.id ? 'Tersalin!' : 'Salin Gambar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownload(item)}
                    disabled={busyId === item.id}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-700 disabled:opacity-60"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {busyId === item.id ? 'Mengunduh...' : item.buttonLabel}
                  </button>
                </div>
              </div>

              {feedback?.id === item.id && (
                <p className="mb-3 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800 dark:border-sky-900 dark:bg-sky-950/60 dark:text-sky-200">
                  {feedback.text}
                </p>
              )}

              <img
                src={item.imgSrc}
                alt={item.alt}
                className="w-full rounded-xl border border-slate-200 bg-white dark:border-slate-800"
              />

              {item.note && (
                <p className="mt-3 text-xs text-slate-600 dark:text-slate-300">{item.note}</p>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
