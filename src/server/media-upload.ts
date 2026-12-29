import "server-only";
import { createHash } from "node:crypto";
import type { Result } from "@/app/admin/actions";
import { act } from "./act";
import { audit } from "./audit";
import { getDb, schema } from "./db";
import { badRequest } from "./errors";

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/svg+xml", "image/gif", "image/avif"];
export const MAX_IMAGE = 5 * 1024 * 1024;

/** Saves an uploaded image. `read` gives the file, and is only called once the admin may upload one. */
export async function saveMedia(name: string, mime: string, read: () => Promise<Buffer>): Promise<Result<{ id: string }>> {
  return act("media.manage", async admin => {
    if (!IMAGE_TYPES.includes(mime)) throw badRequest("Upload a PNG, JPG, WebP, SVG, GIF or AVIF image.");
    const data = await read();
    if (!data.length) throw badRequest("Choose an image to upload.");
    if (mime === "image/svg+xml" && /<script|on\w+\s*=|javascript:/i.test(data.toString("utf8"))) {
      throw badRequest("This SVG contains scripts. Export it again without scripts or upload a PNG.");
    }
    const sha = createHash("sha256").update(data).digest("hex");
    const [row] = await getDb().insert(schema.media).values({
      name: name.slice(0, 200), mime, size: data.length, sha256: sha, data, uploadedBy: admin.id,
    }).returning({ id: schema.media.id });
    await audit(admin, "media.upload", row.id, undefined, { name: name.slice(0, 200), size: data.length, mime });
    return { id: row.id };
  });
}
