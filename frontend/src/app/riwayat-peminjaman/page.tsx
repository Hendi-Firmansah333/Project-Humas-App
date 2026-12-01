'use client';

import React, { useState, useEffect } from 'react';
import AdminLayout from '@/components/layout/AdminLayout';
import {
  DataTable,
  Column,
  StatusBadge,
  SearchBox,
  FilterDropdown,
  CustomButton,
  CustomModal,
  CustomDatePicker,
  PaginationBar,
  TableSkeleton,
} from '@/components/common';
import {
  Eye,
  RotateCcw,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { EquipmentLoan } from '@/types';
import { formatDateID } from '@/utils/formatters';
import {
  LOAN_PERIOD_OPTIONS,
  getLoanPeriodBounds,
  matchesLoanPeriod,
  matchesLoanSearch,
} from '@/utils/loan-filters';
import { toast } from 'sonner';
import { loanService } from '@/services';

export default function EquipmentLoanHistoryPage() {
  const [loans, setLoans] = useState<EquipmentLoan[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [periodFilter, setPeriodFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 8;

  // Modals
  const [selectedLoan, setSelectedLoan] = useState<EquipmentLoan | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);

  const loadHistory = async () => {
    setLoading(true);
    try {
      const data = await loanService.getHistory();
      setLoans(Array.isArray(data) ? data : []);
    } catch {
      toast.error('Gagal memuat riwayat peminjaman.');
      setLoans([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, []);

  const getEquipmentNames = (item: EquipmentLoan) => {
    if (item.items && item.items.length > 0) {
      return item.items.map((i) => `${i.equipment?.name || 'Alat'} x${i.quantity}`).join(', ');
    }
    return (item as any).equipmentName || '-';
  };

  const periodBounds = getLoanPeriodBounds(periodFilter, startDate, endDate);
  const hasFilter = Boolean(searchQuery.trim() || periodFilter || startDate || endDate);

  const filteredLoans = loans.filter((item) => {
    const matchStatus = item.status === 'SELESAI';
    const matchSearch = matchesLoanSearch(item, searchQuery);
    const matchPeriod = matchesLoanPeriod(item, periodBounds);
    return matchStatus && matchSearch && matchPeriod;
  });

  const totalPages = Math.ceil(filteredLoans.length / itemsPerPage);
  const paginatedLoans = filteredLoans.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage,
  );

  const handleRestore = async (item: EquipmentLoan) => {
    try {
      await loanService.restore(item.id);
      toast.success(`Peminjaman "${getEquipmentNames(item)}" berhasil diaktifkan kembali!`);
      await loadHistory();
    } catch {
      toast.error('Gagal mengaktifkan kembali peminjaman.');
    }
  };

  const handleOpenDelete = (item: EquipmentLoan) => {
    setSelectedLoan(item);
    setIsDeleteOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!selectedLoan) return;
    try {
      await loanService.remove(selectedLoan.id);
      setIsDeleteOpen(false);
      toast.success(`Riwayat peminjaman "${getEquipmentNames(selectedLoan)}" berhasil dihapus.`);
      await loadHistory();
    } catch {
      toast.error('Gagal menghapus riwayat peminjaman.');
    }
  };

  const columns: Column<EquipmentLoan>[] = [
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
      key: 'borrowerName',
      header: 'Nama Peminjam',
      render: (item) => (
        <span className="font-semibold text-slate-800 truncate max-w-[140px] block" title={item.borrowerName}>{item.borrowerName}</span>
      ),
    },
    {
      key: 'borrowerPhone',
      header: 'Nomor HP',
      render: (item) => <span className="text-slate-600 text-xs whitespace-nowrap">{item.borrowerPhone}</span>,
    },
    {
      key: 'equipmentName',
      header: 'Barang Dipinjam',
      render: (item) => <span className="font-medium text-slate-800 text-xs truncate max-w-[150px] block" title={getEquipmentNames(item)}>{getEquipmentNames(item)}</span>,
    },
    {
      key: 'borrowDate',
      header: 'Tanggal Pinjam',
      render: (item) => (
        <span className="text-slate-600 text-xs">{formatDateID(item.borrowDate.split('T')[0])}</span>
      ),
    },
    {
      key: 'returnDate',
      header: 'Batas Kembali',
      render: (item) => (
        <span className="text-slate-600 text-xs">{formatDateID(item.returnDate.split('T')[0])}</span>
      ),
    },
    {
      key: 'actualReturnDate',
      header: 'Dikembalikan Pada',
      render: (item) => (
        <span className="text-emerald-700 font-medium text-xs">
          {item.actualReturnDate ? formatDateID(item.actualReturnDate.split('T')[0]) : '-'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (item) => <StatusBadge status={item.status} />,
    },
    {
      key: 'actions',
      header: 'Detail',
      render: (item) => (
        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={() => {
              setSelectedLoan(item);
              setIsDetailOpen(true);
            }}
            className="p-1.5 rounded-lg text-slate-400 hover:text-[#003D58] hover:bg-sky-50 transition-colors cursor-pointer"
            title="Lihat Detail"
          >
            <Eye className="w-4 h-4" />
          </button>
        </div>
      ),
      className: 'w-20 text-center',
    },
  ];

  if (loading) {
    return (
      <AdminLayout title="Riwayat Peminjaman Inventaris">
        <TableSkeleton rows={5} />
      </AdminLayout>
    );
  }

  return (
    <AdminLayout title="Riwayat Peminjaman Inventaris">
      <div className="space-y-5">
        {/* Header Banner & Table Controls */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-4">
          <div>
            <h1 className="text-lg font-bold text-slate-900 tracking-tight">Riwayat Pengembalian Inventaris</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Daftar peminjaman barang dan alat multimedia yang telah selesai dikembalikan.
            </p>
          </div>

          {/* Filters */}
          <div className="space-y-3 pt-4 border-t border-slate-100">
            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3">
              <SearchBox
                value={searchQuery}
                onChange={(val) => {
                  setSearchQuery(val);
                  setCurrentPage(1);
                }}
                placeholder="Cari peminjam, kegiatan, atau alat..."
                className="w-full sm:w-80 md:w-96"
              />
              <FilterDropdown
                placeholder="Semua Periode"
                value={periodFilter}
                onChange={(val) => {
                  setPeriodFilter(val);
                  if (val !== 'CUSTOM') {
                    setStartDate('');
                    setEndDate('');
                  }
                  setCurrentPage(1);
                }}
                options={LOAN_PERIOD_OPTIONS}
                className="w-full sm:w-44"
              />
              {hasFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setPeriodFilter('');
                    setStartDate('');
                    setEndDate('');
                    setCurrentPage(1);
                  }}
                  className="h-[40px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600 transition-colors cursor-pointer shrink-0"
                >
                  Reset
                </button>
              )}
            </div>

            {periodFilter === 'CUSTOM' && (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3 pt-1">
                <CustomDatePicker
                  label="Dari Tanggal Pinjam"
                  value={startDate}
                  maxDate={endDate || undefined}
                  placeholder="Pilih tanggal mulai..."
                  onChange={(val) => {
                    setStartDate(val);
                    setCurrentPage(1);
                  }}
                  className="w-full sm:w-56"
                />
                <CustomDatePicker
                  label="Sampai Tanggal Pinjam"
                  value={endDate}
                  minDate={startDate || undefined}
                  placeholder="Pilih tanggal akhir..."
                  onChange={(val) => {
                    setEndDate(val);
                    setCurrentPage(1);
                  }}
                  className="w-full sm:w-56"
                />
              </div>
            )}
          </div>
        </div>

        {/* Loan History Table Card */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <DataTable
            compact
            columns={columns}
            data={paginatedLoans}
            emptyMessage={hasFilter ? 'Tidak ada riwayat peminjaman yang sesuai dengan filter.' : 'Tidak ada riwayat peminjaman.'}
          />
          <PaginationBar
            currentPage={currentPage}
            totalPages={totalPages || 1}
            totalItems={filteredLoans.length}
            onPageChange={setCurrentPage}
            itemName="riwayat"
          />
        </div>
      </div>

      {/* Detail Loan Modal */}
      <CustomModal
        isOpen={isDetailOpen}
        onClose={() => setIsDetailOpen(false)}
        title="Detail Peminjaman Selesai"
        maxWidth="sm"
      >
        {selectedLoan && (
          <div className="space-y-4 text-xs">
            <div>
              <StatusBadge status={selectedLoan.status} />
              <h4 className="font-bold text-sm text-slate-900 mt-2">{getEquipmentNames(selectedLoan)}</h4>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-slate-700">
              <p><strong>Peminjam:</strong> {selectedLoan.borrowerName}</p>
              <p><strong>Nomor HP:</strong> {selectedLoan.borrowerPhone}</p>
              <p><strong>Keperluan:</strong> {selectedLoan.purpose}</p>
              <p><strong>Tanggal Pinjam:</strong> {formatDateID(selectedLoan.borrowDate.split('T')[0])}</p>
              <p><strong>Batas Kembali:</strong> {formatDateID(selectedLoan.returnDate.split('T')[0])}</p>
              <p className="text-emerald-700 font-semibold">
                <strong>Tanggal Dikembalikan:</strong> {selectedLoan.actualReturnDate ? formatDateID(selectedLoan.actualReturnDate.split('T')[0]) : '-'}
              </p>
            </div>

            <div className="flex justify-end pt-3 border-t border-slate-100">
              <CustomButton variant="primary" size="sm" onClick={() => setIsDetailOpen(false)}>
                Tutup
              </CustomButton>
            </div>
          </div>
        )}
      </CustomModal>
    </AdminLayout>
  );
}
