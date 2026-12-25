import { designLabels, type artworkForAdmin, type artworkOrder } from "@/server/artwork";
import { approvalDeadline, fmtDate } from "@/lib/catalog";
import { ArtworkReview } from "./ArtworkReview";
import { Card, Status } from "./ui";

/** Read when the page is built for the admin (a dynamic page, never cached). */
const hasPassed = (d: Date) => Date.now() > d.getTime();

type Order = Pick<NonNullable<Awaited<ReturnType<typeof artworkOrder>>>, "id" | "status" | "items" | "artworkFeedback" | "placedAt" | "dispatchDueAt" | "dispatchGuaranteed">;

/** The artwork of one order with its decisions and dates: on the order's page, and on the Artwork screen. */
export function ArtworkCard({ order: o, files, rules, canEdit, seesPhone = false }: {
  order: Order; files: Awaited<ReturnType<typeof artworkForAdmin>>; rules: { approvalDays: number; dispatchDays: number }; canEdit: boolean;
  /** this admin can see the customer's number, so the screen may suggest calling */
  seesPhone?: boolean;
}) {
  const deadline = approvalDeadline(o.placedAt, rules.approvalDays);
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="pw-h4">Artwork</h2>
        {o.status === "artwork_pending" && <Status value="artwork_pending" />}
      </div>
      <div className="mt-4">
        <ArtworkReview orderId={o.id} status={o.status} feedback={o.artworkFeedback} files={files} designs={designLabels(o.items)} canEdit={canEdit} seesPhone={seesPhone} />
      </div>
      <div className="mt-5 rounded-xl border-2 border-ink bg-yellow-tint px-4 py-3 text-[15px]">
        {o.dispatchDueAt ? (
          <p><span className="font-extrabold">Dispatch by {fmtDate(o.dispatchDueAt)}</span>{" "}
            {o.dispatchGuaranteed ? "· guaranteed (artwork approved in time)" : o.dispatchGuaranteed === false ? `· not guaranteed (approved more than ${rules.approvalDays} days after the order)` : ""}</p>
        ) : o.status === "cancelled" ? <p>Cancelled.</p> : ["placed", "artwork_pending"].includes(o.status) ? (
          <p><span className="font-extrabold">Approve by {fmtDate(deadline)}</span> to guarantee dispatch within {rules.dispatchDays} working days of approval
            {hasPassed(deadline) ? " (this has passed: the date will show as estimated)" : ""}.{seesPhone && " Change these days in Prices & sizes."}</p>
        ) : <p className="meta">Approved before dispatch dates were saved on orders.</p>}
      </div>
    </Card>
  );
}
