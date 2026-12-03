import {
  ALLOWED_IMAGE_MIMES,
  MAX_PHOTO_SIZE_BYTES,
  type AllowedImageMime,
} from '@/lib/constants';

export type ImageValidationResult =
  | {
      valid: true;
      mime: AllowedImageMime;
      extension: 'webp' | 'jpg';
    }
  | {
      valid: false;
      error: string;
    };

function isWebpMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  // "RIFF" + 4 bytes size + "WEBP"
  return (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  );
}

function isJpegMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 3) return false;
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

/**
 * Memvalidasi MIME type, ukuran maksimal (500 KB), dan magic bytes gambar hasil tangkapan kamera.
 */
export function validateUploadedImage(
  bytes: Uint8Array,
  declaredMime: string
): ImageValidationResult {
  if (bytes.length === 0) {
    return { valid: false, error: 'File foto tidak boleh kosong.' };
  }

  if (bytes.length > MAX_PHOTO_SIZE_BYTES) {
    return {
      valid: false,
      error: 'Ukuran foto melebihi batas maksimal 500 KB.',
    };
  }

  const normalizedMime = declaredMime.toLowerCase().trim();
  if (!ALLOWED_IMAGE_MIMES.includes(normalizedMime as AllowedImageMime)) {
    return {
      valid: false,
      error: 'Format foto tidak didukung. Hanya WebP atau JPEG yang diizinkan.',
    };
  }

  if (normalizedMime === 'image/webp' && isWebpMagicBytes(bytes)) {
    return { valid: true, mime: 'image/webp', extension: 'webp' };
  }

  if (normalizedMime === 'image/jpeg' && isJpegMagicBytes(bytes)) {
    return { valid: true, mime: 'image/jpeg', extension: 'jpg' };
  }

  return {
    valid: false,
    error: 'Isi file gambar tidak valid atau tidak sesuai format yang diklaim.',
  };
}
