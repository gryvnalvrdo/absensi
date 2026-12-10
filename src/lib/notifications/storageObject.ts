// Never infer absence from an arbitrary HTTP 400/404 (or an unreadable body).
export function isMissingConfigObject(error: unknown, allowMissingBucket = false): boolean {
  if (!error || typeof error !== 'object' || !('name' in error) || error.name !== 'StorageApiError') {
    return false;
  }
  const { code, statusCode, message } = error as Record<string, unknown>;
  if (code === 'NoSuchKey' || statusCode === 'NoSuchKey') return true;
  if (allowMissingBucket && (code === 'NoSuchBucket' || statusCode === 'NoSuchBucket')) return true;
  return String(statusCode) === '404' && (message === 'Object not found' ||
    (allowMissingBucket && message === 'Bucket not found'));
}
