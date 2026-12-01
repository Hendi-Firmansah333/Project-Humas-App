import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  registerDecorator,
  ValidationArguments,
  ValidationOptions,
} from 'class-validator';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const trimOptionalString = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
};

const toOptionalNumber = ({ value }: { value: unknown }) => {
  if (value === '' || value === null || value === undefined) return undefined;
  return Number(value);
};

const ALLOWED_DATA_URI_REGEX =
  /^data:(image\/(jpeg|jpg|png|webp)|application\/pdf|application\/msword|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document);base64,[A-Za-z0-9+/=]+$/i;

function IsValidLetterFileUrl(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isValidLetterFileUrl',
      target: object.constructor,
      propertyName,
      options: {
        message:
          'Format berkas atau tautan surat tidak valid (gunakan URL http/https atau file PDF/JPG/PNG/WEBP/DOC/DOCX).',
        ...validationOptions,
      },
      validator: {
        validate(value: unknown, _args: ValidationArguments) {
          if (value === undefined || value === null || value === '') return true;
          if (typeof value !== 'string') return false;
          const trimmed = value.trim();
          if (!trimmed) return true;
          if (trimmed.startsWith('data:')) {
            return ALLOWED_DATA_URI_REGEX.test(trimmed);
          }
          if (/^\s*(javascript|vbscript|file):/i.test(trimmed)) {
            return false;
          }
          if (trimmed.startsWith('/')) return true;
          return /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(trimmed);
        },
      },
    });
  };
}

export class CreateLetterDto {
  @ApiProperty({ example: '001/DINAS-DKP/VIII/2026' })
  @Transform(trimString)
  @IsString({ message: 'Nomor surat harus berupa teks.' })
  @IsNotEmpty({ message: 'Nomor surat wajib diisi.' })
  @MinLength(3, { message: 'Nomor surat minimal 3 karakter.' })
  @MaxLength(100, { message: 'Nomor surat maksimal 100 karakter.' })
  @Matches(/^[A-Za-z0-9/.\-_()\s]+$/, {
    message:
      'Format nomor surat hanya boleh berisi huruf, angka, spasi, dan tanda /, -, ., _, ().',
  })
  @Matches(/[A-Za-z0-9]/, {
    message: 'Nomor surat harus mengandung minimal satu huruf atau angka.',
  })
  letterNumber: string;

  @ApiProperty({ example: '2026-08-20T00:00:00Z' })
  @Transform(trimString)
  @IsDateString({}, { message: 'Format tanggal surat tidak valid.' })
  @IsNotEmpty({ message: 'Tanggal surat wajib diisi.' })
  letterDate: string;

  @ApiProperty({ example: '2026-08-21T00:00:00Z' })
  @Transform(trimString)
  @IsDateString({}, { message: 'Format tanggal diterima tidak valid.' })
  @IsNotEmpty({ message: 'Tanggal diterima wajib diisi.' })
  receivedDate: string;

  @ApiProperty({ example: 'Dinas Kelautan dan Perikanan' })
  @Transform(trimString)
  @IsString({ message: 'Pengirim surat harus berupa teks.' })
  @IsNotEmpty({ message: 'Pengirim surat wajib diisi.' })
  @MinLength(2, { message: 'Pengirim surat minimal 2 karakter.' })
  @MaxLength(150, { message: 'Pengirim surat maksimal 150 karakter.' })
  sender: string;

  @ApiProperty({ example: 'Pemerintah Provinsi Lampung' })
  @Transform(trimString)
  @IsString({ message: 'Instansi harus berupa teks.' })
  @IsNotEmpty({ message: 'Instansi / lembaga wajib diisi.' })
  @MinLength(2, { message: 'Instansi minimal 2 karakter.' })
  @MaxLength(150, { message: 'Instansi maksimal 150 karakter.' })
  institution: string;

