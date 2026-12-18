import { eq } from "drizzle-orm";
import { getDb, schema } from "@/server/db";
import { notFound } from "@/server/errors";
import { route } from "@/server/http";

/**
 * GET /api/v1/media/:id — images uploaded in the admin panel (stored in Postgres).
 * A new upload always gets a new id, so a file can be cached by browsers for a year.
 */
export const GET = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound();
  const [file] = await getDb().select().from(schema.media).where(eq(schema.media.id, id)).limit(1);
  if (!file) throw notFound("No such image.");
  if (req.headers.get("if-none-match") === `"${file.sha256}"`) return new Response(null, { status: 304 });
  return new Response(new Uint8Array(file.data), {
    headers: {
      "content-type": file.mime,
      "content-length": String(file.size),
      "cache-control": "public, max-age=31536000, immutable",
      etag: `"${file.sha256}"`,
      "x-content-type-options": "nosniff",
      // an uploaded SVG must never run scripts
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
});
