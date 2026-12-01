import { EquipmentLoan } from '@/types';

export const LOAN_PERIOD_OPTIONS = [
  { value: 'HARI_INI', label: 'Hari Ini' },
  { value: 'MINGGU_INI', label: 'Minggu Ini' },
  { value: 'BULAN_INI', label: 'Bulan Ini' },
  { value: 'CUSTOM', label: 'Pilih Tanggal...' },
];

function toLocalYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getLoanPeriodBounds(
  period: string,
  customStart: string,
  customEnd: string,
): { start: string; end: string } {
  if (!period) return { start: '', end: '' };
  const now = new Date();
  if (period === 'HARI_INI') {
    const today = toLocalYmd(now);
    return { start: today, end: today };
  }
  if (period === 'MINGGU_INI') {
    const day = now.getDay();
    const diffToMonday = day === 0 ? -6 : 1 - day;
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday);
    const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
    return { start: toLocalYmd(monday), end: toLocalYmd(sunday) };
  }
  if (period === 'BULAN_INI') {
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return { start: toLocalYmd(first), end: toLocalYmd(last) };
  }
  if (period === 'CUSTOM') {
    return { start: customStart, end: customEnd };
  }
  return { start: '', end: '' };
}

export function matchesLoanSearch(loan: EquipmentLoan, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;

  const itemFields =
    loan.items?.flatMap((item) => [item.equipment?.name, item.equipment?.code]) ?? [];

  return [
    loan.borrowerName,
    loan.borrowerPhone,
    loan.activity?.title,
    loan.purpose,
    (loan as EquipmentLoan & { equipmentName?: string }).equipmentName,
    ...itemFields,
  ].some((field) => (field ?? '').toLowerCase().includes(q));
}

export function matchesLoanPeriod(
  loan: EquipmentLoan,
  bounds: { start: string; end: string },
): boolean {
  if (!bounds.start && !bounds.end) return true;
  const borrowDay = (loan.borrowDate || '').split('T')[0];
  if (!borrowDay) return false;
  if (bounds.start && borrowDay < bounds.start) return false;
  if (bounds.end && borrowDay > bounds.end) return false;
  return true;
}
