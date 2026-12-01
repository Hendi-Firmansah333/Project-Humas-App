import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateLetterDto } from './dto/create-letter.dto';
import { IncomingLettersService } from './incoming-letters.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeEventsService } from '../events/realtime-events.service';
import { PushNotificationService } from '../notifications/push-notification.service';

describe('IncomingLetters Validation', () => {
  const validPayload = {
    letterNumber: '001/DINAS-DKP/VIII/2026',
    letterDate: '2026-08-20T08:00:00Z',
    receivedDate: '2026-08-21T08:00:00Z',
    sender: 'Kepala Dinas Kelautan',
    institution: 'Dinas Kelautan Provinsi Lampung',
    subject: 'Permohonan Peliputan Seminar Nasional',
    destination: 'Kepala Bagian Humas Polinela',
    eventLocation: 'GSG Polinela',
    eventDate: '2026-08-25T08:00:00Z',
    startTime: '08:00',
    endTime: '12:00',
    latitude: '',
    longitude: '',
    radius: '100',
    fileUrl: 'data:application/pdf;base64,JVBERi0xLjQK',
  };

  it('accepts a valid letter payload including data URI and string numbers', async () => {
    const dto = plainToInstance(CreateLetterDto, validPayload);
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
    expect(dto.radius).toBe(100);
    expect(dto.latitude).toBeUndefined();
  });

  it('rejects empty required fields and invalid formats in DTO', async () => {
    const dto = plainToInstance(CreateLetterDto, {
      letterNumber: '@@',
      letterDate: 'not-a-date',
      receivedDate: '',
      sender: ' ',
      institution: '',
      subject: 'Hai',
      destination: '',
      startTime: '25:99',
      endTime: 'invalid',
      fileUrl: 'javascript:alert(1)',
      radius: '5',
    });

    const errors = await validate(dto);
    const props = errors.map((e) => e.property);
    expect(props).toEqual(
      expect.arrayContaining([
        'letterNumber',
        'letterDate',
        'receivedDate',
        'sender',
        'institution',
        'subject',
        'destination',
        'startTime',
        'endTime',
        'fileUrl',
        'radius',
      ]),
    );
  });

  describe('Service date and time rules', () => {
    let service: IncomingLettersService;
    let prisma: {
      incomingLetter: { create: jest.Mock; findFirst: jest.Mock; update: jest.Mock };
      auditLog: { create: jest.Mock };
    };

    beforeEach(() => {
      prisma = {
        incomingLetter: {
          create: jest.fn(),
          findFirst: jest.fn(),
          update: jest.fn(),
        },
        auditLog: { create: jest.fn() },
      };
      service = new IncomingLettersService(
        prisma as unknown as PrismaService,
        { emit: jest.fn() } as unknown as RealtimeEventsService,
        {} as unknown as PushNotificationService,
      );
    });

    it('rejects when receivedDate is earlier than letterDate', async () => {
      await expect(
        service.create(1, {
          ...validPayload,
          letterDate: '2026-08-22T08:00:00Z',
          receivedDate: '2026-08-20T08:00:00Z',
        } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects when endTime is earlier than or equal to startTime', async () => {
      await expect(
        service.create(1, {
          ...validPayload,
          startTime: '10:00',
          endTime: '09:00',
        } as any),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
