/**
 * Multipart upload handling (memory storage, validated by magic bytes in uploads.service).
 * Files never touch the local disk in production; they stream to Supabase Storage.
 */
import multer from 'multer';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_CSV_BYTES = 5 * 1024 * 1024; // 5 MB

export const artworkUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
});

export const csvUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_CSV_BYTES, files: 1 },
});
