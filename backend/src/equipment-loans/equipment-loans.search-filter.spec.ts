import { LoanStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { EquipmentLoansService } from './equipment-loans.service';

describe('EquipmentLoans Search & Filter', () => {
  let service: EquipmentLoansService;
  let prisma: any;

  beforeEach(() => {
    prisma = {
      equipment: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
      },
      equipmentLoan: {
        findMany: jest.fn(),
      },
      equipmentLoanItem: {
        findMany: jest.fn(),
      },
    };
    service = new EquipmentLoansService(prisma as unknown as PrismaService);
  });

  it('filters equipment by category, condition, and usageStatus', async () => {
    const items = [
      { id: 1, name: 'Kamera Sony A7', code: 'CAM-01', category: 'Kamera & Audio', condition: 'BAIK', total: 2, broken: 0, status: 'AKTIF' },
      { id: 2, name: 'Mic Wireless', code: 'MIC-01', category: 'Kamera & Audio', condition: 'RUSAK_RINGAN', total: 2, broken: 2, status: 'AKTIF' },
      { id: 3, name: 'Tripod Manfrotto', code: 'TRP-01', category: 'Pencahayaan & Tripod', condition: 'BAIK', total: 1, broken: 0, status: 'AKTIF' },
    ];
    prisma.equipment.findMany.mockResolvedValue(items);
    prisma.equipment.findFirst.mockImplementation(({ where }: any) =>
      Promise.resolve(items.find((i) => i.id === where.id)),
    );
    prisma.equipmentLoanItem.findMany.mockImplementation((arg: any) => {
      // Simulate item 3 currently borrowed (1 of 1), others 0 borrowed
      if (arg?.where?.equipmentId === 3) {
        if (arg?.include) {
          return Promise.resolve([
            {
              quantity: 1,
              returnedQuantity: 0,
              loan: {
                id: 99,
                borrowerName: 'Budi',
                borrowerPhone: '08123',
                purpose: 'Liputan',
                borrowDate: new Date('2026-12-01'),
                returnDate: new Date('2026-12-02'),
                status: LoanStatus.SEDANG_DIPINJAM,
                activity: null,
              },
            },
          ]);
        }
        return Promise.resolve([{ quantity: 1, returnedQuantity: 0 }]);
      }
      return Promise.resolve([]);
    });

    const result = await service.findAllEquipment('Kamera', true, {
      category: 'Kamera & Audio',
      condition: 'RUSAK',
      usageStatus: 'RUSAK_TIDAK_TERSEDIA',
    });

    expect(prisma.equipment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          category: 'Kamera & Audio',
          condition: { in: ['RUSAK_RINGAN', 'RUSAK_BERAT'] },
        }),
      }),
    );
    expect(result).toHaveLength(1);
    expect(result[0].code).toBe('MIC-01');
    expect(result[0].usageStatus).toBe('RUSAK_TIDAK_TERSEDIA');
  });

  it('builds OR query covering borrower, activity, purpose, equipment name and code for loans search', async () => {
    prisma.equipmentLoan.findMany
      .mockResolvedValueOnce([]) // syncStatus
      .mockResolvedValueOnce([]); // findMany loans

    await service.findAll({
      search: 'Wisuda',
      status: LoanStatus.SEDANG_DIPINJAM,
      startDate: '2026-12-01',
      endDate: '2026-12-31',
    });

    const secondCall = prisma.equipmentLoan.findMany.mock.calls[1][0];
    expect(secondCall.where.status).toBe(LoanStatus.SEDANG_DIPINJAM);
    expect(secondCall.where.borrowDate).toBeDefined();
    expect(secondCall.where.OR).toEqual(
      expect.arrayContaining([
        { borrowerName: { contains: 'Wisuda', mode: 'insensitive' } },
        { purpose: { contains: 'Wisuda', mode: 'insensitive' } },
        { activity: { title: { contains: 'Wisuda', mode: 'insensitive' } } },
        { items: { some: { equipment: { name: { contains: 'Wisuda', mode: 'insensitive' } } } } },
        { items: { some: { equipment: { code: { contains: 'Wisuda', mode: 'insensitive' } } } } },
      ]),
    );
  });
});
