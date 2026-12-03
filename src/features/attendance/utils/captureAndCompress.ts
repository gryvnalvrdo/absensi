'use client';

import {
  MAX_PHOTO_WIDTH_PX,
  PHOTO_COMPRESSION_QUALITY,
} from '@/lib/constants';
import { getTimezoneShortLabel } from '@/lib/date/timeHelper';
import type { AttendanceActionType } from '@/types/attendance';

export interface CaptureWatermarkOptions {
  videoElement: HTMLVideoElement;
  employeeName: string;
  position: string;
  actionType: AttendanceActionType;
  distanceMeters: number;
  timezone: string;
}

export interface CapturedPhotoResult {
  blob: Blob;
  mimeType: 'image/webp' | 'image/jpeg';
  previewDataUrl: string;
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: 'image/webp' | 'image/jpeg',
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

/**
 * Mengambil frame aktif dari video live, menempelkan watermark verifikasi,
 * dan mengompresinya ke format WebP (fallback JPEG) maks lebar 720px.
 */
export async function captureAndCompressFrame(
  options: CaptureWatermarkOptions
): Promise<CapturedPhotoResult> {
  const {
    videoElement,
    employeeName,
    position,
    actionType,
    distanceMeters,
    timezone,
  } = options;

  if (videoElement.readyState < 2 || videoElement.videoWidth === 0) {
    throw new Error('Stream kamera belum siap untuk diambil gambarnya.');
  }

  const sourceWidth = videoElement.videoWidth;
  const sourceHeight = videoElement.videoHeight;
  const targetWidth = Math.min(sourceWidth, MAX_PHOTO_WIDTH_PX);
  const targetHeight = Math.round((sourceHeight / sourceWidth) * targetWidth);

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Gagal menyiapkan kanvas gambar pada browser.');
  }

  ctx.drawImage(videoElement, 0, 0, targetWidth, targetHeight);

  // Strip watermark semi-transparan di bagian bawah foto
  const stripHeight = Math.max(66, Math.round(targetHeight * 0.13));
  const yStart = targetHeight - stripHeight;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fillRect(0, yStart, targetWidth, stripHeight);

  const now = new Date();
  const dateText = new Intl.DateTimeFormat('id-ID', {
    timeZone: timezone,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(now);
  const timeText = new Intl.DateTimeFormat('id-ID', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
    .format(now)
    .replaceAll('.', ':');
  const tzLabel = getTimezoneShortLabel(timezone);
  const actionLabel =
    actionType === 'check_in' ? 'ABSEN MASUK' : 'ABSEN PULANG';

  const padX = Math.max(14, Math.round(targetWidth * 0.03));
  const titleFontSize = Math.max(14, Math.round(targetWidth * 0.025));
  const metaFontSize = Math.max(12, Math.round(targetWidth * 0.02));

  ctx.textBaseline = 'top';
  ctx.fillStyle = actionType === 'check_in' ? '#a5b4fc' : '#fcd34d';
  ctx.font = `700 ${metaFontSize}px sans-serif`;
  ctx.fillText(actionLabel, padX, yStart + 8);

  ctx.fillStyle = '#ffffff';
  ctx.font = `600 ${titleFontSize}px sans-serif`;
  ctx.fillText(
    `${employeeName} (${position})`.slice(0, 48),
    padX,
    yStart + 8 + metaFontSize + 4
  );

  ctx.fillStyle = '#cbd5e1';
  ctx.font = `400 ${metaFontSize}px sans-serif`;
  ctx.fillText(
    `${dateText} • ${timeText} ${tzLabel} • Jarak ${distanceMeters}m`,
    padX,
    yStart + 8 + metaFontSize + titleFontSize + 9
  );

  // Utamakan WebP, fallback ke JPEG jika browser (mis. Safari lama) menghasilkan PNG/null
  let blob = await canvasToBlob(canvas, 'image/webp', PHOTO_COMPRESSION_QUALITY);
  let mimeType: 'image/webp' | 'image/jpeg' = 'image/webp';

  if (!blob || blob.type !== 'image/webp') {
    blob = await canvasToBlob(canvas, 'image/jpeg', PHOTO_COMPRESSION_QUALITY);
    mimeType = 'image/jpeg';
  }

  if (!blob) {
    throw new Error('Gagal mengompresi foto hasil tangkapan kamera.');
  }

  const previewDataUrl = canvas.toDataURL(mimeType, PHOTO_COMPRESSION_QUALITY);
  return {
    blob,
    mimeType,
    previewDataUrl,
  };
}
