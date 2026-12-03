import type { APIRoute } from 'astro';
import { ogImage } from '../../lib/og';

// Main page preview: cream background with the logo
export const GET: APIRoute = async () =>
  new Response(new Uint8Array(await ogImage()), { headers: { 'Content-Type': 'image/jpeg' } });
