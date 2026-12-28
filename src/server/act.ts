import "server-only";
import { z } from "zod";
import type { Result } from "@/app/admin/actions";
import { requireAdminAction, type Admin } from "./auth";
import { AppError, log } from "./errors";
import type { Permission } from "./permissions";

/** Runs an admin action: checks the permission on the server, turns errors into a message the screen can show. */
export async function act<T extends object>(perm: Permission | readonly Permission[] | null, fn: (admin: Admin) => Promise<T>, opts: { allowWithout2fa?: boolean } = {}): Promise<Result<T>> {
  try {
    const admin = await requireAdminAction(perm ?? undefined, opts);
    return { ok: true, ...(await fn(admin)) };
  } catch (err) {
    if (err instanceof AppError) return { ok: false, error: err.message };
    if (err instanceof z.ZodError) return { ok: false, error: err.issues[0]?.message ?? "Check the details and try again." };
    log("error", "admin action failed", { err: err instanceof Error ? err.stack : String(err) });
    return { ok: false, error: "Something went wrong. Try again in a moment." };
  }
}
