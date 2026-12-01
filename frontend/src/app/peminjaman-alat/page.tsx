'use client';

import React, { useState, useEffect, useCallback } from 'react';
import AdminLayout from '@/components/layout/AdminLayout';
import {
  StatCard,
  DataTable,
  Column,
  StatusBadge,
  SearchBox,
  FilterDropdown,
  CustomButton,
  CustomModal,
  CustomDatePicker,
  TableSkeleton,
} from '@/components/common';
import {
  Plus,
  Eye,
  Package,
  Clock,
  AlertTriangle,
  RotateCcw,
  Trash2,
  Edit,
  CheckCircle,
  Wrench,
  XCircle,
} from 'lucide-react';
import { EquipmentLoan, Equipment } from '@/types';
import { formatDateID } from '@/utils/formatters';
import {
  LOAN_PERIOD_OPTIONS,
  getLoanPeriodBounds,
  matchesLoanPeriod,
  matchesLoanSearch,
} from '@/utils/loan-filters';
import { toast } from 'sonner';
import { loanService, activityService } from '@/services';
import { getStoredUser } from '@/utils/session';

// ─── Type Extensions ─────────────────────────────────────────────────────────
interface EquipmentWithStock extends Equipment {
  total: number;
  borrowed: number;
  broken: number;
  available: number;
}

interface LoanWithOverdue extends EquipmentLoan {
  overdueDays?: number;
}

// ─── Tab Definition ───────────────────────────────────────────────────────────
type Tab = 'inventaris' | 'peminjaman';

const TABS: { id: Tab; label: string; icon: React.ElementType }[] = [
  { id: 'inventaris', label: 'Inventaris Alat', icon: Package },
  { id: 'peminjaman', label: 'Peminjaman Aktif & Terlambat', icon: Clock },
];

const CONDITION_LABELS: Record<string, string> = {
  BAIK: 'Baik',
  RUSAK_RINGAN: 'Rusak',
  RUSAK_BERAT: 'Rusak',
  HILANG: 'Hilang',
};

const RETURN_CONDITION_OPTIONS = [
  { value: 'BAIK', label: 'Baik' },
  { value: 'RUSAK_RINGAN', label: 'Rusak' },
  { value: 'HILANG', label: 'Hilang' },
];

const EQUIPMENT_CONDITION_FILTER_OPTIONS = [
  { value: 'BAIK', label: 'Baik' },
  { value: 'RUSAK', label: 'Rusak' },
  { value: 'HILANG', label: 'Hilang' },
];

const EQUIPMENT_USAGE_FILTER_OPTIONS = [
  { value: 'TERSEDIA', label: 'Tersedia' },
  { value: 'SEBAGIAN_DIGUNAKAN', label: 'Sebagian Digunakan' },
  { value: 'SEDANG_DIGUNAKAN', label: 'Sedang Digunakan' },
  { value: 'RUSAK_TIDAK_TERSEDIA', label: 'Rusak / Tidak Tersedia' },
  { value: 'NONAKTIF', label: 'Nonaktif' },
];

function getEquipmentUsageStatus(item: EquipmentWithStock) {
  if (item.available > 0 && item.borrowed === 0) return 'TERSEDIA';
  if (item.borrowed > 0 && item.available > 0) return 'SEBAGIAN_DIGUNAKAN';
  if (item.borrowed > 0 && item.available === 0) return 'SEDANG_DIGUNAKAN';
  if (item.broken > 0 && item.available === 0) return 'RUSAK_TIDAK_TERSEDIA';
  return 'NONAKTIF';
}

const labelCls = 'block text-[12px] font-[600] leading-[16px] text-[#334155] mb-1.5';
const inputCls =
  'w-full h-[36px] bg-white border border-[#E2E8F0] focus:border-[#0D9488] rounded-[8px] px-3.5 text-[12px] text-[#334155] placeholder:text-[#CBD5E1] shadow-[0_1px_2px_rgba(0,0,0,0.05)] focus:outline-none transition-all';
const textareaCls =
  'w-full min-h-[70px] bg-white border border-[#E2E8F0] focus:border-[#0D9488] rounded-[8px] p-3 text-[12px] text-[#334155] placeholder:text-[#CBD5E1] shadow-[0_1px_2px_rgba(0,0,0,0.05)] focus:outline-none transition-all resize-none';

interface EquipmentFormProps {
  onSubmit: (e: React.FormEvent) => void;
  title: string;
  formData: {
    name: string;
    code: string;
    category: string;
    brand: string;
    serialNumber: string;
    total: number;
    storage: string;
    condition: string;
    description: string;
    status: string;
  };
  setFormData: React.Dispatch<React.SetStateAction<any>>;
  isSubmitting: boolean;
  onCancel: () => void;
}

