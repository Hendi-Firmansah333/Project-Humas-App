import { Injectable, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateActivityDto } from './dto/create-activity.dto';
import { UpdateActivityDto } from './dto/update-activity.dto';
import { CheckInDto } from './dto/check-in.dto';
import { DocumentationDto } from './dto/documentation.dto';
import { ActivityStatus, CheckInStatus, NotificationType, Role, UserStatus } from '@prisma/client';
import { buildPaginatedResult, parsePagination } from '../common/utils/pagination.util';
import { mapActivityForMobile } from '../common/mappers/mobile.mapper';
import { RealtimeEventsService } from '../events/realtime-events.service';
import { PushNotificationService } from '../notifications/push-notification.service';
import { buildWibDateTime, formatWibTimeLabel } from '../common/utils/wib-time.util';

@Injectable()
export class ActivitiesService {
  private lastSyncAt = 0;
  private syncPromise: Promise<void> | null = null;
  private static readonly SYNC_TTL_MS = 15000;

  constructor(
    private prisma: PrismaService,
    private eventsService: RealtimeEventsService,
    private pushService: PushNotificationService,
  ) {}

  private activityInclude = {
    pic: { select: { id: true, fullName: true, username: true, roleLabel: true, avatar: true } },
    validatedBy: { select: { id: true, fullName: true, roleLabel: true } },
    members: {
      include: {
        user: { select: { id: true, fullName: true, username: true, roleLabel: true, avatar: true } },
      },
      orderBy: { createdAt: 'asc' as const },
    },
    media: {
      where: { deletedAt: null },
      orderBy: { createdAt: 'asc' as const },
      select: {
        id: true,
        fileName: true,
        fileUrl: true,
        fileType: true,
        fileSize: true,
        createdAt: true,
        uploader: { select: { id: true, fullName: true } },
      },
    },
    attendances: {
      orderBy: { checkInTime: 'asc' as const },
      include: {
        user: { select: { id: true, fullName: true } },
      },
    },
    surat: {
      select: {
        id: true,
        letterNumber: true,
        letterDate: true,
        receivedDate: true,
        sender: true,
        institution: true,
        subject: true,
        destination: true,
        fileUrl: true,
      },
    },
    loans: {
      where: { deletedAt: null },
      include: {
        items: {
          include: {
            equipment: {
              select: { id: true, name: true, code: true, category: true, brand: true, photoUrl: true, condition: true },
            },
          },
        },
      },
    },
  };

  private async notifySuperAdmins(
    title: string,
    message: string,
    link: string,
    type: NotificationType = NotificationType.INFO,
  ) {
    const superAdmins = await this.prisma.user.findMany({
      where: { role: Role.SUPER_ADMIN, status: UserStatus.AKTIF, deletedAt: null },
      select: { id: true },
    });

    if (superAdmins.length === 0) return;

    await this.prisma.notification.createMany({
      data: superAdmins.map((u) => ({
        userId: u.id,
        title,
        message,
        type,
        link,
      })),
    });
  }

  private async syncStatus() {
    const nowMs = Date.now();
    if (nowMs - this.lastSyncAt < ActivitiesService.SYNC_TTL_MS) {
      return;
    }
    if (this.syncPromise) {
      return this.syncPromise;
    }

    this.syncPromise = this.runSyncStatus().finally(() => {
      this.syncPromise = null;
      this.lastSyncAt = Date.now();
    });
    return this.syncPromise;
  }

  private async runSyncStatus() {
    const activities = await this.prisma.activity.findMany({
      where: {
        status: {
          in: [
            ActivityStatus.AKAN_DATANG,
            ActivityStatus.DITUGASKAN,
            ActivityStatus.SEDANG_BERLANGSUNG,
            ActivityStatus.MENUNGGU_VERIFIKASI,
          ],
        },
        deletedAt: null,
      },
      select: {
        id: true,
        title: true,
        status: true,
        date: true,
        startTime: true,
        endTime: true,
      },
    });

    const now = new Date();
    const updates: Array<{ id: number; title: string; status: ActivityStatus }> = [];

    for (const activity of activities) {
      let currentStatus = activity.status;

      const startDateTime = buildWibDateTime(activity.date, activity.startTime, '08:00');
      const endDateTime = buildWibDateTime(activity.date, activity.endTime, '17:00', true);

      if (now > endDateTime) {
        currentStatus = ActivityStatus.MENUNGGU_PERSETUJUAN_AKHIR;
      } else if (now >= startDateTime && now <= endDateTime) {
        currentStatus = ActivityStatus.SEDANG_BERLANGSUNG;
      } else {
        currentStatus = ActivityStatus.AKAN_DATANG;
      }

      if (currentStatus !== activity.status) {
        updates.push({ id: activity.id, title: activity.title, status: currentStatus });
      }
    }

    if (updates.length > 0) {
      await Promise.all(
        updates.map((u) =>
          this.prisma.activity.update({
            where: { id: u.id },
            data: { status: u.status },
          }),
        ),
      );
      for (const u of updates) {
        if (u.status === ActivityStatus.MENUNGGU_PERSETUJUAN_AKHIR) {
          await this.notifySuperAdmins(
            'Kegiatan Menunggu Persetujuan Akhir',
            `Kegiatan "${u.title}" telah selesai dilaksanakan dan menunggu persetujuan akhir Kepala Humas.`,
            '/persetujuan?tab=akhir',
          );
        } else {
          await this.prisma.notification.create({
            data: {
              title: 'Status Kegiatan Berubah',
              message: `Status kegiatan "${u.title}" kini berubah menjadi ${u.status}.`,
              type: 'INFO',
              link: `/activities/${u.id}`,
            },
          });
          await this.pushService.sendForNotifications([
            {
              title: 'Status Kegiatan Berubah',
              message: `Status kegiatan "${u.title}" kini berubah menjadi ${u.status}.`,
              type: 'INFO',
              link: `/activities/${u.id}`,
            },
          ]);
        }
      }
      this.eventsService.emitMultiple(['activities', 'notifications'], 'status_synced');
    }
  }

