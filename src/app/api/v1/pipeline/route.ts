import { connection } from "next/server";
import { hasDatabase } from "@/server/db";
import { notFound } from "@/server/errors";
import { route } from "@/server/http";
import { pipelineKey, runPipeline } from "@/server/pipeline";

/** POST /api/v1/pipeline - only this server's own timer (src/server/pipeline.ts). For anyone else the address doesn't exist. */
export const POST = route(async req => {
  await connection();
  const key = pipelineKey();
  if (!hasDatabase() || !key || req.headers.get("x-pipeline-key") !== key) throw notFound();
  return Response.json({ moved: await runPipeline() });
});