function EquipmentFormContent({
  onSubmit,
  title,
  formData,
  setFormData,
  isSubmitting,
  onCancel,
}: EquipmentFormProps) {
  return (
    <form onSubmit={onSubmit} className="space-y-5 text-[12px]">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className={labelCls}>Nama Alat *</label>
          <input
            required
            className={inputCls}
            value={formData.name}
            onChange={(e) => setFormData((prev: any) => ({ ...prev, name: e.target.value }))}
            placeholder="Cth: Kamera DSLR Canon"
          />
        </div>
        <div>
          <label className={labelCls}>Kode Inventaris *</label>
          <input
            required
            className={inputCls}
            value={formData.code}
            onChange={(e) => setFormData((prev: any) => ({ ...prev, code: e.target.value }))}
            placeholder="Cth: KAM-001"
          />
        </div>
        <div>
          <label className={labelCls}>Kategori</label>
          <input
            className={inputCls}
            value={formData.category}
            onChange={(e) => setFormData((prev: any) => ({ ...prev, category: e.target.value }))}
            placeholder="Cth: Kamera & Audio"
          />
        </div>
        <div>
          <label className={labelCls}>Merek / Brand</label>
          <input
            className={inputCls}
            value={formData.brand}
            onChange={(e) => setFormData((prev: any) => ({ ...prev, brand: e.target.value }))}
            placeholder="Cth: Canon, Sony, DJI"
          />
        </div>
        <div>
          <label className={labelCls}>Nomor Seri</label>
          <input
            className={inputCls}
            value={formData.serialNumber}
            onChange={(e) => setFormData((prev: any) => ({ ...prev, serialNumber: e.target.value }))}
            placeholder="Opsional"
          />
        </div>
        <div>
          <label className={labelCls}>Total Unit *</label>
          <input
            type="number"
            min={1}
            required
            className={inputCls}
            value={formData.total}
            onChange={(e) => setFormData((prev: any) => ({ ...prev, total: Number(e.target.value) }))}
          />
        </div>
        <div>
          <label className={labelCls}>Lokasi Penyimpanan</label>
          <input
            className={inputCls}
            value={formData.storage}
            onChange={(e) => setFormData((prev: any) => ({ ...prev, storage: e.target.value }))}
            placeholder="Cth: Rak A3, Lemari Studio"
          />
        </div>
        <div>
          <label className={labelCls}>Kondisi</label>
          <FilterDropdown
            value={formData.condition === 'RUSAK_BERAT' ? 'RUSAK_RINGAN' : (formData.condition || 'BAIK')}
            onChange={(val) => setFormData((prev: any) => ({ ...prev, condition: val }))}
            options={RETURN_CONDITION_OPTIONS}
            placeholder="Pilih Kondisi"
            icon={false}
            allowClear={false}
            className="w-full"
          />
        </div>
      </div>
      <div>
        <label className={labelCls}>Deskripsi</label>
        <textarea
          rows={3}
          className={textareaCls}
          value={formData.description}
          onChange={(e) => setFormData((prev: any) => ({ ...prev, description: e.target.value }))}
          placeholder="Keterangan tambahan alat..."
        />
      </div>
      <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 bg-white border border-[#E2E8F0] text-[#64748B] hover:bg-[#F8FAFC] text-[12px] font-semibold rounded-full transition-colors cursor-pointer"
        >
          Batal
        </button>
        <button
          type="submit"
          disabled={isSubmitting}
          className="px-5 py-2 bg-[#003D58] hover:bg-[#002F44] active:bg-[#00263A] text-white text-[12px] font-semibold rounded-full shadow-xs shadow-[#003D58]/25 transition-all cursor-pointer"
        >
          {isSubmitting ? 'Menyimpan...' : title}
        </button>
      </div>
    </form>
  );
}

// ─── Main Component ──────────────────────────────────────────────────────────
export default function PeminjamanAlatPage() {
  const user = getStoredUser();
  const role = user?.role ?? 'USER';
  const isAdmin = role === 'ADMIN' || role === 'SUPER_ADMIN';

  const [activeTab, setActiveTab] = useState<Tab>('inventaris');
  const [loading, setLoading] = useState(true);

  // Inventaris state
  const [equipment, setEquipment] = useState<EquipmentWithStock[]>([]);
  const [eqSearch, setEqSearch] = useState('');
  const [eqCategoryFilter, setEqCategoryFilter] = useState('');
  const [eqConditionFilter, setEqConditionFilter] = useState('');
  const [eqUsageFilter, setEqUsageFilter] = useState('');
  const [isEqCreateOpen, setIsEqCreateOpen] = useState(false);
  const [isEqEditOpen, setIsEqEditOpen] = useState(false);
  const [isEqDeleteOpen, setIsEqDeleteOpen] = useState(false);
  const [isUsageModalOpen, setIsUsageModalOpen] = useState(false);
  const [selectedEquipment, setSelectedEquipment] = useState<EquipmentWithStock | null>(null);
  const [eqForm, setEqForm] = useState({
    name: '', code: '', category: 'Kamera & Audio', brand: '', serialNumber: '',
    total: 1, storage: '', condition: 'BAIK', description: '', status: 'AKTIF',
  });

  // Peminjaman state
  const [loans, setLoans] = useState<LoanWithOverdue[]>([]);
  const [loanSearch, setLoanSearch] = useState('');
  const [loanStatusFilter, setLoanStatusFilter] = useState('');
  const [loanPeriodFilter, setLoanPeriodFilter] = useState('');
  const [loanStartDate, setLoanStartDate] = useState('');
  const [loanEndDate, setLoanEndDate] = useState('');
  const [isCreateLoanOpen, setIsCreateLoanOpen] = useState(false);
  const [isReturnOpen, setIsReturnOpen] = useState(false);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [isLoanDeleteOpen, setIsLoanDeleteOpen] = useState(false);
  const [selectedLoan, setSelectedLoan] = useState<LoanWithOverdue | null>(null);

  // Create loan form
  const [borrowerName, setBorrowerName] = useState('');
  const [borrowerPhone, setBorrowerPhone] = useState('');
  const [borrowDate, setBorrowDate] = useState(new Date().toISOString().split('T')[0]);
  const [returnDate, setReturnDate] = useState(new Date().toISOString().split('T')[0]);
  const [purpose, setPurpose] = useState('');
  const [selectedActivityId, setSelectedActivityId] = useState<number | undefined>(undefined);
  const [activitiesList, setActivitiesList] = useState<{ id: number; title: string }[]>([]);
  const [selectedItems, setSelectedItems] = useState<{ equipmentId: number; quantity: number }[]>([]);

  // Return form
  const [returnQuantities, setReturnQuantities] = useState<Record<number, number>>({});
  const [returnConditions, setReturnConditions] = useState<Record<number, string>>({});

  const [isSubmitting, setIsSubmitting] = useState(false);

  // ─── Loaders ────────────────────────────────────────────────────────────────

  const loadEquipment = useCallback(async () => {
    try {
      const data = await loanService.getEquipment({ includeInactive: isAdmin });
      setEquipment(Array.isArray(data) ? data : []);
    } catch {
      toast.error('Gagal memuat data inventaris.');
    }
  }, [isAdmin]);

  const loadLoans = useCallback(async () => {
    try {
      const data = await loanService.getAll();
      const all = Array.isArray(data) ? data : [];
      // Hanya tampilkan peminjaman aktif & terlambat; riwayat peminjaman (SELESAI) otomatis dipindahkan ke modul Riwayat
      setLoans(all.filter((l: any) => l.status !== 'SELESAI'));
    } catch {
      toast.error('Gagal memuat data peminjaman aktif.');
    }
  }, []);

  const loadActivities = useCallback(async () => {
    try {
      const res = await activityService.getAll();
      if (res && Array.isArray(res.items)) {
        setActivitiesList(res.items.map((a) => ({ id: a.id, title: a.title })));
      }
    } catch {
      // optional load
    }
  }, []);

  useEffect(() => {
    const init = async () => {
      setLoading(true);
      await Promise.all([loadEquipment(), loadLoans(), loadActivities()]);
      setLoading(false);
    };
    init();
  }, [loadEquipment, loadLoans, loadActivities]);

  // ─── Helpers ────────────────────────────────────────────────────────────────

  const getEquipmentNames = (loan: EquipmentLoan) => {
    if (loan.items && loan.items.length > 0) {
      return loan.items.map((i) => `${i.equipment?.name ?? 'Alat'} x${i.quantity}`).join(', ');
    }
    return (loan as any).equipmentName ?? '-';
  };

  const uniqueCategories = Array.from(new Set(equipment.map((e) => e.category))).filter(Boolean);

  // ─── Inventaris handlers ─────────────────────────────────────────────────────

  const handleOpenCreateEq = () => {
    setEqForm({ name: '', code: '', category: 'Kamera & Audio', brand: '', serialNumber: '', total: 1, storage: '', condition: 'BAIK', description: '', status: 'AKTIF' });
    setIsEqCreateOpen(true);
  };

  const handleOpenEditEq = (eq: EquipmentWithStock) => {
    setSelectedEquipment(eq);
    setEqForm({
      name: eq.name, code: eq.code, category: eq.category, brand: (eq as any).brand ?? '',
      serialNumber: (eq as any).serialNumber ?? '', total: eq.total, storage: eq.storage ?? '',
      condition: eq.condition ?? 'BAIK', description: eq.description ?? '', status: eq.status ?? 'AKTIF',
    });
    setIsEqEditOpen(true);
  };

  const handleCreateEqSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eqForm.name || !eqForm.code) { toast.error('Nama dan kode alat wajib diisi!'); return; }
    setIsSubmitting(true);
    try {
      await loanService.createEquipment(eqForm as any);
      toast.success(`Alat "${eqForm.name}" berhasil ditambahkan ke inventaris!`);
      setIsEqCreateOpen(false);
      await loadEquipment();
    } catch (err: any) {
      toast.error(err.response?.data?.message ?? 'Gagal menambahkan alat.');
    } finally { setIsSubmitting(false); }
  };

  const handleEditEqSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEquipment) return;
    setIsSubmitting(true);
    try {
      await loanService.updateEquipment(selectedEquipment.id, eqForm as any);
      toast.success('Data inventaris berhasil diperbarui!');
      setIsEqEditOpen(false);
      await loadEquipment();
    } catch (err: any) {
      toast.error(err.response?.data?.message ?? 'Gagal memperbarui inventaris.');
    } finally { setIsSubmitting(false); }
  };

  const handleDeleteEq = async () => {
    if (!selectedEquipment) return;
    setIsSubmitting(true);
    try {
      await loanService.removeEquipment(selectedEquipment.id);
      toast.success(`Alat "${selectedEquipment.name}" dihapus dari inventaris.`);
      setIsEqDeleteOpen(false);
      await loadEquipment();
    } catch (err: any) {
      toast.error(err.response?.data?.message ?? 'Gagal menghapus alat.');
    } finally { setIsSubmitting(false); }
  };

  // ─── Peminjaman handlers ─────────────────────────────────────────────────────

  const handleOpenCreateLoan = () => {
    const u = getStoredUser();
    setBorrowerName(isAdmin ? '' : (u?.fullName ?? ''));
    setBorrowerPhone(isAdmin ? '' : (u?.phone ?? ''));
    setBorrowDate(new Date().toISOString().split('T')[0]);
    setReturnDate(new Date().toISOString().split('T')[0]);
    setPurpose('');
    setSelectedActivityId(undefined);
    setSelectedItems([]);
    setIsCreateLoanOpen(true);
  };

  const handleAddItem = (equipmentId: number) => {
    const existing = selectedItems.find((i) => i.equipmentId === equipmentId);
    const eq = equipment.find((e) => e.id === equipmentId);
    if (!eq) return;
    if (existing) {
      if (existing.quantity >= eq.available) { toast.warning(`Stok ${eq.name} hanya ${eq.available} unit.`); return; }
      setSelectedItems(selectedItems.map((i) => i.equipmentId === equipmentId ? { ...i, quantity: i.quantity + 1 } : i));
    } else {
      if (eq.available < 1) { toast.warning(`Stok ${eq.name} sedang habis.`); return; }
      setSelectedItems([...selectedItems, { equipmentId, quantity: 1 }]);
    }
  };

  const handleRemoveItem = (equipmentId: number) => setSelectedItems(selectedItems.filter((i) => i.equipmentId !== equipmentId));

  const handleUpdateItemQty = (equipmentId: number, qty: number) => {
    const eq = equipment.find((e) => e.id === equipmentId);
    if (!eq) return;
    if (qty > eq.available) { toast.warning(`Stok tersedia hanya ${eq.available}.`); return; }
    if (qty < 1) { handleRemoveItem(equipmentId); return; }
    setSelectedItems(selectedItems.map((i) => i.equipmentId === equipmentId ? { ...i, quantity: qty } : i));
  };

  const handleCreateLoanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!borrowerName || !borrowerPhone || !borrowDate || !returnDate || !purpose) { toast.error('Harap lengkapi semua informasi peminjam!'); return; }
    if (selectedItems.length === 0) { toast.error('Pilih minimal satu peralatan!'); return; }
    if (!/^\d+$/.test(borrowerPhone)) { toast.error('Nomor telepon hanya boleh berisi angka!'); return; }
    if (new Date(returnDate) < new Date(borrowDate)) { toast.error('Tanggal pengembalian tidak boleh lebih kecil dari tanggal pinjam!'); return; }
    setIsSubmitting(true);
    try {
      await loanService.create({
        borrowerName,
        borrowerPhone,
        borrowDate: `${borrowDate}T08:00:00Z`,
        returnDate: `${returnDate}T16:00:00Z`,
        purpose,
        activityId: selectedActivityId || undefined,
        items: selectedItems,
      });
      setIsCreateLoanOpen(false);
      toast.success('Peminjaman inventaris berhasil dicatat!');
      await Promise.all([loadLoans(), loadEquipment()]);
    } catch (err: any) {
      toast.error(err.response?.data?.message ?? 'Gagal menyimpan peminjaman.');
    } finally { setIsSubmitting(false); }
  };

  const handleOpenReturn = (loan: LoanWithOverdue) => {
    setSelectedLoan(loan);
    const initQty: Record<number, number> = {};
    const initCond: Record<number, string> = {};
    loan.items?.forEach((item) => {
      const remaining = item.quantity - item.returnedQuantity;
      initQty[item.id] = remaining;
      initCond[item.id] = 'BAIK';
    });
    setReturnQuantities(initQty);
    setReturnConditions(initCond);
    setIsReturnOpen(true);
  };

  const handleConfirmReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLoan) return;
    const payload = Object.entries(returnQuantities)
      .map(([idStr, qty]) => ({ loanItemId: Number(idStr), returnedQuantity: Number(qty), returnCondition: returnConditions[Number(idStr)] ?? 'BAIK' }))
      .filter((i) => i.returnedQuantity > 0);
    if (payload.length === 0) { toast.warning('Pilih minimal satu alat untuk dikembalikan.'); return; }
    setIsSubmitting(true);
    try {
      await loanService.returnItems(selectedLoan.id, payload);
      setIsReturnOpen(false);
      toast.success('Pengembalian alat berhasil diproses. Peminjaman yang telah selesai otomatis dipindahkan ke Riwayat Peminjaman.');
      await Promise.all([loadLoans(), loadEquipment()]);
    } catch (err: any) {
      toast.error(err.response?.data?.message ?? 'Gagal memproses pengembalian.');
    } finally { setIsSubmitting(false); }
  };

  const handleDeleteLoan = async () => {
    if (!selectedLoan) return;
    setIsSubmitting(true);
    try {
      await loanService.remove(selectedLoan.id);
      setIsLoanDeleteOpen(false);
      toast.success('Catatan peminjaman berhasil dihapus.');
      await Promise.all([loadLoans(), loadEquipment()]);
    } catch {
      toast.error('Gagal menghapus catatan peminjaman.');
    } finally { setIsSubmitting(false); }
  };

  // ─── Derived data ────────────────────────────────────────────────────────────

  const trimmedEqSearch = eqSearch.trim().toLowerCase();
  const hasEqFilter = Boolean(trimmedEqSearch || eqCategoryFilter || eqConditionFilter || eqUsageFilter);
  const filteredEquipment = equipment.filter((eq) => {
    const matchSearch = !trimmedEqSearch || [
      eq.name,
      eq.code,
      eq.category,
      (eq as any).brand,
      (eq as any).serialNumber,
      eq.storage,
    ].some((field) => (field ?? '').toLowerCase().includes(trimmedEqSearch));

    const matchCat = eqCategoryFilter ? eq.category === eqCategoryFilter : true;

    const cond = (eq.condition ?? 'BAIK').toUpperCase();
    const matchCondition = !eqConditionFilter
      ? true
      : eqConditionFilter === 'RUSAK'
        ? cond === 'RUSAK_RINGAN' || cond === 'RUSAK_BERAT'
        : cond === eqConditionFilter;

    const matchUsage = eqUsageFilter
      ? getEquipmentUsageStatus(eq) === eqUsageFilter
      : true;

    return matchSearch && matchCat && matchCondition && matchUsage;
  });

  // Hanya peminjaman aktif & terlambat yang tampil di modul inventaris.
  // Peminjaman yang telah selesai dikembalikan otomatis berpindah ke Riwayat Peminjaman.
  const activeLoans = loans.filter((l) => l.status !== 'SELESAI');
  const periodBounds = getLoanPeriodBounds(loanPeriodFilter, loanStartDate, loanEndDate);
  const hasLoanFilter = Boolean(loanSearch.trim() || loanStatusFilter || loanPeriodFilter || loanStartDate || loanEndDate);

  const filteredLoans = activeLoans.filter((l) => {
    const matchSearch = matchesLoanSearch(l, loanSearch);
    const matchStatus = loanStatusFilter ? l.status === loanStatusFilter : true;
    const matchPeriod = matchesLoanPeriod(l, periodBounds);
    return matchSearch && matchStatus && matchPeriod;
  });


  // Summary stats
  const totalEq = equipment.reduce((s, e) => s + e.total, 0);
  const availableEq = equipment.reduce((s, e) => s + e.available, 0);
  const borrowedEq = equipment.reduce((s, e) => s + e.borrowed, 0);
  const brokenEq = equipment.reduce((s, e) => s + e.broken, 0);
  const overdueCount = loans.filter((l) => l.status === 'TERLAMBAT').length;

  // ─── Column definitions ──────────────────────────────────────────────────────

  const eqColumns: Column<EquipmentWithStock>[] = [
    {
      key: 'name', header: 'Nama Alat & Kode',
      render: (item) => (
        <div>
          <p className="font-bold text-slate-800 text-sm">{item.name}</p>
          <div className="flex items-center gap-1.5 mt-0.5">
            <span className="text-[11px] text-slate-500 font-mono bg-slate-100 px-1.5 py-0.5 rounded">{item.code}</span>
            {(item as any).brand && <span className="text-[11px] text-slate-400">{(item as any).brand}</span>}
          </div>
        </div>
      ),
    },
    { key: 'category', header: 'Kategori', render: (item) => <span className="text-xs text-slate-600 font-medium">{item.category}</span> },
    {
      key: 'stock', header: 'Stok',
      render: (item) => (
        <div className="text-xs space-y-0.5">
          <div className="flex gap-2">
            <span className="bg-slate-100 px-1.5 py-0.5 rounded font-medium text-slate-700">Total: {item.total}</span>
            <span className="bg-emerald-100 px-1.5 py-0.5 rounded font-medium text-emerald-700">Tersedia: {item.available}</span>
          </div>
          <div className="flex gap-2">
            {item.borrowed > 0 && <span className="bg-sky-100 px-1.5 py-0.5 rounded font-medium text-sky-700">Digunakan: {item.borrowed}</span>}
            {item.broken > 0 && <span className="bg-red-100 px-1.5 py-0.5 rounded font-medium text-red-700">Rusak: {item.broken}</span>}
          </div>
        </div>
      ),
    },
    {
      key: 'status_ketersediaan', header: 'Status Ketersediaan',
      render: (item) => {
        const usage = getEquipmentUsageStatus(item);
        const badgeMap: Record<string, { label: string; cls: string }> = {
          TERSEDIA: { label: 'TERSEDIA', cls: 'bg-emerald-100 text-emerald-800 border border-emerald-200' },
          SEBAGIAN_DIGUNAKAN: { label: 'SEBAGIAN DIGUNAKAN', cls: 'bg-sky-100 text-sky-800 border border-sky-200' },
          SEDANG_DIGUNAKAN: { label: 'SEDANG DIGUNAKAN', cls: 'bg-amber-100 text-amber-800 border border-amber-200' },
          RUSAK_TIDAK_TERSEDIA: { label: 'RUSAK / TIDAK TERSEDIA', cls: 'bg-red-100 text-red-800 border border-red-200' },
          NONAKTIF: { label: 'NONAKTIF', cls: 'bg-slate-100 text-slate-700' },
        };
        const badge = badgeMap[usage] ?? badgeMap.NONAKTIF;
        return <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${badge.cls}`}>{badge.label}</span>;
      },
    },
    {
      key: 'condition', header: 'Kondisi Fisik',
      render: (item) => {
        const cond = item.condition ?? 'BAIK';
        const colors: Record<string, string> = { BAIK: 'bg-emerald-100 text-emerald-800', RUSAK_RINGAN: 'bg-amber-100 text-amber-800', RUSAK_BERAT: 'bg-red-100 text-red-800', HILANG: 'bg-gray-200 text-gray-600' };
        return <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${colors[cond] ?? 'bg-slate-100 text-slate-600'}`}>{CONDITION_LABELS[cond] ?? cond}</span>;
      },
    },
    { key: 'storage', header: 'Lokasi Simpan', render: (item) => <span className="text-xs text-slate-500">{item.storage ?? '-'}</span> },
    {
      key: 'action', header: 'Aksi',
      render: (item) => {
        const usageCount = ((item as any).activeAllocations?.length || 0);
        return (
          <div className="flex items-center gap-1.5 justify-end">
            <button
              type="button"
              onClick={() => {
                setSelectedEquipment(item);
                setIsUsageModalOpen(true);
              }}
              className={`relative p-1.5 rounded-lg border transition-colors cursor-pointer ${
                usageCount > 0 || item.borrowed > 0
                  ? 'border-sky-200 bg-sky-50 hover:bg-sky-100 text-[#003D58]'
                  : 'border-slate-200 hover:bg-slate-50 text-slate-500'
              }`}
              title={usageCount > 0 ? `Sedang dipakai di ${usageCount} kegiatan — klik untuk cek` : 'Cek Penggunaan Alat'}
            >
              <Eye className="w-4 h-4" />
              {usageCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#003D58] text-white text-[9px] font-bold flex items-center justify-center leading-none">
                  {usageCount}
                </span>
              )}
            </button>
            {isAdmin && (
              <>
                <button onClick={() => handleOpenEditEq(item)} className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer" title="Edit"><Edit className="w-4 h-4" /></button>
                <button onClick={() => { setSelectedEquipment(item); setIsEqDeleteOpen(true); }} className="p-1.5 rounded-lg border border-red-200 hover:bg-red-50 text-red-600 cursor-pointer" title="Hapus"><Trash2 className="w-4 h-4" /></button>
              </>
            )}
          </div>
        );
      },
      className: 'text-right',
    },
  ];

  const loanColumns: Column<LoanWithOverdue>[] = [
    {
      key: 'borrowerName', header: 'Peminjam',
      render: (item) => (
        <div>
          <p className="font-semibold text-slate-800 text-sm">{item.borrowerName}</p>
          <p className="text-[11px] text-slate-400">{item.borrowerPhone}</p>
        </div>
      ),
    },
    {
      key: 'items', header: 'Alat Dipinjam',
      render: (item) => (
        <div className="space-y-0.5">
          <span className="text-xs text-slate-700 font-medium block">{getEquipmentNames(item)}</span>
          {(item.activity?.title || item.purpose) && (
            <span className="text-[11px] text-slate-400 block truncate max-w-[240px]" title={item.activity?.title || item.purpose}>
              Kegiatan: {item.activity?.title || item.purpose}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'dates', header: 'Tanggal',
      render: (item) => (
        <div className="text-xs space-y-0.5">
          <p className="text-slate-500">Pinjam: <span className="font-medium text-slate-700">{formatDateID(item.borrowDate.split('T')[0])}</span></p>
          <p className="text-slate-500">Kembali: <span className="font-medium text-slate-700">{formatDateID(item.returnDate.split('T')[0])}</span></p>
        </div>
      ),
    },
    {
      key: 'status', header: 'Status',
      render: (item) => (
        <div className="space-y-1">
          <StatusBadge status={item.status} type="loan" />
          {item.overdueDays !== undefined && item.overdueDays > 0 && (
            <p className="text-[10px] font-bold text-red-600 flex items-center gap-1">
              <AlertTriangle className="w-3 h-3 text-red-600 shrink-0" /> Terlambat {item.overdueDays} hari
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'action', header: 'Aksi',
      render: (item) => (
        <div className="flex items-center gap-1.5 justify-end">
          <button onClick={() => { setSelectedLoan(item); setIsDetailOpen(true); }} className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer" title="Detail"><Eye className="w-4 h-4" /></button>
          {isAdmin && (
            <>
              <button onClick={() => handleOpenReturn(item)} className="p-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[#003D58] cursor-pointer" title="Proses Pengembalian"><RotateCcw className="w-4 h-4" /></button>
              <button onClick={() => { setSelectedLoan(item); setIsLoanDeleteOpen(true); }} className="p-1.5 rounded-lg border border-red-200 hover:bg-red-50 text-red-600 cursor-pointer" title="Hapus"><Trash2 className="w-4 h-4" /></button>
            </>
          )}
        </div>
      ),
      className: 'text-right',
    },
  ];



  // ─── Equipment form shared (moved outside component to prevent focus loss) ───

  // ─── Render ──────────────────────────────────────────────────────────────────

  if (loading) {
    return <AdminLayout title="Inventaris & Peminjaman Alat"><TableSkeleton statsCount={4} rows={5} /></AdminLayout>;
  }

  return (
    <AdminLayout title="Inventaris & Peminjaman Alat">
      {/* Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 mb-6">
        <StatCard title="Total Unit" value={totalEq} subtitle="Semua alat" icon={Package} iconBgClass="bg-slate-100" iconColorClass="text-slate-600" />
        <StatCard title="Tersedia" value={availableEq} subtitle="Siap dipinjam" icon={CheckCircle} iconBgClass="bg-emerald-50" iconColorClass="text-emerald-600" />
        <StatCard title="Dipinjam" value={borrowedEq} subtitle="Dalam pemakaian" icon={Clock} iconBgClass="bg-sky-50" iconColorClass="text-sky-600" />
        <StatCard title="Rusak / Terlambat" value={`${brokenEq} / ${overdueCount}`} subtitle="Perlu perhatian" icon={AlertTriangle} iconBgClass="bg-red-50" iconColorClass="text-red-600" />
      </div>

      {/* Tab navigation */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="flex border-b border-slate-200 overflow-x-auto">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-4 sm:px-6 py-3.5 text-xs font-semibold whitespace-nowrap transition-all border-b-2 ${
                  activeTab === tab.id
                    ? 'border-[#003D58] text-[#003D58] bg-blue-50/50'
                    : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
                {tab.id === 'peminjaman' && overdueCount > 0 && (
                  <span className="ml-1 px-1.5 py-0.5 bg-red-100 text-red-700 text-[10px] font-bold rounded-full">{overdueCount}</span>
                )}
              </button>
            );
          })}
        </div>

        {/* ── TAB: INVENTARIS ─────────────────────────────────────────────── */}
        {activeTab === 'inventaris' && (
          <div>
            <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center gap-3">
              <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 flex-1">
                <SearchBox value={eqSearch} onChange={setEqSearch} placeholder="Cari nama, kode, atau merek alat..." className="w-full sm:w-60 md:w-64" />
                <FilterDropdown
                  placeholder="Semua Kategori"
                  value={eqCategoryFilter}
                  onChange={setEqCategoryFilter}
                  options={uniqueCategories.map((c) => ({ label: c, value: c }))}
                  className="w-full sm:w-44"
                />
                <FilterDropdown
                  placeholder="Semua Kondisi"
                  value={eqConditionFilter}
                  onChange={setEqConditionFilter}
                  options={EQUIPMENT_CONDITION_FILTER_OPTIONS}
                  className="w-full sm:w-40"
                />
                <FilterDropdown
                  placeholder="Semua Status"
                  value={eqUsageFilter}
                  onChange={setEqUsageFilter}
                  options={EQUIPMENT_USAGE_FILTER_OPTIONS}
                  className="w-full sm:w-48"
                />
                {hasEqFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setEqSearch('');
                      setEqCategoryFilter('');
                      setEqConditionFilter('');
                      setEqUsageFilter('');
                    }}
                    className="h-[40px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600 transition-colors cursor-pointer shrink-0"
                  >
                    Reset
                  </button>
                )}
              </div>
              {isAdmin && (
                <CustomButton variant="primary" icon={Plus} onClick={handleOpenCreateEq} className="shrink-0">
                  Tambah Alat
                </CustomButton>
              )}
            </div>
            <DataTable
              compact
              columns={eqColumns}
              data={filteredEquipment}
              emptyMessage={hasEqFilter ? 'Tidak ada alat yang sesuai dengan pencarian atau filter.' : 'Belum ada data inventaris peralatan.'}
            />
          </div>
        )}

        {/* ── TAB: PEMINJAMAN AKTIF & TERLAMBAT ───────────────────────────── */}
        {activeTab === 'peminjaman' && (
          <div>
            <div className="p-4 sm:p-5 border-b border-slate-100 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center gap-3">
                <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 flex-1">
                  <SearchBox value={loanSearch} onChange={setLoanSearch} placeholder="Cari peminjam, kegiatan, atau alat..." className="w-full sm:w-64 md:w-72" />
                  <FilterDropdown
                    placeholder="Semua Status"
                    value={loanStatusFilter}
                    onChange={setLoanStatusFilter}
                    options={[
                      { label: 'Sedang Dipinjam', value: 'SEDANG_DIPINJAM' },
                      { label: 'Terlambat', value: 'TERLAMBAT' },
                    ]}
                    className="w-full sm:w-44"
                  />
                  <FilterDropdown
                    placeholder="Semua Periode"
                    value={loanPeriodFilter}
                    onChange={(val) => {
                      setLoanPeriodFilter(val);
                      if (val !== 'CUSTOM') {
                        setLoanStartDate('');
                        setLoanEndDate('');
                      }
                    }}
                    options={LOAN_PERIOD_OPTIONS}
                    className="w-full sm:w-44"
                  />
                  {hasLoanFilter && (
                    <button
                      type="button"
                      onClick={() => {
                        setLoanSearch('');
                        setLoanStatusFilter('');
                        setLoanPeriodFilter('');
                        setLoanStartDate('');
                        setLoanEndDate('');
                      }}
                      className="h-[40px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600 transition-colors cursor-pointer shrink-0"
                    >
                      Reset
                    </button>
                  )}
                </div>
                <CustomButton variant="primary" icon={Plus} onClick={handleOpenCreateLoan} className="shrink-0">
                  Catat Peminjaman
                </CustomButton>
              </div>

              {loanPeriodFilter === 'CUSTOM' && (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3 pt-1">
                  <CustomDatePicker
                    label="Dari Tanggal Pinjam"
                    value={loanStartDate}
                    maxDate={loanEndDate || undefined}
                    placeholder="Pilih tanggal mulai..."
                    onChange={setLoanStartDate}
                    className="w-full sm:w-56"
                  />
                  <CustomDatePicker
                    label="Sampai Tanggal Pinjam"
                    value={loanEndDate}
                    minDate={loanStartDate || undefined}
                    placeholder="Pilih tanggal akhir..."
                    onChange={setLoanEndDate}
                    className="w-full sm:w-56"
                  />
                </div>
              )}
            </div>
            <DataTable
              compact
              columns={loanColumns}
              data={filteredLoans}
              emptyMessage={hasLoanFilter ? 'Tidak ada transaksi peminjaman yang sesuai dengan pencarian atau filter.' : 'Tidak ada peminjaman aktif saat ini.'}
            />
          </div>
        )}


      </div>

      {/* ── MODAL: TAMBAH ALAT ───────────────────────────────────────────────── */}
      <CustomModal isOpen={isEqCreateOpen} onClose={() => setIsEqCreateOpen(false)} title="Tambah Alat ke Inventaris" maxWidth="xl">
        <EquipmentFormContent
          onSubmit={handleCreateEqSubmit}
          title="Simpan Alat"
          formData={eqForm}
          setFormData={setEqForm}
          isSubmitting={isSubmitting}
          onCancel={() => setIsEqCreateOpen(false)}
        />
      </CustomModal>

      {/* ── MODAL: EDIT ALAT ─────────────────────────────────────────────────── */}
      <CustomModal isOpen={isEqEditOpen} onClose={() => setIsEqEditOpen(false)} title={`Edit: ${selectedEquipment?.name}`} maxWidth="xl">
        <EquipmentFormContent
          onSubmit={handleEditEqSubmit}
          title="Perbarui Alat"
          formData={eqForm}
          setFormData={setEqForm}
          isSubmitting={isSubmitting}
          onCancel={() => setIsEqEditOpen(false)}
        />
      </CustomModal>

      {/* ── MODAL: HAPUS ALAT ────────────────────────────────────────────────── */}
      <CustomModal isOpen={isEqDeleteOpen} onClose={() => setIsEqDeleteOpen(false)} title="Konfirmasi Hapus Alat" maxWidth="sm">
        <div className="text-center py-2 space-y-4">
          <div className="w-12 h-12 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto"><AlertTriangle className="w-6 h-6" /></div>
          <p className="text-sm font-bold text-slate-800">Hapus &quot;{selectedEquipment?.name}&quot; dari inventaris?</p>
          <p className="text-xs text-slate-500 leading-relaxed">Alat yang sedang dipinjam tidak dapat dihapus. Tindakan ini tidak dapat dibatalkan.</p>
          <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
            <CustomButton variant="outline" onClick={() => setIsEqDeleteOpen(false)}>Batal</CustomButton>
            <CustomButton variant="danger" onClick={handleDeleteEq} disabled={isSubmitting}>Ya, Hapus</CustomButton>
          </div>
        </div>
      </CustomModal>

      {/* ── MODAL: CATAT PEMINJAMAN ──────────────────────────────────────────── */}
      <CustomModal isOpen={isCreateLoanOpen} onClose={() => setIsCreateLoanOpen(false)} title="Catat Peminjaman Alat" maxWidth="2xl">
        <form onSubmit={handleCreateLoanSubmit} className="space-y-5 text-[12px]">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Nama Peminjam *</label>
              <input required className={inputCls} value={borrowerName} onChange={(e) => setBorrowerName(e.target.value)} placeholder="Nama lengkap peminjam" readOnly={!isAdmin} />
            </div>
            <div>
              <label className={labelCls}>Nomor HP/WA *</label>
              <input required className={inputCls} value={borrowerPhone} onChange={(e) => setBorrowerPhone(e.target.value)} placeholder="08xxxxxxxxxx" />
            </div>
            <CustomDatePicker
              label="Tanggal Pinjam"
              required
              value={borrowDate}
              onChange={(val) => setBorrowDate(val)}
            />
            <CustomDatePicker
              label="Tanggal Kembali"
              required
              value={returnDate}
              minDate={borrowDate}
              onChange={(val) => setReturnDate(val)}
            />
          </div>

          <div>
            <label className={labelCls}>Keperluan Peminjaman *</label>
            <textarea rows={3} required className={textareaCls} value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="Deskripsi keperluan peminjaman alat..." />
          </div>

          <div>
            <label className={labelCls}>Kegiatan Terkait (Opsional)</label>
            <FilterDropdown
              value={selectedActivityId ? String(selectedActivityId) : ''}
              onChange={(val) => setSelectedActivityId(val ? Number(val) : undefined)}
              options={activitiesList.map((act) => ({
                value: String(act.id),
                label: act.title,
              }))}
              placeholder="Tidak dikaitkan dengan kegiatan khusus"
              icon={false}
              className="w-full"
            />
          </div>

          <div>
            <label className={labelCls}>Pilih Peralatan *</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 content-start items-start gap-2 max-h-60 overflow-y-auto border border-[#E2E8F0] rounded-[8px] p-2.5 bg-slate-50/50">
              {equipment.filter((e) => e.available > 0 || selectedItems.some((i) => i.equipmentId === e.id)).map((eq) => {
                const sel = selectedItems.find((i) => i.equipmentId === eq.id);
                return (
                  <div key={eq.id} className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-[8px] border border-[#E2E8F0] bg-white text-[12px]">
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-slate-800 truncate">{eq.name}</p>
                      <p className="text-[11px] text-slate-500">Kode: {eq.code} • Tersedia: <strong className="text-[#003D58]">{eq.available}</strong>/{eq.total}</p>
                    </div>
                    {sel ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button type="button" onClick={() => handleUpdateItemQty(eq.id, sel.quantity - 1)} className="w-6 h-6 rounded bg-slate-100 hover:bg-slate-200 flex items-center justify-center font-bold text-slate-700">-</button>
                        <span className="font-bold w-5 text-center text-slate-800">{sel.quantity}</span>
                        <button type="button" onClick={() => handleUpdateItemQty(eq.id, sel.quantity + 1)} className="w-6 h-6 rounded bg-blue-100 text-[#003D58] hover:bg-blue-200 flex items-center justify-center font-bold">+</button>
                      </div>
                    ) : (
                      <button type="button" onClick={() => handleAddItem(eq.id)} disabled={eq.available < 1} className={`shrink-0 px-2.5 py-1 rounded-[6px] font-semibold text-[11px] ${eq.available < 1 ? 'bg-slate-100 text-slate-400 cursor-not-allowed' : 'bg-[#003D58] text-white hover:bg-[#002F44] active:bg-[#00263A] shadow-xs cursor-pointer'}`}>+ Pilih</button>
                    )}
                  </div>
                );
              })}
              {equipment.filter((e) => e.available > 0).length === 0 && (
                <div className="sm:col-span-2 text-center py-4 text-slate-400 text-[12px]">Tidak ada alat tersedia</div>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsCreateLoanOpen(false)}
              className="px-4 py-2 bg-white border border-[#E2E8F0] text-[#64748B] hover:bg-[#F8FAFC] text-[12px] font-semibold rounded-full transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 bg-[#003D58] hover:bg-[#002F44] active:bg-[#00263A] text-white text-[12px] font-semibold rounded-full shadow-xs shadow-[#003D58]/25 transition-all cursor-pointer"
            >
              {isSubmitting ? 'Menyimpan...' : 'Simpan Peminjaman'}
            </button>
          </div>
        </form>
      </CustomModal>

      {/* ── MODAL: PROSES PENGEMBALIAN ───────────────────────────────────────── */}
      <CustomModal isOpen={isReturnOpen} onClose={() => setIsReturnOpen(false)} title="Proses Pengembalian Alat" subtitle={selectedLoan ? `Peminjam: ${selectedLoan.borrowerName}` : ''} maxWidth="lg">
        <form onSubmit={handleConfirmReturn} className="space-y-4 text-xs">
          <p className="text-slate-600 font-medium text-xs leading-relaxed">
            Tentukan jumlah unit yang dikembalikan dan kondisinya. Alat rusak akan dipindahkan ke <strong>stok rusak</strong> dan tidak kembali ke stok tersedia.
          </p>

          <div className="space-y-3 border border-slate-200 rounded-xl p-3 bg-slate-50/50">
            {selectedLoan?.items?.map((item) => {
              const remaining = item.quantity - item.returnedQuantity;
              if (remaining <= 0) return null;
              return (
                <div key={item.id} className="p-2.5 rounded-lg bg-white border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="font-bold text-slate-800">{item.equipment?.name}</p>
                    <span className="text-[10px] text-amber-700 font-bold bg-amber-50 px-1.5 py-0.5 rounded">Belum kembali: {remaining}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-slate-600 font-medium mb-1">Jumlah Dikembalikan</label>
                      <input type="number" min={0} max={remaining} value={returnQuantities[item.id] ?? remaining} onChange={(e) => setReturnQuantities({ ...returnQuantities, [item.id]: Math.min(remaining, Math.max(0, Number(e.target.value))) })} className="w-full border border-slate-300 rounded-lg p-1.5 text-center font-bold text-slate-800" />
                    </div>
                    <div>
                      <label className="block text-slate-600 font-medium mb-1">Kondisi Alat</label>
                      <FilterDropdown
                        value={
                          returnConditions[item.id] === 'RUSAK_BERAT'
                            ? 'RUSAK_RINGAN'
                            : (returnConditions[item.id] ?? 'BAIK')
                        }
                        onChange={(val) => setReturnConditions({ ...returnConditions, [item.id]: val })}
                        options={RETURN_CONDITION_OPTIONS}
                        icon={false}
                        allowClear={false}
                        placeholder="Pilih Kondisi"
                        className="w-full"
                      />
                    </div>
                  </div>
                  {returnConditions[item.id] && returnConditions[item.id] !== 'BAIK' && (
                    <div className="flex items-center gap-1.5 text-[10px] text-red-600 bg-red-50 border border-red-200 rounded-lg px-2 py-1.5">
                      <Wrench className="w-3 h-3 flex-shrink-0" />
                      <span>Alat ini akan masuk ke stok rusak dan tidak tersedia untuk dipinjam.</span>
                    </div>
                  )}
                </div>
              );
            })}
            {selectedLoan?.items?.every((i) => i.returnedQuantity >= i.quantity) && (
              <div className="text-center py-3 text-emerald-700 font-semibold"><XCircle className="w-5 h-5 mx-auto mb-1" />Semua alat sudah dikembalikan.</div>
            )}
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
            <CustomButton type="button" variant="outline" onClick={() => setIsReturnOpen(false)}>Batal</CustomButton>
            <CustomButton type="submit" variant="primary" disabled={isSubmitting}>{isSubmitting ? 'Memproses...' : 'Konfirmasi Pengembalian'}</CustomButton>
          </div>
        </form>
      </CustomModal>

      {/* ── MODAL: DETAIL PEMINJAMAN ─────────────────────────────────────────── */}
      <CustomModal isOpen={isDetailOpen} onClose={() => setIsDetailOpen(false)} title="Detail Peminjaman Alat" maxWidth="lg">
        {selectedLoan && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center gap-3">
              <StatusBadge status={selectedLoan.status} type="loan" />
              {(selectedLoan.overdueDays ?? 0) > 0 && (
                <span className="text-[10px] font-bold text-red-600 bg-red-50 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3 text-red-600 shrink-0" /> Terlambat {selectedLoan.overdueDays} hari
                </span>
              )}
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-slate-700">
              <p><strong>Peminjam:</strong> {selectedLoan.borrowerName}</p>
              <p><strong>Nomor HP:</strong> {selectedLoan.borrowerPhone}</p>
              <p><strong>Keperluan:</strong> {selectedLoan.purpose ?? '-'}</p>
              <p><strong>Tanggal Pinjam:</strong> {formatDateID(selectedLoan.borrowDate.split('T')[0])}</p>
              <p><strong>Batas Kembali:</strong> {formatDateID(selectedLoan.returnDate.split('T')[0])}</p>
              {selectedLoan.actualReturnDate && <p><strong>Dikembalikan:</strong> {formatDateID(selectedLoan.actualReturnDate.split('T')[0])}</p>}
            </div>
            <div>
              <p className="font-bold text-slate-800 mb-2">Daftar Alat & Status:</p>
              <div className="border border-slate-200 rounded-xl p-3 space-y-2 bg-slate-50/50">
                {selectedLoan.items?.map((item) => (
                  <div key={item.id} className="flex items-center justify-between text-xs p-2 bg-white rounded-lg border border-slate-200">
                    <span className="font-bold text-slate-800">{item.equipment?.name}</span>
                    <span className="text-slate-600">Pinjam: {item.quantity} | Kembali: <strong className="text-emerald-700">{item.returnedQuantity}</strong></span>
                  </div>
                ))}
              </div>
            </div>
            <div className="flex justify-end pt-3 border-t border-slate-100">
              <CustomButton variant="primary" size="sm" onClick={() => setIsDetailOpen(false)}>Tutup</CustomButton>
            </div>
          </div>
        )}
      </CustomModal>

      {/* ── MODAL: CEK PENGGUNAAN ALAT ─────────────────────────────────────── */}
      <CustomModal
        isOpen={isUsageModalOpen}
        onClose={() => setIsUsageModalOpen(false)}
        title={`Penggunaan Alat: ${selectedEquipment?.name ?? ''}`}
        subtitle={selectedEquipment ? `Kode: ${selectedEquipment.code} • Digunakan: ${selectedEquipment.borrowed} / ${selectedEquipment.total} unit` : undefined}
        maxWidth="md"
      >
        {selectedEquipment && (() => {
          const allocs: any[] = (selectedEquipment as any).activeAllocations || [];
          const activeLoansForEq = loans.filter(
            (l) =>
              String(l.status) !== 'KEMBALI' &&
              String(l.status) !== 'DIKEMBALIKAN' &&
              l.items?.some((it) => it.equipmentId === selectedEquipment.id && (it.quantity - (it.returnedQuantity || 0)) > 0)
          );
          const hasAny = allocs.length > 0 || activeLoansForEq.length > 0;

          return (
            <div className="space-y-4 text-xs">
              {!hasAny ? (
                <div className="py-8 text-center rounded-xl bg-slate-50 border border-dashed border-slate-200 text-slate-500">
                  <Package className="w-7 h-7 mx-auto mb-2 text-slate-300" />
                  <p className="font-semibold text-slate-700">Alat sedang tidak digunakan</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Seluruh unit yang tersedia ({selectedEquipment.available} unit) berada di {selectedEquipment.storage || 'gudang inventaris'}.
                  </p>
                </div>
              ) : (
                <>
                  {allocs.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Dipakai di Kegiatan ({allocs.length})
                      </p>
                      <div className="space-y-2">
                        {allocs.map((alloc: any, idx: number) => (
                          <div
                            key={idx}
                            className="p-3 rounded-xl bg-sky-50/70 border border-sky-200/80 flex items-start justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="font-bold text-slate-800 text-xs leading-snug">{alloc.activityTitle}</p>
                              <p className="text-[11px] text-slate-500 mt-1">
                                PIC: <span className="font-semibold text-slate-700">{alloc.picName || '-'}</span>
                              </p>
                            </div>
                            <span className="px-2 py-0.5 rounded-full bg-[#003D58] text-white text-[10px] font-bold whitespace-nowrap shrink-0">
                              {alloc.quantity} unit
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {activeLoansForEq.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Peminjaman Aktif ({activeLoansForEq.length})
                      </p>
                      <div className="space-y-2">
                        {activeLoansForEq.map((loan) => {
                          const eqItem = loan.items?.find((it) => it.equipmentId === selectedEquipment.id);
                          const qty = eqItem ? eqItem.quantity - (eqItem.returnedQuantity || 0) : 0;
                          return (
                            <div
                              key={loan.id}
                              className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/80 flex items-start justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <p className="font-bold text-slate-800 text-xs">{loan.borrowerName}</p>
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                  Keperluan: {loan.purpose || '-'} • Kembali: {formatDateID(loan.returnDate.split('T')[0])}
                                </p>
                              </div>
                              <span className="px-2 py-0.5 rounded-full bg-amber-600 text-white text-[10px] font-bold whitespace-nowrap shrink-0">
                                {qty} unit
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}

              <div className="flex justify-end pt-3 border-t border-slate-100">
                <CustomButton variant="primary" size="sm" onClick={() => setIsUsageModalOpen(false)}>
                  Tutup
                </CustomButton>
              </div>
            </div>
          );
        })()}
      </CustomModal>

      {/* ── MODAL: HAPUS CATATAN PEMINJAMAN ─────────────────────────────────── */}
      <CustomModal isOpen={isLoanDeleteOpen} onClose={() => setIsLoanDeleteOpen(false)} title="Konfirmasi Hapus Catatan" maxWidth="sm">
        <div className="text-center py-2 space-y-4">
          <div className="w-12 h-12 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto"><AlertTriangle className="w-6 h-6" /></div>
          <p className="text-sm font-bold text-slate-800">Hapus catatan peminjaman ini?</p>
          <p className="text-xs text-slate-500 leading-relaxed">Tindakan ini tidak dapat dibatalkan dan data peminjaman akan hilang dari sistem.</p>
          <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
            <CustomButton variant="outline" onClick={() => setIsLoanDeleteOpen(false)}>Batal</CustomButton>
            <CustomButton variant="danger" onClick={handleDeleteLoan} disabled={isSubmitting}>Ya, Hapus</CustomButton>
          </div>
        </div>
      </CustomModal>
    </AdminLayout>
  );
}