  /**
   * Build member creates — selalu gunakan role default 'Anggota Humas'.
   * Tidak lagi menerima role dari frontend.
   */
  private buildMemberCreates(memberIds?: number[], picId?: number) {
    const resolved: { userId: number; role: string; checkInStatus: CheckInStatus }[] = [];

    if (memberIds?.length) {
      for (const userId of memberIds) {
        if (userId !== picId) {
          resolved.push({
            userId,
            role: 'Anggota Humas',
            checkInStatus: CheckInStatus.MISSED,
          });
        }
      }
    }

    if (picId) {
      const picAlready = resolved.some((m) => m.userId === picId);
      if (!picAlready) {
        resolved.unshift({
          userId: picId,
          role: 'PIC Lapangan',
          checkInStatus: CheckInStatus.MISSED,
        });
      }
    }

    return resolved.length ? resolved : undefined;
  }

  private mobileActivityWhere(userId: number) {
    return {
      OR: [{ picId: userId }, { members: { some: { userId } } }],
    };
  }

  async syncPicMember(activityId: number, picId: number) {
    const existing = await this.prisma.activityMember.findFirst({
      where: { activityId, userId: picId },
    });
    if (!existing) {
      await this.prisma.activityMember.create({
        data: {
          activityId,
          userId: picId,
          role: 'PIC Lapangan',
          checkInStatus: CheckInStatus.MISSED,
        },
      });
    }
  }

  async create(dto: CreateActivityDto, userId?: number) {
    const { memberIds, date, isManual, ...data } = dto;

    // Reject 'members' field with roles — not supported anymore
    const ids = memberIds || [];

    if (ids.includes(dto.picId)) {
      throw new BadRequestException('PIC tidak boleh merangkap sebagai anggota kegiatan.');
    }
    const uniqueMembers = new Set(ids);
    if (uniqueMembers.size !== ids.length) {
      throw new BadRequestException('Daftar anggota tidak boleh berisi anggota duplikat.');
    }

    // Verify PIC is role USER and status AKTIF
    const picUser = await this.prisma.user.findUnique({ where: { id: dto.picId } });
    if (!picUser) throw new NotFoundException('PIC tidak ditemukan.');
    if (picUser.role !== 'USER') {
      throw new BadRequestException('Admin Humas dan Kepala Humas tidak dapat ditugaskan sebagai PIC kegiatan.');
    }
    if (picUser.status !== 'AKTIF') {
      throw new BadRequestException('Akun nonaktif tidak dapat ditugaskan sebagai PIC kegiatan.');
    }

    // Verify all members have role USER and status AKTIF
    if (ids.length > 0) {
      const invalidMembers = await this.prisma.user.findMany({
        where: { id: { in: ids }, role: { not: 'USER' } },
        select: { fullName: true },
      });
      if (invalidMembers.length > 0) {
        const names = invalidMembers.map((m) => m.fullName).join(', ');
        throw new BadRequestException(
          `Admin Humas dan Kepala Humas (${names}) tidak dapat ditugaskan sebagai anggota kegiatan.`,
        );
      }

      const inactiveMembers = await this.prisma.user.findMany({
        where: { id: { in: ids }, status: { not: 'AKTIF' } },
        select: { fullName: true },
      });
      if (inactiveMembers.length > 0) {
        const names = inactiveMembers.map((m) => m.fullName).join(', ');
        throw new BadRequestException(
          `Akun nonaktif (${names}) tidak dapat ditugaskan dalam kegiatan apapun.`,
        );
      }
    }

    const memberCreates = this.buildMemberCreates(memberIds, data.picId);

    // Remove legacy 'members' field from data if present
    const { members: _ignored, ...cleanData } = data as any;

    const startDateTime = buildWibDateTime(date, cleanData.startTime, '08:00');
    const endDateTime = buildWibDateTime(date, cleanData.endTime, '17:00', true);
    const now = new Date();

    let initialStatus: ActivityStatus = ActivityStatus.AKAN_DATANG;
    if (now > endDateTime) {
      initialStatus = ActivityStatus.MENUNGGU_PERSETUJUAN_AKHIR;
    } else if (now >= startDateTime && now <= endDateTime) {
      initialStatus = ActivityStatus.SEDANG_BERLANGSUNG;
    }

    const activity = await this.prisma.activity.create({
      data: {
        ...cleanData,
        date: new Date(date),
        status: initialStatus,
        isManual: isManual !== undefined ? isManual : true,
        members: memberCreates ? { create: memberCreates } : undefined,
      },
      include: this.activityInclude,
    });

    // Create Equipment Loan if equipment items provided
    if (dto.equipmentItems && dto.equipmentItems.length > 0) {
      for (const eqItem of dto.equipmentItems) {
        if (eqItem.quantity <= 0) continue;
        const eq = await this.prisma.equipment.findFirst({
          where: { id: eqItem.equipmentId, deletedAt: null },
        });
        if (!eq) throw new NotFoundException(`Alat ID #${eqItem.equipmentId} tidak ditemukan.`);

        const activeOverlapLoans = await this.prisma.equipmentLoan.findMany({
          where: {
            status: { in: ['SEDANG_DIPINJAM', 'TERLAMBAT'] },
            deletedAt: null,
            items: { some: { equipmentId: eqItem.equipmentId } },
          },
          include: {
            activity: true,
            items: { where: { equipmentId: eqItem.equipmentId } },
          },
        });

        let borrowedInWindow = 0;
        for (const oLoan of activeOverlapLoans) {
          let lStart = new Date(oLoan.borrowDate);
          let lEnd = new Date(oLoan.returnDate);
          if (oLoan.activity) {
            lStart = buildWibDateTime(oLoan.activity.date, oLoan.activity.startTime, '08:00');
            lEnd = buildWibDateTime(oLoan.activity.date, oLoan.activity.endTime, '17:00', true);
          }
          if (startDateTime <= lEnd && endDateTime >= lStart) {
            for (const it of oLoan.items) {
              borrowedInWindow += it.quantity - it.returnedQuantity;
            }
          }
        }

        const broken = eq.broken ?? 0;
        const availableInWindow = Math.max(0, eq.total - broken - borrowedInWindow);

        if (eqItem.quantity > availableInWindow) {
          throw new BadRequestException(
            `Alat "${eq.name}" tidak mencukupi untuk jadwal tersebut. Tersedia: ${availableInWindow} unit, Diminta: ${eqItem.quantity} unit.`,
          );
        }
      }

      const validItems = dto.equipmentItems.filter((i) => i.quantity > 0);
      if (validItems.length > 0) {
        await this.prisma.equipmentLoan.create({
          data: {
            borrowerName: picUser.fullName,
            borrowerPhone: picUser.phone || '-',
            userId: dto.picId,
            purpose: `Peralatan operasional untuk kegiatan: ${activity.title}`,
            borrowDate: startDateTime,
            returnDate: endDateTime,
            status: 'SEDANG_DIPINJAM',
            activityId: activity.id,
            items: {
              create: validItems.map((item) => ({
                equipmentId: item.equipmentId,
                quantity: item.quantity,
                returnedQuantity: 0,
              })),
            },
          },
        });
      }
    }

    const sideEffects: Promise<unknown>[] = [
      this.prisma.notification.create({
        data: {
          title: 'Penugasan Kegiatan Baru',
          message: `Kegiatan "${activity.title}" (Kegiatan Manual / Tanpa Surat) telah dijadwalkan untuk tanggal ${date.split('T')[0]}.`,
          type: 'INFO',
          link: `/activities/${activity.id}`,
        },
      }),
      this.pushService.sendForNotifications([
        {
          title: 'Penugasan Kegiatan Baru',
          message: `Kegiatan "${activity.title}" (Kegiatan Manual / Tanpa Surat) telah dijadwalkan untuk tanggal ${date.split('T')[0]}.`,
          type: 'INFO',
          link: `/activities/${activity.id}`,
        },
      ]),
    ];

    if (userId) {
      sideEffects.push(
        this.prisma.auditLog.create({
          data: {
            userId,
            action: 'CREATE_KEGIATAN_MANUAL',
            entity: 'Activity',
            entityId: String(activity.id),
            newValue: JSON.stringify({ title: activity.title, isManual: true }),
          },
        }),
      );
    }

    await Promise.all(sideEffects);
    this.eventsService.emitMultiple(['activities', 'notifications'], 'created', activity.id);

    return activity;
  }

