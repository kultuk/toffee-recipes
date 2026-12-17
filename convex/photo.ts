// The largest recipe photo the backend keeps. The editor shrinks photos well below it (at most 1600px
// on the longer side, JPEG); the limit stops anyone who sends files around the editor from filling the
// free plan's file storage.
export const MAX_PHOTO_BYTES = 1.5 * 1024 * 1024;

// What a photo really is, from its first bytes (not what the sender claims): JPEG, PNG or WebP, else null
export function photoType(bytes: Uint8Array): string | null {
  const at = (i: number, ...b: number[]) => b.every((x, j) => bytes[i + j] === x);
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp'; // RIFF....WEBP
  return null;
}
