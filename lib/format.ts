export const MB = 1024 * 1024;
export const GB = 1024 * MB;

/** Biggest file any tool accepts: 1 GB (1,073,741,824 bytes). */
export const MAX_UPLOAD_BYTES = GB;

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MB) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / MB).toFixed(1)} MB`;
}

/** A size limit for messages: "1 GB", "200 MB", "1.5 MB", "40 KB". */
export function formatLimit(bytes: number): string {
  if (bytes >= GB && bytes % GB === 0) return `${bytes / GB} GB`;
  const mb = bytes / MB;
  if (mb >= 1) return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
