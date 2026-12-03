import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { ogImage, recipePhoto } from '../../lib/og';

export async function getStaticPaths() {
  return (await getCollection('recipes')).map((r) => ({ params: { id: r.id }, props: { file: r.filePath, title: r.data.title } }));
}

export const GET: APIRoute = async ({ props }) => {
  const photo = props.file ? await recipePhoto(props.file) : undefined;
  return new Response(new Uint8Array(await ogImage(photo, props.title)), { headers: { 'Content-Type': 'image/jpeg' } });
};
