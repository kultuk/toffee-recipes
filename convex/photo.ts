// The largest recipe photo the backend keeps. The editor shrinks photos well below it (at most 1600px
// on the longer side, JPEG); the limit stops anyone who sends files around the editor from filling the
// free plan's file storage.
export const MAX_PHOTO_BYTES = 1.5 * 1024 * 1024;
