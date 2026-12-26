import type { Metadata } from "next";
import { requireAdminPage } from "@/server/auth";
import { bridgeSecretProblem } from "@/server/bridge";
import { codeVersion, currentPublished, liveCodeVersion, liveDifferences, liveSiteUrl, readLiveSnapshot } from "@/server/live";
import { getContentForAdmin, getPricingForAdmin } from "@/server/site";
import { CONTENT } from "@/content/registry";
import { isContentKey } from "@/content/validate";
import { Card, PageHeader, fmtDateTime } from "@/components/admin/ui";
import { PublishToLive } from "@/components/admin/PublishToLive";

export const metadata: Metadata = { title: "Live website" };

const sectionName = (k: string) => (isContentKey(k) ? CONTENT[k].label : k);

export default async function LivePage() {
  await requireAdminPage("live.publish");
  const [live, now, content, pricing, liveCode] = await Promise.all([readLiveSnapshot(), currentPublished(), getContentForAdmin(), getPricingForAdmin(), liveCodeVersion()]);
  const hereCode = codeVersion();
  // both known and different: the two sites were built from different code, so their design differs
  const codeDiffers = Boolean(hereCode && liveCode.code && hereCode !== liveCode.code);
  const diff = liveDifferences(live, now);
  const changes = [...diff.sections.map(sectionName), ...(diff.pricing ? ["Prices & sizes"] : [])];
  // colours and moved parts only show on a live website whose code has the visual editor
  const visualWaiting = liveCode.reached && !liveCode.visual && Object.entries(now.content).some(([k, v]) => (k === "theme" || k === "layout") && v && Object.keys(v).length > 0);
  const drafts = [...content.drafted.map(sectionName), ...(pricing.drafted ? ["Prices & sizes"] : [])];
  const url = liveSiteUrl();
  const ready = Boolean(url && !bridgeSecretProblem());

  return (
    <>
      <PageHeader eyebrow="Website" title="Live website"
        intro="Publish in Website content, Visual editor or Prices & sizes puts a change on the live website straight away. Here you see whether anything is still waiting, and can send everything again." />

      <div className="grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <Card>
          <h2 className="pw-h4">Send to the live website</h2>
          <dl className="mt-4 grid gap-2 text-[15px]">
            <div className="flex flex-wrap justify-between gap-3"><dt className="font-semibold text-fg2">Live website</dt>
              <dd className="font-bold">{url ? <a className="link-line" href={url} target="_blank" rel="noopener">{url.replace(/^https?:\/\//, "")}</a> : "not set"}</dd></div>
            <div className="flex flex-wrap justify-between gap-3"><dt className="font-semibold text-fg2">Last sent</dt>
              <dd className="font-bold">{live.publishedAt ? `${fmtDateTime(live.publishedAt)}${live.publishedBy ? ` by ${live.publishedBy}` : ""}` : "never (the live website shows its built-in words and prices)"}</dd></div>
          </dl>

          <div className="mt-5 border-t-2 border-ink pt-4">
            {changes.length ? (
              <>
                <p className="font-extrabold">Published here, not on the live website yet:</p>
                <ul className="mt-2 flex flex-wrap gap-2">{changes.map(c => <li key={c} className="chip !bg-orange !text-white">{c}</li>)}</ul>
              </>
            ) : <p className="font-bold">The live website shows everything published here.</p>}
          </div>

          {codeDiffers && (
            <div role="alert" className="mt-4 rounded-xl border-2 border-ink bg-pink-tint p-3 text-[14px] font-semibold">
              <p className="font-extrabold">The two websites run different versions of the design.</p>
              <p className="mt-1">This replica is built from code {hereCode}; the live website from {liveCode.code}. The button sends words, logo, prices and sizes only, so layout and design changes don&rsquo;t follow it. Deploy the same code to both websites to make them match.</p>
            </div>
          )}

          {visualWaiting && (
            <div role="alert" className="mt-4 rounded-xl border-2 border-ink bg-pink-tint p-3 text-[14px] font-semibold">
              <p className="font-extrabold">The live website can&rsquo;t show Visual editor changes yet.</p>
              <p className="mt-1">Its code is older than the visual editor, so Colours and Positions &amp; sizes are sent but not shown there; words, logo and prices still work. Deploy this code to the live website to make them show.</p>
            </div>
          )}

          {drafts.length > 0 && (
            <p className="mt-4 rounded-xl border-2 border-ink bg-yellow-tint p-3 text-[14px] font-semibold">
              Saved but not published yet: {drafts.join(", ")}. The live website doesn&rsquo;t show these changes until you publish them.
            </p>
          )}

          <div className="mt-6"><PublishToLive changes={changes.length} drafts={drafts} ready={ready} /></div>
        </Card>

        <Card>
          <h2 className="pw-h4">How it works</h2>
          <ol className="mt-3 grid list-decimal gap-2 pl-5 text-[15px] font-semibold leading-[1.5]">
            <li>Edit in Website content, Visual editor or Prices &amp; sizes, and save.</li>
            <li>Preview it: only you see it.</li>
            <li>Press <b>Publish</b>: the live website shows it within half a minute, also on pages customers already have open. No second step.</li>
            <li>If something is listed here as waiting, press the button on this page to send it. Changes made in the code reach each website only when it is deployed.</li>
          </ol>
          <p className="meta mt-4">Orders, sample kit requests and the OTP on the live website stay as they are today. If the live website can&rsquo;t be reached, it picks the changes up by itself within 15 minutes.</p>
          {!ready && (
            <p className="mt-4 rounded-xl border-2 border-ink bg-pink-tint p-3 text-[14px] font-bold">
              Not connected yet: this site needs LIVE_SITE_URL and BRIDGE_SECRET, and the live website needs LIVE_SOURCE_URL and the same BRIDGE_SECRET.
            </p>
          )}
        </Card>
      </div>
    </>
  );
}