  private buildWhere(options: {
    status?: ActivityStatus;
    search?: string;
    startDate?: string;
    endDate?: string;
    month?: number;
    year?: number;
    history?: boolean;
  }) {
    const { status, search, startDate, endDate, month, year, history } = options;

    const statusFilter = history
      ? status
        ? { status }
        : { status: ActivityStatus.SELESAI }
      : status
        ? { status }
        : { status: { notIn: [ActivityStatus.SELESAI] } };

    const where: any = {
      deletedAt: null,
      ...statusFilter,
    };

    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' as const } },
        { location: { contains: search, mode: 'insensitive' as const } },
        { description: { contains: search, mode: 'insensitive' as const } },
        { category: { contains: search, mode: 'insensitive' as const } },
        { pic: { fullName: { contains: search, mode: 'insensitive' as const } } },
      ];
    }

    const dateFilter: any = {};
    if (startDate) {
      dateFilter.gte = new Date(startDate);
    }
    if (endDate) {
      const end = new Date(endDate);
      if (endDate.length <= 10) {
        end.setHours(23, 59, 59, 999);
      }
      dateFilter.lte = end;
    }

    if (month || year) {
      let start: Date;
      let end: Date;
      if (year && month) {
        start = new Date(year, month - 1, 1);
        end = new Date(year, month, 0, 23, 59, 59, 999);
      } else if (year) {
        start = new Date(year, 0, 1);
        end = new Date(year, 11, 31, 23, 59, 59, 999);
      } else {
        const currentYear = new Date().getFullYear();
        start = new Date(currentYear, month! - 1, 1);
        end = new Date(currentYear, month!, 0, 23, 59, 59, 999);
      }
      dateFilter.gte = start;
      dateFilter.lte = end;
    }

    if (Object.keys(dateFilter).length > 0) {
      where.date = dateFilter;
    }

    return where;
  }

  async findAllPaginated(query: {
    page?: number;
    pageSize?: number;
    status?: ActivityStatus;
    search?: string;
    startDate?: string;
    endDate?: string;
    month?: number;
    year?: number;
    history?: boolean;
    mobile?: boolean;
    userId?: number;
    role?: string;
  }) {
    await this.syncStatus();

    const { page, pageSize, skip, take } = parsePagination(query);
    const where = {
      ...this.buildWhere({
        status: query.status,
        search: query.search,
        startDate: query.startDate,
        endDate: query.endDate,
        month: query.month,
        year: query.year,
        history: query.history,
      }),
      ...(((query.mobile && query.userId) || (query.role === 'USER' && query.userId))
        ? this.mobileActivityWhere(query.userId)
        : {}),
    };  

    const [rows, total] = await Promise.all([
      this.prisma.activity.findMany({
        where,
        include: this.activityInclude,
        orderBy: { date: 'desc' },
        skip,
        take,
      }),
      this.prisma.activity.count({ where }),
    ]);

    const items = query.mobile
      ? rows.map((row) => mapActivityForMobile(row, !!query.history, query.userId))
      : rows;

    return buildPaginatedResult<typeof items[number]>(items, total, page, pageSize);
  }

  async findOne(id: number, mobile = false, userId?: number, userRole?: Role) {
    await this.syncStatus();

    const activity = await this.prisma.activity.findFirst({
      where: { id, deletedAt: null },
      include: this.activityInclude,
    });

    if (!activity) {
      throw new NotFoundException(`Kegiatan dengan ID #${id} tidak ditemukan.`);
    }

    if (userRole === Role.USER && userId !== undefined) {
      const isAssigned =
        activity.picId === userId ||
        (activity.members as any[]).some((m: any) => m.userId === userId);
      if (!isAssigned) {
        throw new ForbiddenException('Anda tidak ditugaskan pada kegiatan ini.');
      }
    }

    return mobile ? mapActivityForMobile(activity, false, userId) : activity;
  }

  async update(id: number, dto: UpdateActivityDto, userId?: number) {
    const existing = await this.findOne(id) as any;
    const { memberIds, date, ...data } = dto as any;

    const nextPicId = data.picId !== undefined ? data.picId : existing.picId;
    const currentMemberIds = existing.members.map((m: any) => m.userId).filter((uid: number) => uid !== existing.picId);
    const nextMemberIds = memberIds !== undefined ? memberIds : currentMemberIds;

    if (data.picId !== undefined) {
      const picUser = await this.prisma.user.findUnique({ where: { id: data.picId } });
      if (!picUser) throw new NotFoundException('PIC tidak ditemukan.');
      if (picUser.role !== 'USER') {
        throw new BadRequestException('Admin Humas dan Kepala Humas tidak dapat ditugaskan sebagai PIC kegiatan.');
      }
      if (picUser.status !== 'AKTIF') {
        throw new BadRequestException('Akun nonaktif tidak dapat ditugaskan sebagai PIC kegiatan.');
      }
    }

    if (nextMemberIds.includes(nextPicId)) {
      throw new BadRequestException('PIC tidak boleh merangkap sebagai anggota kegiatan.');
    }
    const uniqueMembers = new Set(nextMemberIds);
    if (uniqueMembers.size !== nextMemberIds.length) {
      throw new BadRequestException('Daftar anggota tidak boleh berisi anggota duplikat.');
    }

    // Verify all members have role USER and status AKTIF
    if (nextMemberIds.length > 0) {
      const invalidMembers = await this.prisma.user.findMany({
        where: { id: { in: nextMemberIds }, role: { not: 'USER' } },
        select: { fullName: true },
      });
      if (invalidMembers.length > 0) {
        const names = invalidMembers.map((m) => m.fullName).join(', ');
        throw new BadRequestException(
          `Admin Humas dan Kepala Humas (${names}) tidak dapat ditugaskan sebagai anggota kegiatan.`,
        );
      }

      const inactiveMembers = await this.prisma.user.findMany({
        where: { id: { in: nextMemberIds }, status: { not: 'AKTIF' } },
        select: { fullName: true },
      });
      if (inactiveMembers.length > 0) {
        const names = inactiveMembers.map((m) => m.fullName).join(', ');
        throw new BadRequestException(
          `Akun nonaktif (${names}) tidak dapat ditugaskan dalam kegiatan apapun.`,
        );
      }
    }

    // Rebuild members if memberIds changed
    if (memberIds !== undefined) {
      await this.prisma.activityMember.deleteMany({ where: { activityId: id } });
      const memberCreates = this.buildMemberCreates(memberIds, nextPicId);
      if (memberCreates?.length) {
        await this.prisma.activityMember.createMany({
          data: memberCreates.map((m) => ({ activityId: id, ...m })),
        });
      }
    } else if (data.picId !== undefined) {
      await this.syncPicMember(id, nextPicId);
    }

    // Remove legacy members field
    const { members: _ignored, ...cleanData } = data;

    const updated = await this.prisma.activity.update({
      where: { id },
      data: {
        ...cleanData,
        date: date ? new Date(date) : undefined,
      },
      include: this.activityInclude,
    });

    // Record Audit Log if location or other core fields updated
    if (userId) {
      if (cleanData.location && cleanData.location !== existing.location) {
        await this.prisma.auditLog.create({
          data: {
            userId,
            action: 'UPDATE_KEGIATAN_LOCATION',
            entity: 'Activity',
            entityId: String(id),
            oldValue: JSON.stringify({ location: existing.location }),
            newValue: JSON.stringify({ location: cleanData.location }),
          },
        });
      } else {
        await this.prisma.auditLog.create({
          data: {
            userId,
            action: 'UPDATE_KEGIATAN',
            entity: 'Activity',
            entityId: String(id),
            newValue: JSON.stringify(cleanData),
          },
        });
      }
    }

    // Send per-member notifications if status changed to SELESAI
    if (cleanData.status === ActivityStatus.SELESAI) {
      const allMemberIds = [
        updated.picId,
        ...(updated.members as any[]).map((m: any) => m.userId),
      ].filter((uid, idx, arr) => arr.indexOf(uid) === idx);

      if (allMemberIds.length > 0) {
        const doneNotifs = allMemberIds.map((uid) => ({
          userId: uid,
          title: 'Kegiatan Selesai',
          message: `Kegiatan "${updated.title}" telah ditandai selesai oleh Admin. Terima kasih atas partisipasi Anda!`,
          type: 'SUCCESS' as const,
          link: `/activities/${id}`,
        }));
        await this.prisma.notification.createMany({
          data: doneNotifs,
        });
        await this.pushService.sendForNotifications(doneNotifs);
      }
    }

    if (memberIds === undefined && data.picId === undefined) {
      await this.syncPicMember(id, updated.picId);
    }

    const refreshed = await this.prisma.activity.findFirst({
      where: { id, deletedAt: null },
      include: this.activityInclude,
    });
    if (cleanData.status === ActivityStatus.SELESAI) {
      this.eventsService.emitMultiple(['activities', 'notifications'], 'updated', id);
    } else {
      this.eventsService.emit('activities', 'updated', id);
    }
    return refreshed;
  }

  async remove(id: number) {
    await this.findOne(id);
    await this.prisma.activity.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
    this.eventsService.emit('activities', 'deleted', id);
    return { message: `Kegiatan ID #${id} berhasil dihapus.` };
  }

  private calculateDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371e3; // Earth radius in meters
    const φ1 = (lat1 * Math.PI) / 180;
    const φ2 = (lat2 * Math.PI) / 180;
    const Δφ = ((lat2 - lat1) * Math.PI) / 180;
    const Δλ = ((lon2 - lon1) * Math.PI) / 180;

    const a =
      Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
      Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c; // Distance in meters
  }

  private async validateCheckInEligibility(activityId: number, userId: number, dto: CheckInDto) {
    const activity = await this.prisma.activity.findFirst({
      where: { id: activityId, deletedAt: null },
      include: this.activityInclude,
    });
    if (!activity) throw new NotFoundException('Kegiatan tidak ditemukan.');

    if (activity.status === ActivityStatus.SELESAI || activity.status === ActivityStatus.DIBATALKAN) {
      throw new BadRequestException('Presensi tidak tersedia karena kegiatan sudah selesai atau dibatalkan.');
    }

    const member = await this.prisma.activityMember.findUnique({
      where: { activityId_userId: { activityId, userId } },
    });

    if (!member && activity.picId !== userId) {
      throw new ForbiddenException('Anda tidak ditugaskan pada kegiatan ini.');
    }

    if (
      member &&
      (member.checkInStatus === CheckInStatus.SUCCESS || member.checkInStatus === CheckInStatus.TERLAMBAT)
    ) {
      throw new BadRequestException('Anda sudah melakukan presensi untuk kegiatan ini.');
    }

    // 1. Time Validation (presensi dibuka 15 menit sebelum kegiatan dimulai, dalam WIB)
    const startDateTime = buildWibDateTime(activity.date, activity.startTime, '08:00');
    const checkInOpenTime = new Date(startDateTime.getTime() - 15 * 60 * 1000);
    const now = new Date();
    if (now < checkInOpenTime) {
      throw new BadRequestException(
        `Absensi belum tersedia. Presensi dibuka 15 menit sebelum kegiatan dimulai (${activity.startTime} WIB).`,
      );
    }

    // Determine if late purely on server clock (toleransi keterlambatan 15 menit dari startTime)
    const lateThreshold = new Date(startDateTime.getTime() + 15 * 60 * 1000);
    const isLate = now > lateThreshold;
    const checkInStatus = isLate ? CheckInStatus.TERLAMBAT : CheckInStatus.SUCCESS;

    // 2. GPS Location Validation
    let distanceCalculated: number | null = null;
    if (activity.latitude != null && activity.longitude != null) {
      if (dto.latitude == null || dto.longitude == null) {
        throw new BadRequestException('Lokasi GPS perangkat wajib diaktifkan untuk absensi.');
      }
      distanceCalculated = this.calculateDistance(
        activity.latitude,
        activity.longitude,
        dto.latitude,
        dto.longitude,
      );
      const baseRadius = activity.radius ?? 100;
      const allowedRadius = baseRadius + 25; // toleransi deviasi GPS perangkat dalam ruangan
      if (distanceCalculated > allowedRadius) {
        throw new BadRequestException(
          `Anda berada ${Math.round(distanceCalculated)} meter dari lokasi kegiatan. Maksimal radius ${baseRadius} meter.`,
        );
      }
    }

    return { activity, member, now, isLate, checkInStatus, distanceCalculated };
  }

  async validateCheckIn(activityId: number, userId: number, dto: CheckInDto) {
    const { isLate, checkInStatus } = await this.validateCheckInEligibility(activityId, userId, dto);
    return { valid: true, isLate, checkInStatus };
  }

  async checkIn(activityId: number, userId: number, dto: CheckInDto) {
    const { activity, now, isLate, checkInStatus, distanceCalculated } =
      await this.validateCheckInEligibility(activityId, userId, dto);

    const timeLabel = formatWibTimeLabel(now);

    const executeCheckIn = async (tx: any) => {
      // Lock activity row inside transaction to prevent TOCTOU duplicate check-in race condition
      if (typeof tx.$executeRaw === 'function') {
        await tx.$executeRaw`SELECT id FROM "Activity" WHERE id = ${activityId} FOR UPDATE`;
      }

      const member = await tx.activityMember.findUnique({
        where: { activityId_userId: { activityId, userId } },
      });

      if (
        member &&
        (member.checkInStatus === CheckInStatus.SUCCESS ||
          member.checkInStatus === CheckInStatus.TERLAMBAT)
      ) {
        throw new BadRequestException('Anda sudah melakukan presensi untuk kegiatan ini.');
      }

      const existingAttendance = await tx.attendance.findFirst({
        where: { activityId, userId, deletedAt: null },
      });
      if (existingAttendance) {
        throw new BadRequestException('Anda sudah melakukan presensi untuk kegiatan ini.');
      }

      if (!member) {
        if (activity.picId === userId) {
          await tx.activityMember.create({
            data: {
              activityId,
              userId,
              role: 'PIC Lapangan',
              checkInStatus,
              checkInTime: timeLabel,
              selfieUrl: dto.selfiePath,
            },
          });
        } else {
          throw new ForbiddenException('Anda tidak ditugaskan pada kegiatan ini.');
        }
      } else {
        await tx.activityMember.update({
          where: { id: member.id },
          data: {
            checkInStatus,
            checkInTime: timeLabel,
            selfieUrl: dto.selfiePath,
          },
        });
      }

      await tx.attendance.create({
        data: {
          userId,
          activityId,
          status: checkInStatus,
          latitude: dto.latitude,
          longitude: dto.longitude,
          distance: distanceCalculated != null ? Math.round(distanceCalculated) : null,
          selfieUrl: dto.selfiePath,
          notes: isLate ? 'Absensi Terlambat' : 'Hadir Tepat Waktu',
        },
      });
    };

    if (typeof this.prisma.$transaction === 'function') {
      await this.prisma.$transaction(async (tx) => executeCheckIn(tx));
    } else {
      await executeCheckIn(this.prisma);
    }

    const refreshed = await this.prisma.activity.findUnique({
      where: { id: activityId },
      include: this.activityInclude,
    });

    this.eventsService.emit('activities', 'checked_in', activityId);
    return { item: mapActivityForMobile(refreshed!, false, userId) };
  }

  async submitDocumentation(activityId: number, userId: number, dto: DocumentationDto) {
    const activity = await this.prisma.activity.findFirst({
      where: { id: activityId, deletedAt: null },
      include: this.activityInclude,
    });
    if (!activity) throw new NotFoundException('Kegiatan tidak ditemukan.');

    const isMember = (activity.members as any[]).some((m: any) => m.userId === userId) || activity.picId === userId;
    if (!isMember) throw new ForbiddenException('Anda tidak ditugaskan pada kegiatan ini.');

    // Time validation: documentation only permitted after start time (WIB)
    const startDateTime = buildWibDateTime(activity.date, activity.startTime, '08:00');

    const now = new Date();
    if (now < startDateTime) {
      throw new BadRequestException('Dokumentasi hanya dapat diunggah setelah kegiatan dimulai.');
    }

    // Validate: only 1 documentation upload allowed per activity
    const existingDoc = await this.prisma.media.findFirst({
      where: {
        activityId,
        deletedAt: null,
        fileType: 'application/link',
      },
    });
    let resultActivity = activity;
    let uploadedAt: Date;

    if (existingDoc) {
      const userObj = await this.prisma.user.findUnique({ where: { id: userId } });
      const canEdit = existingDoc.uploaderId === userId || activity.picId === userId || userObj?.role === 'ADMIN' || userObj?.role === 'SUPER_ADMIN';
      if (!canEdit) {
        throw new BadRequestException('Link Google Drive untuk kegiatan ini sudah tersedia.');
      }
      await this.prisma.media.update({
        where: { id: existingDoc.id },
        data: { fileUrl: dto.driveUrl },
      });
      uploadedAt = existingDoc.createdAt;
      this.eventsService.emit('activities', 'documentation_updated', activityId);
    } else {
      const media = await this.prisma.media.create({
        data: {
          fileName: 'documentation',
          fileUrl: dto.driveUrl,
          fileType: 'application/link',
          uploaderId: userId,
          activityId,
        },
      });
      uploadedAt = media.createdAt;
    }

    if (
      activity.status === ActivityStatus.DIKEMBALIKAN ||
      activity.status === ActivityStatus.PERLU_PERBAIKAN ||
      activity.status === ActivityStatus.MENUNGGU_VERIFIKASI
    ) {
      resultActivity = await this.prisma.activity.update({
        where: { id: activityId },
        data: { status: ActivityStatus.MENUNGGU_PERSETUJUAN_AKHIR },
        include: this.activityInclude,
      });
      await this.notifySuperAdmins(
        'Perbaikan Dokumentasi Kegiatan Dikirim',
        `Dokumentasi kegiatan "${activity.title}" telah diperbarui dan menunggu persetujuan akhir Kepala Humas.`,
        '/persetujuan?tab=akhir',
      );
    }

    this.eventsService.emit('activities', 'documentation_created', activityId);
    return {
      item: {
        ...mapActivityForMobile(resultActivity, false, userId),
        documentationUrl: dto.driveUrl,
        docStatus: 'Sudah Upload',
        uploadedAt,
      },
    };
  }

  async restore(id: number) {
    await this.findOne(id);
    const restored = await this.prisma.activity.update({
      where: { id },
      data: { status: ActivityStatus.AKAN_DATANG },
      include: this.activityInclude,
    });
    this.eventsService.emit('activities', 'restored', id);
    return restored;
  }

  private async appendApprovalHistory(activityId: number, userId: number, stage: string, status: string, notes?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User tidak ditemukan.');

    const activity = await this.prisma.activity.findUnique({ where: { id: activityId } });
    if (!activity) throw new NotFoundException('Kegiatan tidak ditemukan.');

    const history = (activity.approvalHistory as any[]) || [];
    const newEntry = {
      stage,
      status,
      userId: user.id,
      fullName: user.fullName,
      role: user.role,
      date: new Date().toISOString(),
      notes: notes || '',
    };

    return this.prisma.activity.update({
      where: { id: activityId },
      data: {
        approvalHistory: [...history, newEntry]
      }
    });
  }

  async approveExecution(id: number, userId: number) {
    const activity = await this.findOne(id);
    if (activity.status !== ActivityStatus.MENUNGGU_PERSETUJUAN) {
      throw new BadRequestException('Kegiatan tidak sedang menunggu persetujuan pelaksanaan.');
    }

    const updated = await this.prisma.activity.update({
      where: { id },
      data: { status: ActivityStatus.DISETUJUI },
      include: this.activityInclude,
    });

    await this.appendApprovalHistory(
      id,
      userId,
      'Persetujuan Pelaksanaan',
      'DISETUJUI',
      'Kegiatan disetujui untuk dilaksanakan.'
    );

    const refreshed = await this.prisma.activity.findUnique({
      where: { id },
      include: this.activityInclude,
    });
    this.eventsService.emit('activities', 'approved_execution', id);
    return refreshed;
  }

  async rejectExecution(id: number, userId: number, notes: string) {
    if (!notes) {
      throw new BadRequestException('Catatan penolakan wajib diisi.');
    }
    const activity = await this.findOne(id);
    if (activity.status !== ActivityStatus.MENUNGGU_PERSETUJUAN) {
      throw new BadRequestException('Kegiatan tidak sedang menunggu persetujuan pelaksanaan.');
    }

    const updated = await this.prisma.activity.update({
      where: { id },
      data: { status: ActivityStatus.DITOLAK },
      include: this.activityInclude,
    });

    await this.appendApprovalHistory(
      id,
      userId,
      'Persetujuan Pelaksanaan',
      'DITOLAK',
      notes
    );

    const refreshed = await this.prisma.activity.findUnique({
      where: { id },
      include: this.activityInclude,
    });
    this.eventsService.emit('activities', 'rejected_execution', id);
    return refreshed;
  }

  async assignTeam(
    id: number,
    picId: number,
    memberIds: number[],
    equipmentItems?: { equipmentId: number; quantity: number }[],
  ) {
    const activity = await this.prisma.activity.findFirst({
      where: { id, deletedAt: null },
    });
    if (!activity) throw new NotFoundException('Kegiatan tidak ditemukan.');
    if (activity.status !== ActivityStatus.DISETUJUI && activity.status !== ActivityStatus.DITUGASKAN) {
      throw new BadRequestException('Kegiatan harus disetujui terlebih dahulu sebelum penugasan tim.');
    }

    if (memberIds.includes(picId)) {
      throw new BadRequestException('PIC tidak boleh merangkap sebagai anggota kegiatan.');
    }
    const uniqueMembers = new Set(memberIds);
    if (uniqueMembers.size !== memberIds.length) {
      throw new BadRequestException('Daftar anggota tidak boleh berisi anggota duplikat.');
    }

    // Verify PIC has role USER (Anggota Humas) and is AKTIF
    const picUser = await this.prisma.user.findUnique({ where: { id: picId } });
    if (!picUser) throw new NotFoundException('PIC tidak ditemukan.');
    if (picUser.role !== 'USER') {
      throw new BadRequestException('Admin Humas dan Kepala Humas tidak dapat ditugaskan sebagai PIC kegiatan.');
    }
    if (picUser.status !== 'AKTIF') {
      throw new BadRequestException('Akun nonaktif tidak dapat ditugaskan sebagai PIC kegiatan.');
    }

    // Verify all members have role USER (Anggota Humas) and status AKTIF
    if (memberIds.length > 0) {
      const invalidMembers = await this.prisma.user.findMany({
        where: { id: { in: memberIds }, role: { not: 'USER' } },
        select: { fullName: true },
      });
      if (invalidMembers.length > 0) {
        const names = invalidMembers.map((m) => m.fullName).join(', ');
        throw new BadRequestException(
          `Admin Humas dan Kepala Humas (${names}) tidak dapat ditugaskan sebagai anggota kegiatan.`
        );
      }

      const inactiveMembers = await this.prisma.user.findMany({
        where: { id: { in: memberIds }, status: { not: 'AKTIF' } },
        select: { fullName: true },
      });
      if (inactiveMembers.length > 0) {
        const names = inactiveMembers.map((m) => m.fullName).join(', ');
        throw new BadRequestException(
          `Akun nonaktif (${names}) tidak dapat ditugaskan dalam kegiatan apapun.`
        );
      }
    }

    // Update members
    await this.prisma.activityMember.deleteMany({ where: { activityId: id } });
    const memberCreates = this.buildMemberCreates(memberIds, picId);
    if (memberCreates?.length) {
      await this.prisma.activityMember.createMany({
        data: memberCreates.map((m) => ({ activityId: id, ...m })),
      });
    }

    const startDateTime = buildWibDateTime(activity.date, activity.startTime, '08:00');
    const endDateTime = buildWibDateTime(activity.date, activity.endTime, '17:00', true);

    // Handle equipment allocation if provided
    if (equipmentItems !== undefined) {
      await this.prisma.equipmentLoan.deleteMany({
        where: { activityId: id, status: 'SEDANG_DIPINJAM' },
      });

      const validItems = equipmentItems.filter((i) => i.quantity > 0);
      if (validItems.length > 0) {
        for (const eqItem of validItems) {
          const eq = await this.prisma.equipment.findFirst({
            where: { id: eqItem.equipmentId, deletedAt: null },
          });
          if (!eq) throw new NotFoundException(`Alat ID #${eqItem.equipmentId} tidak ditemukan.`);

          const activeOverlapLoans = await this.prisma.equipmentLoan.findMany({
            where: {
              status: { in: ['SEDANG_DIPINJAM', 'TERLAMBAT'] },
              deletedAt: null,
              NOT: { activityId: id },
              items: { some: { equipmentId: eqItem.equipmentId } },
            },
            include: {
              activity: true,
              items: { where: { equipmentId: eqItem.equipmentId } },
            },
          });

          let borrowedInWindow = 0;
          for (const oLoan of activeOverlapLoans) {
            let lStart = new Date(oLoan.borrowDate);
            let lEnd = new Date(oLoan.returnDate);
            if (oLoan.activity) {
              lStart = buildWibDateTime(oLoan.activity.date, oLoan.activity.startTime, '08:00');
              lEnd = buildWibDateTime(oLoan.activity.date, oLoan.activity.endTime, '17:00', true);
            }
            if (startDateTime <= lEnd && endDateTime >= lStart) {
              for (const it of oLoan.items) {
                borrowedInWindow += it.quantity - it.returnedQuantity;
              }
            }
          }

          const broken = eq.broken ?? 0;
          const availableInWindow = Math.max(0, eq.total - broken - borrowedInWindow);

          if (eqItem.quantity > availableInWindow) {
            throw new BadRequestException(
              `Alat "${eq.name}" tidak mencukupi untuk jadwal tersebut. Tersedia: ${availableInWindow} unit, Diminta: ${eqItem.quantity} unit.`,
            );
          }
        }

        await this.prisma.equipmentLoan.create({
          data: {
            borrowerName: picUser.fullName,
            borrowerPhone: picUser.phone || '-',
            userId: picId,
            purpose: `Peralatan operasional untuk kegiatan: ${activity.title}`,
            borrowDate: startDateTime,
            returnDate: endDateTime,
            status: 'SEDANG_DIPINJAM',
            activityId: id,
            items: {
              create: validItems.map((item) => ({
                equipmentId: item.equipmentId,
                quantity: item.quantity,
                returnedQuantity: 0,
              })),
            },
          },
        });
      }
    }

    const updated = await this.prisma.activity.update({
      where: { id },
      data: {
        picId,
        status: ActivityStatus.DITUGASKAN,
      },
      include: this.activityInclude,
    });

    const assignNotifications = [
      {
        userId: picId,
        title: 'Penugasan Sebagai PIC Kegiatan',
        message: `Kamu ditugaskan sebagai PIC pada kegiatan "${updated.title}".`,
        type: 'INFO' as const,
        link: `/kegiatan/${id}`,
      },
      ...memberIds.map((mId) => ({
        userId: mId,
        title: 'Penugasan Anggota Kegiatan',
        message: `Kamu ditugaskan sebagai anggota pada kegiatan "${updated.title}".`,
        type: 'INFO' as const,
        link: `/kegiatan/${id}`,
      })),
    ];

    await this.prisma.notification.createMany({ data: assignNotifications });
    await this.pushService.sendForNotifications(
      assignNotifications.map((n) => ({ ...n, link: `/activities/${id}` })),
    );
    this.eventsService.emitMultiple(['activities', 'notifications'], 'assigned_team', id);

    return updated;
  }

  async submitVerification(id: number, userId: number, notes?: string) {
    const activity = await this.prisma.activity.findFirst({
      where: { id, deletedAt: null },
      include: this.activityInclude,
    });
    if (!activity) throw new NotFoundException('Kegiatan tidak ditemukan.');

    // Check conditions
    const members = activity.members || [];
    const hasPic = members.some((m) => m.userId === activity.picId && m.checkInTime);
    const allMembersCheckIn = members.length > 0 && members.every((m) => m.checkInTime);
    const hasDriveLink = activity.media.some((m) => m.fileType === 'application/link');

    // Check active loans for this activity
    const activeLoans = await this.prisma.equipmentLoan.findMany({
      where: { activityId: id, status: { not: 'SELESAI' }, deletedAt: null }
    });
    const toolsReturned = activeLoans.length === 0;

    if (!hasPic || !allMembersCheckIn || !hasDriveLink || !toolsReturned) {
      let missingMsg = 'Belum dapat diajukan karena masih terdapat data yang belum lengkap:';
      if (!hasPic) missingMsg += ' PIC belum check-in.';
      if (!allMembersCheckIn) missingMsg += ' Beberapa anggota belum check-in.';
      if (!hasDriveLink) missingMsg += ' Link Google Drive belum diupload.';
      if (!toolsReturned) missingMsg += ' Beberapa peralatan belum dikembalikan.';
      throw new BadRequestException(missingMsg);
    }

    const updated = await this.prisma.activity.update({
      where: { id },
      data: {
        status: ActivityStatus.MENUNGGU_PERSETUJUAN_AKHIR,
      },
      include: this.activityInclude,
    });

    await this.appendApprovalHistory(
      id,
      userId,
      'Verifikasi Kelengkapan',
      'MENUNGGU_PERSETUJUAN_AKHIR',
      notes || 'Semua persyaratan kegiatan telah lengkap.'
    );

    const refreshed = await this.prisma.activity.findUnique({
      where: { id },
      include: this.activityInclude,
    });
    this.eventsService.emit('activities', 'submitted_verification', id);
    return refreshed;
  }

  async approveFinish(id: number, userId: number, notes?: string) {
    const activity = await this.findOne(id);
    if (
      activity.status !== ActivityStatus.MENUNGGU_PERSETUJUAN_AKHIR &&
      activity.status !== ActivityStatus.MENUNGGU_VERIFIKASI
    ) {
      throw new BadRequestException('Kegiatan tidak sedang menunggu persetujuan akhir.');
    }

    const updated = await this.prisma.activity.update({
      where: { id },
      data: {
        status: ActivityStatus.SELESAI,
        validatedById: userId,
        validatedAt: new Date(),
        validationNotes: notes || 'Kegiatan selesai disetujui oleh Kepala Humas.',
      },
      include: this.activityInclude,
    });

    await this.appendApprovalHistory(
      id,
      userId,
      'Persetujuan Akhir',
      'SELESAI',
      notes || 'Kegiatan selesai disetujui oleh Kepala Humas.'
    );

    // Notify all members in one batch query
    const allMemberIds = [
      updated.picId,
      ...(updated.members as any[]).map((m: any) => m.userId),
    ].filter((uid, idx, arr) => arr.indexOf(uid) === idx);

    if (allMemberIds.length > 0) {
      const approvedNotifs = allMemberIds.map((uid) => ({
        userId: uid,
        title: 'Kegiatan Selesai & Terverifikasi',
        message: `Kegiatan "${updated.title}" telah disetujui selesai oleh Kepala Humas.`,
        type: 'SUCCESS' as const,
        link: `/activities/${id}`,
      }));
      await this.prisma.notification.createMany({
        data: approvedNotifs,
      });
      await this.pushService.sendForNotifications(approvedNotifs);
    }

    const refreshed = await this.prisma.activity.findUnique({
      where: { id },
      include: this.activityInclude,
    });
    this.eventsService.emitMultiple(['activities', 'notifications'], 'approved_finish', id);
    return refreshed;
  }

  async returnRevision(id: number, userId: number, notes: string) {
    if (!notes) {
      throw new BadRequestException('Catatan perbaikan wajib diisi.');
    }
    const activity = await this.findOne(id);
    if (activity.status !== ActivityStatus.MENUNGGU_PERSETUJUAN_AKHIR && activity.status !== ActivityStatus.MENUNGGU_VERIFIKASI) {
      throw new BadRequestException('Kegiatan tidak sedang dalam tahap verifikasi atau persetujuan.');
    }

    const updated = await this.prisma.activity.update({
      where: { id },
      data: {
        status: ActivityStatus.DIKEMBALIKAN,
      },
      include: this.activityInclude,
    });

    await this.appendApprovalHistory(
      id,
      userId,
      'Persetujuan Akhir',
      'DIKEMBALIKAN',
      notes
    );

    // Notify PIC
    await this.prisma.notification.create({
      data: {
        userId: updated.picId,
        title: 'Kegiatan Dikembalikan untuk Perbaikan',
        message: `Kegiatan "${updated.title}" dikembalikan oleh Kepala Humas: ${notes}`,
        type: 'WARNING',
        link: `/activities/${id}`,
      },
    });
    await this.pushService.sendForNotifications([
      {
        userId: updated.picId,
        title: 'Kegiatan Dikembalikan untuk Perbaikan',
        message: `Kegiatan "${updated.title}" dikembalikan oleh Kepala Humas: ${notes}`,
        type: 'WARNING',
        link: `/activities/${id}`,
      },
    ]);

    const refreshed = await this.prisma.activity.findUnique({
      where: { id },
      include: this.activityInclude,
    });
    this.eventsService.emitMultiple(['activities', 'notifications'], 'returned_revision', id);
    return refreshed;
  }

  async getCategories() {
    const activities = await this.prisma.activity.findMany({
      where: { deletedAt: null },
      select: { category: true },
      distinct: ['category'],
    });
    return activities.map((a) => a.category).filter(Boolean);
  }
}