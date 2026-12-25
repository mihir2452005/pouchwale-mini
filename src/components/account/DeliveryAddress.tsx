"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck, Pencil } from "lucide-react";
import { useContent, useFill } from "@/content/SiteProvider";
import CityChoices from "@/components/ui/CityChoices";
import { usePincodeCity } from "@/components/ui/usePincodeCity";
import { changeDeliveryAddress } from "@/app/account-actions";
import { addressOpen } from "@/lib/address";
import type { CustomerOrder } from "@/server/customer";

/** "Deliver to" on an order in Your orders. The customer can change it until the order is dispatched. */
export default function DeliveryAddress({ o }: { o: CustomerOrder }) {
  const { account: t } = useContent();
  const fill = useFill();
  const [editing, setEditing] = useState(false);
  /** what came of the last change: saved, or why it is not possible any more */
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const open = addressOpen(o.status);

  return (
    <div>
      <h3 className="eyebrow">{t.deliverTo}</h3>
      {editing && open ? (
        <AddressForm o={o} onDone={r => { setEditing(false); setResult(r); }} />
      ) : (
        <>
          <p className="mt-2 font-extrabold">{o.contactName}</p>
          <p className="whitespace-pre-line font-semibold">{o.address}</p>
          <p className="font-semibold">{[o.city, o.pincode].filter(Boolean).join(" · ")}</p>
          {o.gstin && <p className="meta mt-2">{fill(t.gstNumber, { gst: o.gstin })}</p>}
          <p role="status" className="empty:hidden mt-3 flex items-center gap-2 text-[14px] font-bold">
            {result && <>{result.ok ? <CircleCheck size={17} strokeWidth={2.6} aria-hidden className="shrink-0 text-pink" /> : <CircleAlert size={17} strokeWidth={2.6} aria-hidden className="shrink-0 text-pink-shade" />} {result.text}</>}
          </p>
          {open && (
            <>
              <button type="button" className="btn btn-outline mt-4 !py-2 text-[14px]" onClick={() => { setResult(null); setEditing(true); }}>
                <Pencil size={15} strokeWidth={2.4} aria-hidden /> {t.addressChange}
              </button>
              {t.addressNote && <p className="meta mt-2">{t.addressNote}</p>}
            </>
          )}
        </>
      )}
    </div>
  );
}

function AddressForm({ o, onDone }: { o: CustomerOrder; onDone: (result: { ok: boolean; text: string } | null) => void }) {
  const { account: t, checkout: c, forms: fm } = useContent();
  const router = useRouter();
  const [v, setV] = useState({ address: o.address, city: o.city, pincode: o.pincode });
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const pin = usePincodeCity(v.pincode, v.city, city => setV(s => ({ ...s, city })));
  const changed = v.address.trim() !== o.address || v.city.trim() !== o.city || v.pincode !== o.pincode;
  const badPin = pin.status === "notFound" || pin.status === "offline";
  const noteId = `city-note-${o.code}`;

  const save = () => start(async () => {
    setError("");
    const r = await changeDeliveryAddress({ order: o.code, ...v }).catch(() => null);
    if (!r) return setError(fm.offline);
    if (!r.ok && !r.closed) return setError(r.error);
    onDone(r.ok ? { ok: true, text: t.addressSaved } : { ok: false, text: r.error }); // closed: dispatched meanwhile
    router.refresh();
  });

  return (
    <form className="mt-3 grid gap-4" onSubmit={e => { e.preventDefault(); save(); }}>
      <fieldset disabled={pending} className="grid gap-4">
        <label><span className="field-label">{c.addressLabel}</span>
          <textarea className="field min-h-[96px]" autoComplete="street-address" maxLength={600} autoFocus value={v.address} onChange={e => setV(s => ({ ...s, address: e.target.value }))} /></label>
        <label><span className="field-label">{c.pincodeLabel}</span>
          <input className="field" inputMode="numeric" autoComplete="postal-code" maxLength={12} value={v.pincode} onChange={e => setV(s => ({ ...s, pincode: e.target.value.replace(/\D/g, "").slice(0, 6) }))} /></label>
        <div>
          <label><span className="field-label">{c.cityLabel}</span>
            <input className="field" autoComplete="address-level2" maxLength={120} value={v.city} aria-describedby={noteId} aria-busy={pin.finding || undefined}
              onChange={e => setV(s => ({ ...s, city: e.target.value }))} /></label>
          <CityChoices choices={pin.choices} value={v.city} label={c.cityLabel} onPick={city => setV(s => ({ ...s, city }))} />
          <span id={noteId} aria-live="polite" className={`mt-2 block text-[13px] font-semibold ${badPin ? "font-bold text-pink-shade" : "text-fg2"}`}>{pin.note}</span>
        </div>
      </fieldset>
      {error && <p role="alert" className="flex items-center gap-2 text-[14px] font-bold"><CircleAlert aria-hidden size={16} strokeWidth={2.6} className="shrink-0 text-pink-shade" />{error}</p>}
      <div className="flex flex-wrap gap-3">
        <button className="btn btn-pink" disabled={pending || !changed || pin.finding}>{pending ? t.addressSaving : t.addressSave}</button>
        <button type="button" className="btn btn-outline" disabled={pending} onClick={() => onDone(null)}>{t.addressCancel}</button>
      </div>
    </form>
  );
}
