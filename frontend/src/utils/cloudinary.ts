import { api, unwrapData } from '@/lib/api';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

interface UploadResponse {
  url?: string;
  fileUrl?: string;
  secure_url?: string;
}

export async function uploadFileToServer(file: File): Promise<string> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('Ukuran file maksimal 10 MB.');
  }

  const formData = new FormData();
  formData.append('file', file);

  const response = await api.post<UploadResponse>('/uploads', formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });

  const data = unwrapData(response);
  const uploadedUrl = data?.url || data?.fileUrl || data?.secure_url;
  if (!uploadedUrl) {
    throw new Error('URL file tidak diterima dari server.');
  }

  return uploadedUrl;
}

export async function uploadImageToCloudinary(file: File): Promise<string> {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    throw new Error('Format foto harus JPG, PNG, WEBP, atau GIF.');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error('Ukuran foto maksimal 5 MB.');
  }

  return uploadFileToServer(file);
}
