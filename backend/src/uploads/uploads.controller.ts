import {
  BadRequestException,
  Controller,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

interface UploadedFilePayload {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'application/pdf': '.pdf',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
};

const ALLOWED_EXTENSIONS = new Set(Object.values(ALLOWED_MIME_TO_EXT));

@ApiTags('Uploads')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'))
@Controller('api/uploads')
export class UploadsController {
  @Post()
  @ApiOperation({ summary: 'Upload gambar atau dokumen langsung ke server VPS' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_UPLOAD_BYTES },
    }),
  )
  async uploadFile(
    @UploadedFile() file: UploadedFilePayload | undefined,
    @Req() req: Request,
  ) {
    if (!file || !file.buffer || file.size <= 0) {
      throw new BadRequestException('File tidak ditemukan atau kosong.');
    }

    const mime = (file.mimetype || '').toLowerCase();
    const rawExt = extname(file.originalname || '').toLowerCase();
    const ext = ALLOWED_MIME_TO_EXT[mime] || (ALLOWED_EXTENSIONS.has(rawExt) ? rawExt : '');

    if (!ext) {
      throw new BadRequestException(
        'Format file tidak didukung. Gunakan JPG, PNG, WEBP, GIF, PDF, DOC/DOCX, atau XLS/XLSX.',
      );
    }

    const uploadsDir = join(process.cwd(), 'uploads');
    await mkdir(uploadsDir, { recursive: true });

    const storedName = `${Date.now()}-${randomBytes(6).toString('hex')}${ext}`;
    const targetPath = join(uploadsDir, storedName);
    await writeFile(targetPath, file.buffer);

    const baseUrl = this.resolvePublicBaseUrl(req);
    const url = `${baseUrl}/uploads/${storedName}`;

    return {
      url,
      fileUrl: url,
      secure_url: url,
      fileName: file.originalname,
      storedName,
      mimeType: file.mimetype,
      size: file.size,
    };
  }

  private resolvePublicBaseUrl(req: Request): string {
    const configured = process.env['PUBLIC_BASE_URL']?.trim().replace(/\/+$/, '');
    if (configured) {
      return configured;
    }

    const forwardedProto = (req.headers['x-forwarded-proto'] as string | undefined)
      ?.split(',')[0]
      ?.trim();
    const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)
      ?.split(',')[0]
      ?.trim();

    const proto = forwardedProto || req.protocol || 'http';
    const host = forwardedHost || req.get('host') || 'localhost:3001';
    return `${proto}://${host}`;
  }
}
