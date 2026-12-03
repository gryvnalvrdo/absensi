function toDmsComponent(value: number, positiveDir: string, negativeDir: string): string {
  const direction = value >= 0 ? positiveDir : negativeDir;
  const abs = Math.abs(value);
  const degrees = Math.floor(abs);
  const minutesFloat = (abs - degrees) * 60;
  const minutes = Math.floor(minutesFloat);
  const seconds = (minutesFloat - minutes) * 60;

  const roundedSeconds = Number(seconds.toFixed(1));
  const secFixed = roundedSeconds >= 60 ? 59.9 : roundedSeconds;
  const minStr = String(minutes).padStart(2, '0');
  const secStr = secFixed.toFixed(1).padStart(4, '0');

  return `${degrees}°${minStr}'${secStr}"${direction}`;
}

/**
 * Mengonversi koordinat desimal ke format derajat/menit/detik (DMS),
 * misalnya: 5°08'40.7"S, 119°26'20.5"E.
 */
export function formatDecimalToDms(latitude: number, longitude: number): string {
  return `${toDmsComponent(latitude, 'N', 'S')}, ${toDmsComponent(longitude, 'E', 'W')}`;
}

export function formatDecimalCoords(latitude: number, longitude: number): string {
  return `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;
}

/**
 * Memastikan koordinat lintang dan bujur valid serta bukan koordinat kosong (0, 0).
 */
export function isValidCoordinate(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
}
