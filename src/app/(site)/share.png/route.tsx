import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { getPricing, rulesOf } from "@/server/site";
import { SHARE_IMAGE } from "@/lib/seo";

/**
 * /share.png: the picture shown when the shop's link is shared (WhatsApp, LinkedIn, X…), 1200 × 630.
 * A fixed address so the share tags and the product data for search engines can both point at it.
 */
const size = { width: SHARE_IMAGE.width, height: SHARE_IMAGE.height };

/** The site's own fonts (Mada 900 for the headline, Mulish for the rest), as TTF from Google Fonts; the built-in font if that fails. */
async function font(family: string, weight: number) {
  try {
    const css = await (await fetch(`https://fonts.googleapis.com/css2?family=${family}:wght@${weight}`)).text();
    const url = css.match(/src: url\((.+?)\) format\('(?:truetype|opentype)'\)/)?.[1];
    if (!url) return null;
    return { name: family, data: await (await fetch(url)).arrayBuffer(), weight: weight as 700 | 900, style: "normal" as const };
  } catch {
    return null;
  }
}

export async function GET() {
  const rules = rulesOf(await getPricing());
  const logo = `data:image/png;base64,${(await readFile(join(process.cwd(), "public/brand/logo-white.png"))).toString("base64")}`;
  const minQty = (rules.quantities[0] ?? 500).toLocaleString("en-IN");
  const fonts = (await Promise.all([font("Mada", 900), font("Mulish", 700)])).filter(f => f !== null);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 64, background: "#FE4587", color: "#FFFFFF", fontFamily: "Mulish, sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse draws plain <img> */}
          <img src={logo} alt="" width={300} height={127} />
          <div style={{ display: "flex", padding: "8px 22px", borderRadius: 999, border: "4px solid #111111", background: "#F3E33F", color: "#111111", fontSize: 34, fontWeight: 700 }}>MINI</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ display: "flex", fontFamily: "Mada, sans-serif", fontSize: 92, fontWeight: 900, lineHeight: 0.95, textTransform: "uppercase", flexDirection: "column" }}><span>Custom printed</span><span>stand-up pouches</span></div>
          <div style={{ display: "flex", fontSize: 36, fontWeight: 700, color: "#111111" }}>From {minQty} pieces · matte or gloss · zipper or no zipper</div>
        </div>
        <div style={{ display: "flex" }}>
          <div style={{ display: "flex", padding: "16px 30px", borderRadius: 999, border: "4px solid #111111", background: "#F3E33F", color: "#111111", fontSize: 34, fontWeight: 700, boxShadow: "8px 8px 0 0 #111111" }}>
            Dispatched in {rules.dispatchDays} working days, or 100% refund
          </div>
        </div>
      </div>
    ),
    { ...size, fonts },
  );
}
