import { artworkForAdmin, designLabels, jobsBySlot, type artworkOrder } from "@/server/artwork";
import { can, type Admin } from "@/server/auth";
import { designerList, designerOf, worksOn } from "@/server/designers";
import { ARTWORK_PERMS } from "@/server/permissions";
import { getSetup } from "@/server/production";
import { approvalDeadline, fmtDate } from "@/lib/catalog";
import { chatOpen } from "@/lib/chat";
import { ArtworkReview } from "./ArtworkReview";
import { DesignerPicker } from "./DesignerPicker";
import { Card, Status } from "./ui";

/** Read when the page is built for the admin (a dynamic page, never cached). */
const hasPassed = (d: Date) => Date.now() > d.getTime();

type Order = Pick<NonNullable<Awaited<ReturnType<typeof artworkOrder>>>, "id" | "status" | "items" | "artworkFeedback" | "placedAt" | "dispatchDueAt" | "dispatchGuaranteed">;

/** The artwork of one order with its decisions and dates: on the order's page, and on the Artwork screen. */
export async function ArtworkCard({ order: o, admin, rules, seesPhone = false }: {
  order: Order; admin: Admin; rules: { approvalDays: number; dispatchDays: number };
  /** this admin can see the customer's number, so the screen may suggest calling */
  seesPhone?: boolean;
}) {
  const canRoute = can(admin, ARTWORK_PERMS);
  const [files, proofs, jobs, setup, designer, designers, canDesign] = await Promise.all([
    artworkForAdmin(o.id), artworkForAdmin(o.id, "proof"), jobsBySlot(o.id), getSetup(), designerOf(o.id), canRoute ? designerList() : [], worksOn(admin, o.id),
  ]);
  const deadline = approvalDeadline(o.placedAt, rules.approvalDays);
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="pw-h4">Artwork</h2>
        {o.status === "artwork_pending" && <Status value="artwork_pending" />}
      </div>
      {canRoute && jobs.size > 0 && chatOpen(o.status) && <div className="mt-4"><DesignerPicker orderId={o.id} designers={designers} current={designer} /></div>}
      <div className="mt-4">
        <ArtworkReview orderId={o.id} status={o.status} feedback={o.artworkFeedback} files={files} proofs={proofs} designs={designLabels(o.items)}
          jobs={[...jobs.values()].map(j => ({ slot: j.slot, art: j.art, designerNote: j.designerNote, customerNote: j.customerNote, proof: j.proof }))}
          designers={designers} designer={designer?.active ? designer.id : null}
          canRoute={canRoute} canDesign={canDesign} canRecord={setup.phoneApproval && can(admin, "orders.update")} seesPhone={seesPhone} />
      </div>
      <div className="mt-5 rounded-xl border-2 border-ink bg-yellow-tint px-4 py-3 text-[15px]">
        {o.dispatchDueAt ? (
          <p><span className="font-extrabold">Dispatch by {fmtDate(o.dispatchDueAt)}</span>{" "}
            {o.dispatchGuaranteed ? "· guaranteed (artwork approved in time)" : o.dispatchGuaranteed === false ? `· not guaranteed (approved more than ${rules.approvalDays} days after the order)` : ""}</p>
        ) : o.status === "cancelled" ? <p>Cancelled.</p> : ["placed", "artwork_pending"].includes(o.status) ? (
          <p><span className="font-extrabold">The customer approves by {fmtDate(deadline)}</span> to guarantee dispatch within {rules.dispatchDays} working days of approval
            {hasPassed(deadline) ? " (this has passed: the date will show as estimated)" : ""}.{seesPhone && " Change these days in Prices & sizes."}</p>
        ) : <p className="meta">Approved before dispatch dates were saved on orders.</p>}
      </div>
    </Card>
  );
}
