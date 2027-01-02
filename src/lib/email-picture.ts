/**
 * The moving picture on top of every customer email: a pouch drops in, then the logo, the headline and a badge. One
 * drawing for both the editor (Admin → Customer emails, live in the browser) and the GIF inside the email
 * (src/server/email-picture.ts), so what the admin sees is what the customer gets.
 */

export const PICTURE_W = 600, PICTURE_H = 280;

export const PICTURE_CHOICES = {
  text: { slide: "Slides in", pop: "Pops up", type: "Types itself" },
  tag: { pop: "Pops up", stamp: "Stamps down", shake: "Shakes" },
  speed: { slow: "Slow", normal: "Normal", fast: "Fast" },
  // colours that the ink headline reads well on
  pouch: { "#F3E33F": "Yellow", "#9CD9EE": "Light blue", "#FFFFFF": "White", "#FFB59A": "Light orange", "#FFB5D1": "Light pink" },
  back: { "#149EDA": "Blue", "#FE4587": "Pink", "#FF561D": "Orange", "#F3E33F": "Yellow", "#FFFFFF": "White" },
} as const;
type Choices = typeof PICTURE_CHOICES;

export type Picture = { line1: string; line2: string; badge: string } & { [K in keyof Choices]: keyof Choices[K] };
export const MAX_LINE = 40, MAX_BADGE = 16;

export const headlineOf = (p: Picture) => [p.line1, p.line2].map(l => l.trim()).filter(Boolean).join(" ");

/** Seconds until everything has landed, at normal speed. */
export const PICTURE_TIME = 1.4;
export const SPEED: Record<Picture["speed"], number> = { slow: 0.6, normal: 1, fast: 1.6 };

/** The browser's canvas and the server's, as far as they are used here. */
type Ctx = Pick<CanvasRenderingContext2D,
  "setTransform" | "translate" | "rotate" | "scale" | "save" | "restore" | "beginPath" | "closePath" | "moveTo" | "lineTo" | "roundRect" | "fill" | "stroke" | "fillRect" | "setLineDash" | "measureText" | "fillText"
  | "fillStyle" | "strokeStyle" | "lineWidth" | "lineJoin" | "font" | "textAlign" | "textBaseline">;
export type PictureLogo = { width: number; height: number; /** draws it in this box */ draw: (x: number, y: number, w: number, h: number) => void };

const INK = "#111111", LEFT = 43;

/** The picture at `t` seconds (normal speed). `family`: the headline font as the canvas knows it. */
export function drawPicture(ctx: Ctx, t: number, p: Picture, logo: PictureLogo, family: string) {
  const part = (from: number, time: number) => Math.max(0, Math.min(1, (t - from) / time));
  const ease = (x: number) => 1 - (1 - x) ** 3;
  /** lands with a little bounce */
  const bounce = (x: number) => (x <= 0 ? 0 : 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2);
  const at = (x: number, y: number, size: number, turn: number, draw: () => void) => {
    if (size <= 0.02) return;
    ctx.save(); ctx.translate(x, y); ctx.rotate(turn); ctx.scale(size, size); draw(); ctx.restore();
  };
  const font = (size: number) => { ctx.font = `900 ${size}px ${family}`; };

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.setLineDash([]); ctx.lineJoin = "round"; ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";
  ctx.fillStyle = p.back; ctx.fillRect(0, 0, PICTURE_W, PICTURE_H);
  ctx.translate(0, (1 - bounce(part(0, 0.4))) * 250);

  // the pouch: zigzag seal, tear line and hang hole
  const pouch = (dx: number, dy: number) => {
    const teeth = 27, w = 552 / teeth;
    ctx.beginPath(); ctx.moveTo(20 + dx, 320); ctx.lineTo(20 + dx, 24 + dy);
    for (let i = 0; i < teeth; i++) { ctx.lineTo(20 + dx + (i + 0.5) * w, 15 + dy); ctx.lineTo(20 + dx + (i + 1) * w, 24 + dy); }
    ctx.lineTo(572 + dx, 320); ctx.closePath();
  };
  ctx.fillStyle = INK; pouch(8, 8); ctx.fill();
  ctx.fillStyle = p.pouch; ctx.strokeStyle = INK; ctx.lineWidth = 3; pouch(0, 0); ctx.fill(); ctx.stroke();
  ctx.setLineDash([9, 6]); ctx.beginPath(); ctx.moveTo(24, 66); ctx.lineTo(570, 66); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = p.back; ctx.beginPath(); ctx.roundRect(263, 36, 66, 15, 7.5); ctx.fill(); ctx.stroke();

  const fit = Math.min(56 / logo.height, 190 / logo.width), lw = logo.width * fit, lh = logo.height * fit;
  at(LEFT + lw / 2, 109, bounce(part(0.3, 0.3)), 0, () => logo.draw(-lw / 2, -lh / 2, lw, lh));

  const lines = [p.line1, p.line2].map(l => l.trim().toUpperCase()).filter(Boolean);
  font(60);
  const size = Math.min(60, Math.floor(60 * 505 / Math.max(1, ...lines.map(l => ctx.measureText(l).width))));
  const first = lines.length === 1 ? 224 : 200 - (60 - size) * 0.3, step = Math.min(54, size * 0.95 + 2);
  let typed = Math.floor(part(0.5, 0.75) * lines.join("").length + 0.001);
  font(size); ctx.fillStyle = INK;
  lines.forEach((l, i) => {
    const y = first + i * step, x = part(0.5 + i * 0.15, 0.35);
    if (p.text === "type") { ctx.fillText(l.slice(0, Math.max(0, typed)), LEFT, y); typed -= l.length; }
    else if (p.text === "pop") { const w = ctx.measureText(l).width; at(LEFT + w / 2, y - size * 0.32, bounce(x), 0, () => ctx.fillText(l, -w / 2, size * 0.32)); }
    else if (x > 0) ctx.fillText(l, LEFT - (1 - bounce(x)) * 620, y);
  });

  const badge = p.badge.trim().toUpperCase();
  if (badge) {
    font(29);
    const wide = ctx.measureText(badge).width, w = Math.min(250, wide), letters = 29 * w / wide, box = w + 50, x = part(1, 0.35);
    const big = p.tag === "stamp" ? (x <= 0 ? 0 : 1 + 1.3 * (1 - ease(x))) : bounce(x);
    const turn = p.tag === "stamp" ? -0.06 - 0.25 * (1 - ease(x)) : p.tag === "shake" ? Math.sin(x * Math.PI * 5) * 0.13 * (1 - x) : 0;
    at(544 - box / 2, 108, big, turn, () => {
      ctx.fillStyle = INK; ctx.beginPath(); ctx.roundRect(-box / 2 + 5, -17, box, 44, 22); ctx.fill();
      ctx.fillStyle = "#FE4587"; ctx.lineWidth = 3; ctx.beginPath(); ctx.roundRect(-box / 2, -22, box, 44, 22); ctx.fill(); ctx.stroke();
      font(letters); ctx.fillStyle = "#FFFFFF"; ctx.fillText(badge, -w / 2, letters * 0.33);
    });
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