  @ApiProperty({ example: 'Permohonan Peliputan Seminar' })
  @Transform(trimString)
  @IsString({ message: 'Perihal surat harus berupa teks.' })
  @IsNotEmpty({ message: 'Perihal surat wajib diisi.' })
  @MinLength(5, { message: 'Perihal surat minimal 5 karakter.' })
  @MaxLength(255, { message: 'Perihal surat maksimal 255 karakter.' })
  subject: string;

  @ApiProperty({ example: 'Kepala Bagian Humas Polinela' })
  @Transform(trimString)
  @IsString({ message: 'Tujuan surat harus berupa teks.' })
  @IsNotEmpty({ message: 'Tujuan surat wajib diisi.' })
  @MinLength(3, { message: 'Tujuan surat minimal 3 karakter.' })
  @MaxLength(150, { message: 'Tujuan surat maksimal 150 karakter.' })
  destination: string;

  @ApiProperty({ example: 'https://drive.google.com/file/d/sample/view', required: false })
  @Transform(trimString)
  @IsString({ message: 'Format berkas surat harus berupa teks.' })
  @IsValidLetterFileUrl()
  @IsOptional()
  fileUrl?: string;

  @ApiProperty({ example: 'Catatan tambahan...', required: false })
  @Transform(trimOptionalString)
  @IsString({ message: 'Catatan tambahan harus berupa teks.' })
  @MaxLength(1000, { message: 'Catatan tambahan maksimal 1000 karakter.' })
  @IsOptional()
  notes?: string;

  @ApiProperty({ example: 'BARU', default: 'BARU', required: false })
  @Transform(trimOptionalString)
  @IsString()
  @IsOptional()
  status?: string;

  @ApiProperty({ example: 'Gedung Serbaguna Polinela', required: false })
  @Transform(trimOptionalString)
  @IsString({ message: 'Lokasi kegiatan harus berupa teks.' })
  @MinLength(3, { message: 'Lokasi kegiatan minimal 3 karakter.' })
  @MaxLength(255, { message: 'Lokasi kegiatan maksimal 255 karakter.' })
  @IsOptional()
  eventLocation?: string;

  @ApiProperty({ example: '2026-08-25T00:00:00Z', required: false })
  @Transform(trimOptionalString)
  @IsDateString({}, { message: 'Format tanggal acara tidak valid.' })
  @IsOptional()
  eventDate?: string;

  @ApiProperty({ example: '08:00', required: false })
  @Transform(trimOptionalString)
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: 'Format jam mulai harus HH:mm (contoh: 08:00).',
  })
  @IsOptional()
  startTime?: string;

  @ApiProperty({ example: '12:00', required: false })
  @Transform(trimOptionalString)
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: 'Format jam selesai harus HH:mm (contoh: 12:00).',
  })
  @IsOptional()
  endTime?: string;

  @ApiProperty({ example: -5.3582, required: false })
  @Transform(toOptionalNumber)
  @IsNumber({}, { message: 'Latitude harus berupa angka yang valid.' })
  @Min(-90, { message: 'Latitude minimal -90.' })
  @Max(90, { message: 'Latitude maksimal 90.' })
  @IsOptional()
  latitude?: number;

  @ApiProperty({ example: 105.2321, required: false })
  @Transform(toOptionalNumber)
  @IsNumber({}, { message: 'Longitude harus berupa angka yang valid.' })
  @Min(-180, { message: 'Longitude minimal -180.' })
  @Max(180, { message: 'Longitude maksimal 180.' })
  @IsOptional()
  longitude?: number;

  @ApiProperty({ example: 100, required: false })
  @Transform(toOptionalNumber)
  @IsNumber({}, { message: 'Radius presensi harus berupa angka yang valid.' })
  @Min(10, { message: 'Radius presensi minimal 10 meter.' })
  @Max(5000, { message: 'Radius presensi maksimal 5000 meter.' })
  @IsOptional()
  radius?: number;
}
