import { tarsDecryptProbeBytes, matchesTarsDecryptPolicy } from 'librechat-data-provider';
import type { TTarsDecryptPolicy } from 'librechat-data-provider';

function readHead(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

/**
 * Whether pwc_tars would decrypt this image, read from its first bytes the way the server reads them.
 * A file that cannot be read counts as not encrypted, so it gets the usual decode error.
 */
export async function isTarsEncryptedImage(
  file: File | undefined,
  policy: TTarsDecryptPolicy,
): Promise<boolean> {
  if (!file || !policy.enabled) {
    return false;
  }
  try {
    const head = new Uint8Array(await readHead(file.slice(0, tarsDecryptProbeBytes(policy))));
    return matchesTarsDecryptPolicy(head, file.name, 'librechat_image', policy);
  } catch {
    return false;
  }
}
