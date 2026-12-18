import { db } from "@/server/db";
import { getPhoto } from "@/server/photos";

/** Foto de produto do cardápio. Pública, como a página de pedidos, e guardada em cache: o conteúdo de um código nunca muda. */
export async function GET(_req: Request, { params }: RouteContext<"/foto/[id]">) {
  const photo = await getPhoto(db, (await params).id);
  if (!photo) return new Response("Foto não encontrada.", { status: 404 });
  return new Response(new Uint8Array(Buffer.from(photo.data, "base64")), {
    headers: {
      "Content-Type": photo.type,
      "Cache-Control": "public, max-age=31536000, immutable",
      // A rede da Netlify entrega as próximas visitas sem acordar o banco.
      "Netlify-CDN-Cache-Control": "public, max-age=31536000, durable",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}
