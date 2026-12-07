// Random ids for addresses that must not be guessable (recipe and profile links)
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

export function randomId(length = 12): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}
