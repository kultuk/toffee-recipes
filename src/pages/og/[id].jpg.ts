import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { ogImage, recipePhoto } from '../../lib/og';
import { getPublished } from '../../lib/api';

// The owner's recipes (photo from the YAML) and approved user recipes (photo from the backend)
export async function getStaticPaths() {
  const own = (await getCollection('recipes')).map((r) => ({ params: { id: r.id }, props: { file: r.filePath, url: null, title: r.data.title } }));
  const users = (await getPublished()).map((r) => ({ params: { id: r.slug }, props: { file: undefined, url: r.imageUrl, title: r.title } }));
  return [...own, ...users];
}

export const GET: APIRoute = async ({ props }) => {
  const photo = props.file
    ? await recipePhoto(props.file)
    : props.url ? Buffer.from(await (await fetch(props.url)).arrayBuffer()) : undefined;
  return new Response(new Uint8Array(await ogImage(photo, props.title)), { headers: { 'Content-Type': 'image/jpeg' } });
};
