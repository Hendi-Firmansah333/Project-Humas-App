'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import AdminLayout from '@/components/layout/AdminLayout';
import {
  DataTable,
  Column,
  StatusBadge,
  SearchBox,
  FilterDropdown,
  CustomButton,
  CustomModal,
  ConfirmModal,
  CustomDrawer,
  PaginationBar,
  StreetSearchInput,
  CustomDatePicker,
  CustomTimePicker,
  TableSkeleton,
} from '@/components/common';
import {
  Plus,
  Eye,
  Edit3,
  Trash2,
  MapPin,
  Calendar,
  Clock,
  User as UserIcon,
  AlertTriangle,
  X,
  CheckCircle,
  ExternalLink,
  ChevronRight,
  FileText,
  Zap,
  History,
  Lightbulb,
  UserPlus,
  CalendarCheck2,
  Users,
  CheckCircle2,
} from 'lucide-react';
import { Activity, ActivityInput, ActivityStatus, User } from '@/types';
import { formatDateID } from '@/utils/formatters';
import { toast } from 'sonner';
import { activityService, userService } from '@/services';
import { getStoredUser } from '@/utils/session';

/* ── Types ── */
interface MemberAssignment {
  userId: number;
}

/* ── Component ── */
export default function ActivityManagementPage() {
  const router = useRouter();
  const [activities, setActivities] = useState<Activity[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const currentUser = getStoredUser();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 5;

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [isAddMemberOpen, setIsAddMemberOpen] = useState(false);

  const [selectedActivity, setSelectedActivity] = useState<Activity | null>(null);
  const [showCreateSuggestions, setShowCreateSuggestions] = useState(false);
  const [showEditSuggestions, setShowEditSuggestions] = useState(false);

  const [formData, setFormData] = useState({
    title: '',
    category: '',
    date: new Date().toISOString().split('T')[0],
    startTime: '08:00',
    endTime: '12:00',
    location: '',
    latitude: '',
    longitude: '',
    radius: '100',
    status: 'AKAN_DATANG' as ActivityStatus,
    description: '',
    picId: 0,
  });
  const [memberAssignments, setMemberAssignments] = useState<MemberAssignment[]>([]);

  /* ── Loaders ── */
  const loadActivities = async () => {
    setLoading(true);
    try {
      const result = await activityService.getAll({ page: 1, pageSize: 100 });
      setActivities(result.items ?? []);
    } catch {
      toast.error('Gagal memuat data kegiatan dari server.');
      setActivities([]);
    } finally {
      setLoading(false);
    }
  };

  const loadCategories = async () => {
    try {
      const cats = await activityService.getCategories();
      setCategories(cats || []);
    } catch {
      setCategories([]);
    }
  };

  useEffect(() => {
    const init = async () => {
      try {
        const staff = await userService.getAll();
        setUsers(Array.isArray(staff) ? staff : []);
      } catch {
        setUsers([]);
      }
      await loadActivities();
      await loadCategories();
    };
    init();
  }, []);

  /* ── Computed (Hanya Anggota / role USER yang aktif yang dapat ditugaskan) ── */
  const picOptions = users.filter((u) => u.role === 'USER' && u.status === 'AKTIF');
  const resolvePicId = () => formData.picId || picOptions[0]?.id || 0;

  /* Members available = role USER, status AKTIF, not PIC, not already added */
  const availableForMember = users.filter(
    (u) =>
      u.role === 'USER' &&
      u.status === 'AKTIF' &&
      u.id !== resolvePicId() &&
      !memberAssignments.some((m) => m.userId === u.id),
  );

  /* ── Member Handlers ── */
  const handleAddMember = (userId: number) => {
    if (memberAssignments.some((m) => m.userId === userId)) return;
    setMemberAssignments((prev) => [...prev, { userId }]);
  };

  const removeMemberAssignment = (userId: number) => {
    setMemberAssignments((prev) => prev.filter((m) => m.userId !== userId));
  };

  /* ── Helper: Get Display Status ── */
  const getDisplayStatus = (item: Activity | null) => {
    if (!item) return 'AKAN_DATANG';
    if (item.status === 'DITUGASKAN' || item.status === 'AKAN_DATANG') return 'AKAN_DATANG';
    if (item.status === 'SEDANG_BERLANGSUNG') return 'SEDANG_BERLANGSUNG';
    if (item.status === 'MENUNGGU_VERIFIKASI' || item.status === 'MENUNGGU_PERSETUJUAN_AKHIR') return 'MENUNGGU_PERSETUJUAN_AKHIR';
    if (item.status === 'DIKEMBALIKAN' || item.status === 'PERLU_PERBAIKAN') return 'PERLU_PERBAIKAN';
    if (item.status === 'SELESAI') return 'SELESAI';
    if (item.status === 'DIBATALKAN') return 'DIBATALKAN';
    return item.status || 'AKAN_DATANG';
  };

  /* ── Filter / Pagination ── */
  const filteredActivities = activities.filter((act) => {
    const matchSearch =
      act.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      act.location.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (act.pic?.fullName ?? '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      act.category.toLowerCase().includes(searchQuery.toLowerCase());
    const displayStatus = getDisplayStatus(act);
    const matchStat = statusFilter ? (displayStatus === statusFilter || act.status === statusFilter) : true;
    return matchSearch && matchStat;
  });
  const totalPages = Math.ceil(filteredActivities.length / itemsPerPage);
  const paginatedActivities = filteredActivities.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage,
  );

  /* ── Open Handlers ── */
  const handleOpenCreate = () => {
    setFormData({
      title: '',
      category: '',
      date: new Date().toISOString().split('T')[0],
      startTime: '08:00',
      endTime: '12:00',
      location: '',
      latitude: '',
      longitude: '',
      radius: '100',
      status: 'AKAN_DATANG',
      description: '',
      picId: picOptions[0]?.id ?? 0,
    });
    setMemberAssignments([]);
    setIsCreateOpen(true);
  };

  const handleOpenEdit = (activity: Activity) => {
    setSelectedActivity(activity);
    setFormData({
      title: activity.title,
      category: activity.category,
      date: activity.date.split('T')[0],
      startTime: activity.startTime,
      endTime: activity.endTime,
      location: activity.location,
      latitude: activity.latitude != null ? String(activity.latitude) : '',
      longitude: activity.longitude != null ? String(activity.longitude) : '',
      radius: activity.radius != null ? String(activity.radius) : '100',
      status: activity.status,
      description: activity.description || '',
      picId: activity.picId,
    });
    // Load existing members (exclude PIC)
    setMemberAssignments(
      (activity.members ?? [])
        .filter((m) => m.userId !== activity.picId)
        .map((m) => ({ userId: m.userId })),
    );
    setIsEditOpen(true);
  };

  const handleOpenDetail = (activity: Activity) => {
    router.push(`/kegiatan/${activity.id}`);
  };

  const handleOpenDelete = (activity: Activity) => {
    setSelectedActivity(activity);
    setIsDeleteOpen(true);
  };

  /* ── Validation ── */
  const validateForm = (picId: number) => {
    if (!formData.category.trim()) {
      toast.error('Kategori kegiatan harus diisi!');
      return false;
    }
    if (!picId) {
      toast.error('Harap pilih PIC untuk kegiatan!');
      return false;
    }
    if (memberAssignments.some((m) => m.userId === picId)) {
      toast.error('PIC tidak boleh ditugaskan kembali sebagai anggota tim!');
      return false;
    }
    const ids = memberAssignments.map((m) => m.userId);
    if (new Set(ids).size !== ids.length) {
      toast.error('Anggota tim tidak boleh ditugaskan ganda!');
      return false;
    }
    return true;
  };

  /* ── Submit Handlers ── */
  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title || !formData.location) {
      toast.error('Harap lengkapi Judul Kegiatan dan Lokasi!');
      return;
    }
    const picId = resolvePicId();
    if (!validateForm(picId)) return;

    try {
      await activityService.create({
        title: formData.title,
        category: formData.category,
        date: formData.date,
        startTime: formData.startTime,
        endTime: formData.endTime,
        location: formData.location,
        latitude: formData.latitude ? parseFloat(formData.latitude) : undefined,
        longitude: formData.longitude ? parseFloat(formData.longitude) : undefined,
        radius: formData.radius ? parseFloat(formData.radius) : 100,
        status: formData.status,
        description: formData.description || '-',
        picId,
        memberIds: memberAssignments.map((m) => m.userId),
      } as ActivityInput & { memberIds: number[] });
      setIsCreateOpen(false);
      toast.success('Kegiatan berhasil ditambahkan ke dalam jadwal!');
      await loadActivities();
      await loadCategories();
    } catch {
      toast.error('Gagal menyimpan kegiatan ke server.');
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedActivity) return;
    const picId = resolvePicId();
    if (!validateForm(picId)) return;

    try {
      await activityService.update(selectedActivity.id, {
        title: formData.title,
        category: formData.category,
        date: formData.date,
        startTime: formData.startTime,
        endTime: formData.endTime,
        location: formData.location,
        latitude: formData.latitude ? parseFloat(formData.latitude) : undefined,
        longitude: formData.longitude ? parseFloat(formData.longitude) : undefined,
        radius: formData.radius ? parseFloat(formData.radius) : 100,
        status: formData.status,
        description: formData.description,
        picId,
        memberIds: memberAssignments.map((m) => m.userId),
      } as ActivityInput & { memberIds: number[] });
      setIsEditOpen(false);
      toast.success('Informasi kegiatan berhasil diperbarui!');
      await loadActivities();
      await loadCategories();
    } catch {
      toast.error('Gagal memperbarui kegiatan.');
    }
  };

  const handleDeleteConfirm = async () => {
    if (!selectedActivity) return;
    try {
      await activityService.remove(selectedActivity.id);
      setIsDeleteOpen(false);
      toast.success(`Kegiatan "${selectedActivity.title}" berhasil dihapus.`);
      await loadActivities();
    } catch {
      toast.error('Gagal menghapus kegiatan.');
    }
  };

  const handleMarkSelesai = async () => {
    if (!selectedActivity) return;
    try {
      await activityService.update(selectedActivity.id, { status: 'SELESAI' });
      setIsDetailOpen(false);
      toast.success(`Kegiatan "${selectedActivity.title}" ditandai selesai dan masuk riwayat.`);
      await loadActivities();
    } catch {
      toast.error('Gagal mengubah status kegiatan.');
    }
  };

  const handleBatalkan = () => {
    if (!selectedActivity) return;
    setIsCancelModalOpen(true);
  };

  const handleConfirmBatalkan = async () => {
    if (!selectedActivity) return;
    setIsCancelling(true);
    try {
      await activityService.update(selectedActivity.id, { status: 'DIBATALKAN' });
      setIsCancelModalOpen(false);
      setIsDetailOpen(false);
      toast.success(`Kegiatan "${selectedActivity.title}" telah dibatalkan.`);
      await loadActivities();
    } catch {
      toast.error('Gagal membatalkan kegiatan.');
    } finally {
      setIsCancelling(false);
    }
  };


  const renderMemberSection = () => (
    <div className="bg-[#F8FAFC] border border-slate-200/80 rounded-2xl p-5 space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-[#003D58]">
          Penugasan Anggota Tim
        </h4>
        <button
          type="button"
          onClick={() => setIsAddMemberOpen(true)}
          disabled={availableForMember.length === 0}
          className="inline-flex items-center gap-1.5 text-[11.5px] text-white font-semibold bg-[#003D58] hover:bg-[#002F44] disabled:opacity-40 disabled:cursor-not-allowed px-3.5 py-1.5 rounded-full transition-colors cursor-pointer"
        >
          <span>+ Tambah Anggota</span>
        </button>
      </div>

      {memberAssignments.length === 0 ? (
        <div className="py-5 px-4 rounded-xl bg-white/80 border border-dashed border-slate-200 text-center text-xs italic text-slate-400">
          Belum ada anggota tim yang ditugaskan pada kegiatan ini.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {memberAssignments.map((assignment) => {
            const user = users.find((u) => u.id === assignment.userId);
            return (
              <div
                key={assignment.userId}
                className="flex items-center justify-between bg-white p-2.5 px-3 rounded-xl border border-slate-200 shadow-2xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 rounded-full bg-[#003D58] text-white flex items-center justify-center text-[10px] font-bold shrink-0">
                    {(user?.fullName ?? '?').substring(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800 text-xs truncate">{user?.fullName ?? '-'}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => removeMemberAssignment(assignment.userId)}
                  className="p-1 rounded-lg text-red-400 hover:bg-red-50 hover:text-red-600 transition-colors shrink-0 cursor-pointer"
                  title="Hapus anggota"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  /* ── Input class helper ── */
  const labelCls = 'block text-[12px] font-bold leading-[16px] text-slate-800 mb-1.5';
  const inputCls =
    'w-full h-[40px] bg-white border border-[#E2E8F0] focus:border-[#003D58] focus:ring-1 focus:ring-[#003D58]/25 rounded-xl px-3.5 text-[12px] text-[#1E293B] placeholder:text-slate-400 shadow-[0_1px_2px_rgba(0,0,0,0.03)] focus:outline-none transition-all';
  const selectCls =
    'w-full h-[40px] bg-white border border-[#E2E8F0] focus:border-[#003D58] focus:ring-1 focus:ring-[#003D58]/25 rounded-xl px-3 text-[12px] text-[#1E293B] shadow-[0_1px_2px_rgba(0,0,0,0.03)] focus:outline-none transition-all cursor-pointer';
  const textareaCls =
    'w-full min-h-[104px] bg-white border border-[#E2E8F0] focus:border-[#003D58] focus:ring-1 focus:ring-[#003D58]/25 rounded-xl p-3.5 text-[12px] text-[#1E293B] placeholder:text-slate-400 shadow-[0_1px_2px_rgba(0,0,0,0.03)] focus:outline-none transition-all resize-none';

  /* ── Columns ── */
  const columns: Column<Activity>[] = [
    {
      key: 'no',
      header: 'No',
      render: (_, idx) => (
        <span className="font-semibold text-slate-600">
          {(currentPage - 1) * itemsPerPage + idx + 1}
        </span>
      ),
      className: 'w-12 text-center',
    },
    {
      key: 'title',
      header: 'Judul Kegiatan',
      render: (item) => (
        <div className="max-w-[200px] min-w-[150px]">
          <p className="font-bold text-slate-800 leading-snug line-clamp-2">{item.title}</p>
          <div className="flex flex-wrap items-center gap-1.5 mt-1">
            {item.surat ? (
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-[3px] bg-[#E6F1F5] text-[#003D58] text-[10.5px] font-semibold leading-none whitespace-nowrap max-w-full"
                title={`Pengirim: ${item.surat.institution}`}
              >
                <FileText className="w-3 h-3 shrink-0" />
                <span className="truncate">No. {item.surat.letterNumber}</span>
              </span>
            ) : item.isManual ? (
              <span className="inline-flex items-center gap-1 rounded-full px-2 py-[3px] bg-[#C0FFEA]/70 text-[#0F766E] text-[10.5px] font-semibold leading-none whitespace-nowrap">
                <Zap className="w-3 h-3 shrink-0" />
                <span>Input Manual</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full px-2 py-[3px] bg-slate-100 text-slate-500 text-[10.5px] font-medium leading-none whitespace-nowrap">
                <History className="w-3 h-3 shrink-0" />
                <span>Data Lama</span>
              </span>
            )}
          </div>
          {item.description && (
            <p className="text-[11px] text-slate-400 line-clamp-1 mt-1">{item.description}</p>
          )}
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Kategori',
      render: (item) => (
        <span className="inline-block bg-slate-100 text-slate-700 font-semibold px-2 py-1 rounded-lg text-[11px] leading-tight max-w-[110px]">
          {item.category}
        </span>
      ),
    },
    {
      key: 'dateTime',
      header: 'Tanggal & Waktu',
      render: (item) => (
        <div className="text-xs whitespace-nowrap">
          <p className="font-semibold text-slate-700">{formatDateID(item.date)}</p>
          <p className="text-slate-400 text-[11px] mt-0.5">
            {item.startTime} - {item.endTime} WIB
          </p>
        </div>
      ),
    },
    {
      key: 'location',
      header: 'Lokasi',
      render: (item) => (
        <div className="flex items-center gap-1.5 text-xs text-slate-600 max-w-[150px]" title={item.location}>
          <MapPin className="w-3.5 h-3.5 text-[#003D58] shrink-0" />
          <span className="truncate">{item.location}</span>
        </div>
      ),
    },
    {
      key: 'pic',
      header: 'PIC',
      render: (item) => (
        <div className="flex items-center gap-2 whitespace-nowrap">
          <div className="w-7 h-7 rounded-full bg-blue-100 text-blue-800 font-bold text-xs flex items-center justify-center shrink-0">
            {item.pic.fullName.substring(0, 2).toUpperCase()}
          </div>
          <span className="font-medium text-slate-700 text-xs truncate max-w-[90px]" title={item.pic.fullName}>{item.pic.fullName}</span>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (item) => <StatusBadge status={getDisplayStatus(item)} />,
    },
    {
      key: 'actions',
      header: 'Aksi',
      render: (item) => (
        <div className="flex items-center gap-1">
          <button
            onClick={() => handleOpenDetail(item)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-[#003D58] hover:bg-blue-50 transition-colors cursor-pointer"
            title="Lihat Detail"
          >
            <Eye className="w-4 h-4" />
          </button>
          {currentUser?.role === 'SUPER_ADMIN' && (
            <>
              <button
                onClick={() => handleOpenEdit(item)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-sky-600 hover:bg-sky-50 transition-colors cursor-pointer"
                title="Edit Penugasan Kegiatan"
              >
                <Edit3 className="w-4 h-4" />
              </button>
              <button
                onClick={() => handleOpenDelete(item)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                title="Hapus / Arsip Kegiatan"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      ),
      className: 'text-center w-28',
    },
  ];

  if (loading) {
    return (
      <AdminLayout title="Manajemen Kegiatan Kehumasan">
        <TableSkeleton rows={5} />
      </AdminLayout>
    );
  }

  return (
    <AdminLayout title="Manajemen Kegiatan Kehumasan">
      <div className="space-y-5">
        {/* Header */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-lg font-bold text-slate-900 tracking-tight">
                {currentUser?.role === 'USER' ? 'Daftar Kegiatan Saya' : 'Daftar Kegiatan Kehumasan'}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                {currentUser?.role === 'USER'
                  ? 'Daftar kegiatan di mana Anda ditugaskan sebagai PIC Lapangan atau Anggota Tim.'
                  : 'Kelola penjadwalan, penugasan personel (PIC), dan status peliputan kegiatan tim humas.'}
              </p>
            </div>
            {currentUser?.role === 'SUPER_ADMIN' && (
              <CustomButton variant="primary" icon={Plus} onClick={handleOpenCreate}>
                Tambah Kegiatan Manual
              </CustomButton>
            )}
            {currentUser?.role === 'ADMIN' && (
              <div className="flex items-center gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 max-w-sm">
                <Lightbulb className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Kegiatan dibuat otomatis dari Surat Masuk yang disetujui Kepala Humas.</span>
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-4 border-t border-slate-100">
            <SearchBox
              value={searchQuery}
              onChange={(val) => { setSearchQuery(val); setCurrentPage(1); }}
              placeholder="Cari kegiatan, lokasi, kategori, atau PIC..."
              className="w-full sm:w-80 md:w-96"
            />
            <FilterDropdown
              options={[
                { value: 'AKAN_DATANG', label: 'Akan Datang' },
                { value: 'SEDANG_BERLANGSUNG', label: 'Sedang Berlangsung' },
                { value: 'MENUNGGU_PERSETUJUAN_AKHIR', label: 'Menunggu Persetujuan Akhir' },
                { value: 'SELESAI', label: 'Selesai' },
                { value: 'DIKEMBALIKAN', label: 'Dikembalikan / Revisi' },
                { value: 'DIBATALKAN', label: 'Dibatalkan' },
              ]}
              value={statusFilter}
              onChange={(val) => { setStatusFilter(val); setCurrentPage(1); }}
              placeholder="Semua Status"
            />
          </div>
        </div>

        {/* Table */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <DataTable
            compact
            columns={columns}
            data={paginatedActivities}
            emptyMessage="Tidak ada kegiatan yang cocok dengan kriteria pencarian Anda."
          />
          <PaginationBar
            currentPage={currentPage}
            totalPages={totalPages || 1}
            totalItems={filteredActivities.length}
            onPageChange={setCurrentPage}
            itemName="kegiatan"
          />
        </div>
      </div>

      {/* ═══════════════ CREATE MANUAL ACTIVITY MODAL ═══════════════ */}
      <CustomModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Tambah Kegiatan Manual"
        subtitle="Form khusus kegiatan internal yang tidak melalui surat masuk (Contoh: Rapat Internal, Syuting, Liputan Rutin)"
        maxWidth="6xl"
      >
        <form id="create-form" onSubmit={handleCreateSubmit} className="space-y-5 text-[12px]">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
            {/* LEFT COLUMN: Informasi Jadwal + Penugasan Anggota */}
            <div className="flex flex-col gap-5 min-w-0">
              <div className="bg-[#F8FAFC] border border-slate-200/80 rounded-2xl p-5 space-y-4 min-w-0">
                <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-[#003D58]">
                  Informasi &amp; Jadwal Kegiatan
                </h4>

                {/* Row 1: Judul Kegiatan */}
                <div>
                  <label className={labelCls}>
                    Judul Kegiatan <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.title}
                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                    placeholder="Contoh: Liputan Kunjungan Kerja Pimpinan..."
                    className={inputCls}
                  />
                </div>

                {/* Row 2: Kategori & Personel PIC */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className={labelCls}>
                      Kategori <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        required
                        value={formData.category}
                        onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                        onFocus={() => setShowCreateSuggestions(true)}
                        onBlur={() => setTimeout(() => setShowCreateSuggestions(false), 200)}
                        placeholder="Pilih / Ketik Kategori"
                        className={inputCls}
                      />
                      {showCreateSuggestions && categories.length > 0 && (
                        <div className="absolute z-50 w-full mt-1 bg-white border border-[#E2E8F0] rounded-xl shadow-lg max-h-40 overflow-y-auto">
                          {categories
                            .filter((cat) => cat.toLowerCase().includes(formData.category.toLowerCase()))
                            .map((cat) => (
                              <button
                                key={cat}
                                type="button"
                                onClick={() => {
                                  setFormData({ ...formData, category: cat });
                                  setShowCreateSuggestions(false);
                                }}
                                className="w-full text-left px-4 py-2 text-[12px] hover:bg-slate-50 text-slate-700 transition-colors cursor-pointer"
                              >
                                {cat}
                              </button>
                            ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className={labelCls}>
                      Personel PIC <span className="text-red-500">*</span>
                    </label>
                    <FilterDropdown
                      value={formData.picId ? String(formData.picId) : ''}
                      onChange={(val) => setFormData({ ...formData, picId: Number(val) })}
                      options={picOptions.map((u) => ({
                        value: String(u.id),
                        label: u.fullName,
                      }))}
                      placeholder="Pilih PIC Lapangan"
                      icon={false}
                      allowClear={false}
                      className="w-full"
                    />
                  </div>
                </div>

                {/* Row 3: Tanggal & Waktu Pelaksanaan */}
                <div className="grid grid-cols-1 sm:grid-cols-[1.35fr_0.9fr_0.9fr] gap-3">
                  <CustomDatePicker
                    label="Tanggal Pelaksanaan"
                    required
                    value={formData.date}
                    onChange={(val) => setFormData({ ...formData, date: val })}
                  />
                  <CustomTimePicker
                    label="Mulai (WIB)"
                    value={formData.startTime}
                    onChange={(val) => setFormData({ ...formData, startTime: val })}
                  />
                  <CustomTimePicker
                    label="Selesai (WIB)"
                    value={formData.endTime}
                    onChange={(val) => setFormData({ ...formData, endTime: val })}
                  />
                </div>

                <div>
                  <label className={labelCls}>Deskripsi / Catatan Tugas</label>
                  <textarea
                    rows={4}
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    placeholder="Tuliskan detail instruksi atau kebutuhan perlengkapan..."
                    className={textareaCls}
                  />
                </div>
              </div>

              {renderMemberSection()}
            </div>

            {/* RIGHT COLUMN: Lokasi & Radius Presensi GPS */}
            <div className="bg-[#F8FAFC] border border-slate-200/80 rounded-2xl p-5 flex flex-col min-w-0">
              <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-[#003D58] mb-3.5">
                Lokasi &amp; Radius Presensi GPS
              </h4>
              <StreetSearchInput
                label="Cari Jalan & Lokasi Kegiatan"
                required
                value={formData.location}
                placeholder="Ketik nama gedung, ruang, atau alamat lokasi..."
                latitude={formData.latitude}
                longitude={formData.longitude}
                radius={formData.radius}
                onRadiusChange={(rad) => setFormData((prev) => ({ ...prev, radius: rad }))}
                onChange={(loc, coords) => {
                  setFormData((prev) => ({
                    ...prev,
                    location: loc,
                    ...(coords ? { latitude: coords.lat, longitude: coords.lng } : {}),
                  }));
                }}
                className="flex-1"
              />
            </div>
          </div>

          <div className="flex justify-end items-center gap-3 pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsCreateOpen(false)}
              className="h-[40px] px-6 bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 text-[12.5px] font-semibold rounded-full transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="h-[40px] px-6 bg-[#003D58] hover:bg-[#002F44] active:bg-[#00263A] text-white text-[12.5px] font-semibold rounded-full shadow-xs shadow-[#003D58]/25 transition-all cursor-pointer flex items-center gap-1.5"
            >
              <span>Simpan Kegiatan</span>
            </button>
          </div>
        </form>
      </CustomModal>

      {/* ═══════════════ EDIT MODAL ═══════════════ */}
      <CustomModal
        isOpen={isEditOpen}
        onClose={() => setIsEditOpen(false)}
        title="Edit Data Kegiatan"
        subtitle="Perbarui informasi jadwal, lokasi presensi GPS, atau penugasan tim kegiatan."
        maxWidth="6xl"
      >
        <form id="edit-form" onSubmit={handleEditSubmit} className="space-y-5 text-[12px]">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
            {/* LEFT COLUMN */}
            <div className="flex flex-col gap-5 min-w-0">
              <div className="bg-[#F8FAFC] border border-slate-200/80 rounded-2xl p-5 space-y-4 min-w-0">
                <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-[#003D58]">
                  Informasi &amp; Jadwal Kegiatan
                </h4>

                <div>
                  <label className={labelCls}>
                    Judul Kegiatan <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.title}
                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                    className={inputCls}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className={labelCls}>
                      Kategori <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        required
                        value={formData.category}
                        onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                        onFocus={() => setShowEditSuggestions(true)}
                        onBlur={() => setTimeout(() => setShowEditSuggestions(false), 200)}
                        placeholder="Pilih / Ketik Kategori"
                        className={inputCls}
                      />
                      {showEditSuggestions && categories.length > 0 && (
                        <div className="absolute z-50 w-full mt-1 bg-white border border-[#E2E8F0] rounded-xl shadow-lg max-h-40 overflow-y-auto">
                          {categories
                            .filter((cat) => cat.toLowerCase().includes(formData.category.toLowerCase()))
                            .map((cat) => (
                              <button
                                key={cat}
                                type="button"
                                onClick={() => {
                                  setFormData({ ...formData, category: cat });
                                  setShowEditSuggestions(false);
                                }}
                                className="w-full text-left px-4 py-2 text-[12px] hover:bg-slate-50 text-slate-700 transition-colors cursor-pointer"
                              >
                                {cat}
                              </button>
                            ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className={labelCls}>
                      Personel PIC <span className="text-red-500">*</span>
                    </label>
                    <FilterDropdown
                      value={formData.picId ? String(formData.picId) : ''}
                      onChange={(val) => setFormData({ ...formData, picId: Number(val) })}
                      options={picOptions.map((u) => ({
                        value: String(u.id),
                        label: u.fullName,
                      }))}
                      placeholder="Pilih PIC Lapangan"
                      icon={false}
                      allowClear={false}
                      className="w-full"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-[1.35fr_0.9fr_0.9fr] gap-3">
                  <CustomDatePicker
                    label="Tanggal Pelaksanaan"
                    required
                    value={formData.date}
                    onChange={(val) => setFormData({ ...formData, date: val })}
                  />
                  <CustomTimePicker
                    label="Mulai (WIB)"
                    value={formData.startTime}
                    onChange={(val) => setFormData({ ...formData, startTime: val })}
                  />
                  <CustomTimePicker
                    label="Selesai (WIB)"
                    value={formData.endTime}
                    onChange={(val) => setFormData({ ...formData, endTime: val })}
                  />
                </div>

                <div>
                  <label className={labelCls}>Deskripsi / Catatan Tugas</label>
                  <textarea
                    rows={4}
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    placeholder="Tuliskan detail instruksi atau kebutuhan perlengkapan..."
                    className={textareaCls}
                  />
                </div>
              </div>

              {renderMemberSection()}
            </div>

            {/* RIGHT COLUMN */}
            <div className="bg-[#F8FAFC] border border-slate-200/80 rounded-2xl p-5 flex flex-col min-w-0">
              <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-[#003D58] mb-3.5">
                Lokasi &amp; Radius Presensi GPS
              </h4>
              <StreetSearchInput
                label="Cari Jalan & Lokasi Kegiatan"
                required
                value={formData.location}
                placeholder="Ketik nama gedung, ruang, atau alamat lokasi..."
                latitude={formData.latitude}
                longitude={formData.longitude}
                radius={formData.radius}
                onRadiusChange={(rad) => setFormData((prev) => ({ ...prev, radius: rad }))}
                onChange={(loc, coords) => {
                  setFormData((prev) => ({
                    ...prev,
                    location: loc,
                    ...(coords ? { latitude: coords.lat, longitude: coords.lng } : {}),
                  }));
                }}
                className="flex-1"
              />
            </div>
          </div>

          <div className="flex justify-end items-center gap-3 pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsEditOpen(false)}
              className="h-[40px] px-6 bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 text-[12.5px] font-semibold rounded-full transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="h-[40px] px-6 bg-[#003D58] hover:bg-[#002F44] active:bg-[#00263A] text-white text-[12.5px] font-semibold rounded-full shadow-xs shadow-[#003D58]/25 transition-all cursor-pointer flex items-center gap-1.5"
            >
              <span>Simpan Perubahan</span>
            </button>
          </div>
        </form>
      </CustomModal>

      {/* ═══════════════ ADD MEMBER MODAL ═══════════════ */}
      <CustomModal
        isOpen={isAddMemberOpen}
        onClose={() => setIsAddMemberOpen(false)}
        title="Pilih Anggota Tim"
        subtitle="Pilih anggota yang akan ditugaskan pada kegiatan ini."
        maxWidth="sm"
      >
        <div className="space-y-2 max-h-72 overflow-y-auto">
          {availableForMember.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-6 italic">
              Semua anggota sudah ditambahkan atau tidak tersedia.
            </p>
          ) : (
            availableForMember.map((user) => (
              <button
                key={user.id}
                type="button"
                onClick={() => {
                  handleAddMember(user.id);
                  setIsAddMemberOpen(false);
                }}
                className="w-full flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50 transition-all group"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-blue-100 text-[#003D58] font-bold text-sm flex items-center justify-center shrink-0">
                    {user.fullName.substring(0, 2).toUpperCase()}
                  </div>
                  <div className="text-left">
                    <p className="font-semibold text-slate-800 text-sm">{user.fullName}</p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-[#003D58] transition-colors" />
              </button>
            ))
          )}
        </div>
        <div className="pt-3 border-t border-slate-100 flex justify-end">
          <CustomButton variant="outline" onClick={() => setIsAddMemberOpen(false)}>Tutup</CustomButton>
        </div>
      </CustomModal>

      {/* ═══════════════ DETAIL DRAWER ═══════════════ */}
      <CustomDrawer
        isOpen={isDetailOpen}
        onClose={() => setIsDetailOpen(false)}
        title="Detail Kegiatan Kehumasan"
        subtitle={selectedActivity ? `ID: #${selectedActivity.id}` : ''}
      >
        {selectedActivity && (
          <div className="space-y-6">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="bg-slate-100 text-slate-700 text-xs font-bold px-2.5 py-1 rounded-md">
                  {selectedActivity.category}
                </span>
                <StatusBadge status={getDisplayStatus(selectedActivity)} />
              </div>
              <h3 className="text-lg font-bold text-slate-900 leading-snug">{selectedActivity.title}</h3>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
              {[
                { icon: Calendar, label: 'Tanggal', value: formatDateID(selectedActivity.date) },
                { icon: Clock, label: 'Waktu', value: `${selectedActivity.startTime} - ${selectedActivity.endTime} WIB` },
                { icon: MapPin, label: 'Lokasi', value: selectedActivity.location },
                { icon: UserIcon, label: 'PIC Bertugas', value: selectedActivity.pic.fullName },
              ].map(({ icon: Icon, label, value }) => (
                <div key={label} className="flex items-center gap-3 text-slate-700">
                  <Icon className="w-4 h-4 text-[#003D58] shrink-0" />
                  <div><span className="font-semibold">{label}: </span><span>{value}</span></div>
                </div>
              ))}
            </div>

            <div>
              <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Deskripsi & Catatan Tugas</h4>
              <p className="text-xs sm:text-sm text-slate-700 bg-white p-4 rounded-xl border border-slate-200 leading-relaxed">
                {selectedActivity.description || 'Tidak ada catatan tambahan.'}
              </p>
            </div>

            <div>
              <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Anggota Tim</h4>
              {(selectedActivity.members ?? []).length > 0 ? (
                <div className="space-y-2">
                  {(selectedActivity.members ?? []).map((m) => (
                    <div key={m.id} className="flex items-center justify-between p-3 rounded-xl bg-blue-50/50 border border-blue-100 text-xs">
                      <span className="font-semibold text-slate-800">{m.user.fullName}</span>
                      <span className="bg-blue-100 text-[#003D58] font-semibold px-2.5 py-1 rounded-lg">{m.role}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400 italic">Belum ada penugasan anggota.</p>
              )}
            </div>

            <div>
              <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Dokumentasi dari Tim</h4>
              {(() => {
                const docLinks = (selectedActivity.media ?? []).filter((m) => m.fileType === 'application/link');
                if (docLinks.length === 0) {
                  return <p className="text-xs text-slate-400 italic">Belum ada dokumentasi yang dikirim tim.</p>;
                }
                return (
                  <div className="space-y-2">
                    {docLinks.map((doc) => (
                      <div key={doc.id} className="flex items-center justify-between p-3 rounded-xl bg-blue-50 border border-blue-100 text-xs gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-800 truncate">{doc.uploader?.fullName ?? 'Tim Lapangan'}</p>
                          <a href={doc.fileUrl} target="_blank" rel="noopener noreferrer" className="text-[#003D58] hover:underline truncate block max-w-[220px]">{doc.fileUrl}</a>
                        </div>
                        <a href={doc.fileUrl} target="_blank" rel="noopener noreferrer" className="shrink-0 p-1.5 rounded-lg bg-blue-100 text-[#003D58] hover:bg-blue-200 transition-colors" title="Buka Link">
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>

            <div className="pt-4 border-t border-slate-100 flex flex-wrap justify-end gap-2">
              {selectedActivity.status !== 'SELESAI' && selectedActivity.status !== 'DIBATALKAN' && currentUser?.role === 'SUPER_ADMIN' && (
                <CustomButton variant="primary" size="sm" icon={CheckCircle} onClick={handleMarkSelesai}>
                  Tandai Selesai
                </CustomButton>
              )}
              {selectedActivity.status !== 'DIBATALKAN' && selectedActivity.status !== 'SELESAI' && currentUser?.role === 'SUPER_ADMIN' && (
                <CustomButton variant="danger" size="sm" onClick={handleBatalkan}>
                  Batalkan Kegiatan
                </CustomButton>
              )}
              {currentUser?.role === 'SUPER_ADMIN' && (
                <CustomButton variant="secondary" size="sm" onClick={() => { setIsDetailOpen(false); handleOpenEdit(selectedActivity); }}>
                  Edit Kegiatan
                </CustomButton>
              )}
              <CustomButton variant="outline" size="sm" onClick={() => setIsDetailOpen(false)}>Tutup</CustomButton>
            </div>
          </div>
        )}
      </CustomDrawer>

      {/* ═══════════════ DELETE MODAL ═══════════════ */}
      <CustomModal isOpen={isDeleteOpen} onClose={() => setIsDeleteOpen(false)} title="Konfirmasi Hapus Kegiatan" maxWidth="sm">
        <div className="text-center py-2 space-y-4">
          <div className="w-12 h-12 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-800">Hapus &quot;{selectedActivity?.title}&quot;?</p>
            <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">Tindakan ini akan menghapus jadwal kegiatan secara permanen dan tidak dapat dibatalkan.</p>
          </div>
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
            <CustomButton variant="outline" onClick={() => setIsDeleteOpen(false)}>Batal</CustomButton>
            <CustomButton variant="danger" onClick={handleDeleteConfirm}>Ya, Hapus</CustomButton>
          </div>
        </div>
      </CustomModal>

      {/* ═══════════════ CANCEL CONFIRMATION MODAL ═══════════════ */}
      <ConfirmModal
        isOpen={isCancelModalOpen}
        onClose={() => setIsCancelModalOpen(false)}
        onConfirm={handleConfirmBatalkan}
        title="Konfirmasi Pembatalan Kegiatan"
        message={
          <>
            Apakah Anda yakin ingin membatalkan kegiatan{' '}
            <strong className="text-slate-900">&quot;{selectedActivity?.title}&quot;</strong>?
            Tindakan ini tidak dapat diurungkan.
          </>
        }
        confirmText="Ya, Batalkan Kegiatan"
        cancelText="Kembali"
        variant="danger"
        isLoading={isCancelling}
      />
    </AdminLayout>
  );
}
