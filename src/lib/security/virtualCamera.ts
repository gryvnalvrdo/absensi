const VIRTUAL_CAMERA_KEYWORDS = [
  'obs',
  'virtual',
  'manycam',
  'snap camera',
  'camtwist',
  'droidcam',
  'iriun',
  'epoccam',
  'splitcam',
  'youcam',
  'xsplit',
  'vcam',
  'fake',
  'ndi',
] as const;

export function detectVirtualCamera(
  cameraLabel: string | null | undefined
): { isVirtual: boolean; matchedKeyword: string | null } {
  if (!cameraLabel) {
    return { isVirtual: false, matchedKeyword: null };
  }
  const normalized = cameraLabel.toLowerCase();
  for (const keyword of VIRTUAL_CAMERA_KEYWORDS) {
    if (normalized.includes(keyword)) {
      return { isVirtual: true, matchedKeyword: keyword };
    }
  }
  return { isVirtual: false, matchedKeyword: null };
}
