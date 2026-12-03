export const MAX_PHOTO_SIZE_BYTES = 500 * 1024;
export const MAX_PHOTO_WIDTH_PX = 720;
export const PHOTO_COMPRESSION_QUALITY = 0.75;

export const SESSION_TOKEN_TTL_SECONDS = 60;
export const MIN_SESSION_AGE_MS = 2_000;
export const ADMIN_USERNAME_DOMAIN = 'absensi.id';
export const ADMIN_PORTAL_PATH = '/hrgaho-panel-84k2';
export const LOGIN_RATE_LIMIT_MAX = 5;
export const LOGIN_RATE_LIMIT_WINDOW_MS = 15 * 60_000;
export const SIGNED_URL_TTL_SECONDS = 300;
export const GPS_LOW_ACCURACY_THRESHOLD_METERS = 100;
export const GPS_TIMEOUT_MS = 15_000;

export const SUBMIT_RATE_LIMIT_MAX = 10;
export const SESSION_RATE_LIMIT_MAX = 20;
export const RATE_LIMIT_WINDOW_MS = 60_000;

export const COUNTDOWN_SECONDS = 3;
export const STORAGE_BUCKET_NAME = 'attendance-photos';

export const ALLOWED_IMAGE_MIMES = ['image/webp', 'image/jpeg'] as const;
export type AllowedImageMime = (typeof ALLOWED_IMAGE_MIMES)[number];

export const SUPPORTED_TIMEZONES = [
  { value: 'Asia/Jakarta', label: 'WIB (Asia/Jakarta)', shortLabel: 'WIB' },
  { value: 'Asia/Makassar', label: 'WITA (Asia/Makassar)', shortLabel: 'WITA' },
  { value: 'Asia/Jayapura', label: 'WIT (Asia/Jayapura)', shortLabel: 'WIT' },
] as const;

export const EARTH_RADIUS_METERS = 6_371_000;

export const LAST_IDENTITY_STORAGE_KEY = 'absensi:last_identity';
export const DEVICE_ID_STORAGE_KEY = 'absensi:device_seed_id';
