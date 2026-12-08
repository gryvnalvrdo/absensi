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
  locationText: string;
  dmsCoords: string;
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
    locationText,
    dmsCoords,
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

  // Teks watermark diskalakan terhadap sisi pendek foto (= lebar pada foto
  // potret HP) agar tetap terbaca saat foto diperkecil di modal admin, tanpa
  // membuat strip terlalu tinggi pada foto lanskap.
  const scaleBase = Math.min(targetWidth, targetHeight);
  const padX = Math.max(14, Math.round(targetWidth * 0.03));
  const titleFontSize = Math.max(16, Math.round(scaleBase * 0.045));
  const metaFontSize = Math.max(13, Math.round(scaleBase * 0.035));
  const lineGap = Math.max(4, Math.round(metaFontSize * 0.3));
  const padY = Math.max(8, Math.round(metaFontSize * 0.6));
  const maxTextWidth = targetWidth - padX * 2;
  const textBlockHeight = metaFontSize * 2 + titleFontSize + lineGap * 2;

  const stripHeight = Math.max(
    textBlockHeight + padY * 2,
    Math.round(targetHeight * 0.16)
  );
  const yStart = targetHeight - stripHeight;
  ctx.fillStyle = 'rgba(24, 23, 21, 0.78)';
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

  const firstLineY = yStart + Math.round((stripHeight - textBlockHeight) / 2);
  const secondLineY = firstLineY + metaFontSize + lineGap;
  const thirdLineY = secondLineY + titleFontSize + lineGap;

  ctx.textBaseline = 'top';
  ctx.fillStyle = actionType === 'check_in' ? '#F5F3EE' : '#6ee7b7';
  ctx.font = `700 ${metaFontSize}px sans-serif`;
  ctx.fillText(
    `${actionLabel} • ${dateText} ${timeText} ${tzLabel}`,
    padX,
    firstLineY,
    maxTextWidth
  );

  ctx.fillStyle = '#ffffff';
  ctx.font = `600 ${titleFontSize}px sans-serif`;
  const trimmedPosition = position.trim();
  const titleLabel =
    trimmedPosition && trimmedPosition !== '-'
      ? `${employeeName} (${trimmedPosition})`
      : employeeName;
  ctx.fillText(titleLabel.slice(0, 48), padX, secondLineY, maxTextWidth);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = `400 ${metaFontSize}px sans-serif`;
  const locLine =
    locationText && locationText !== dmsCoords
      ? `${locationText} (${dmsCoords})`
      : dmsCoords;
  ctx.fillText(locLine.slice(0, 58), padX, thirdLineY, maxTextWidth);

  let blob = await canvasToBlob(canvas, 'image/webp', PHOTO_COMPRESSION_QUALITY);
  let mimeType: 'image/webp' | 'image/jpeg' = 'image/webp';

  if (!blob || blob.type !== 'image/webp') {
    blob = await canvasToBlob(canvas, 'image/jpeg', PHOTO_COMPRESSION_QUALITY);
    mimeType = 'image/jpeg';
  }

  if (!blob) {
    throw new Error('Gagal mengompresi foto hasil tangkapan kamera.');
  }

  const previewDataUrl = URL.createObjectURL(blob);
  return {
    blob,
    mimeType,
    previewDataUrl,
  };
}
