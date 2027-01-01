"use client";

import { saveGstPortal } from "@/app/admin/invoice-actions";
import { Secret, Switch } from "./IntegrationsEditor";
import { Card } from "./ui";
import { useForm } from "./useForm";
import { useSave } from "./useSave";

type View = { on: boolean; username: string; apiKey: string | null; apiSecret: string | null; password: string | null };

/** Admin → Invoice setup: the login the site uses to register invoices with the government. */
export function GstPortalEditor({ initial }: { initial: View }) {
  const { v, setV, was, saved } = useForm({ on: initial.on, username: initial.username, apiKey: "", apiSecret: "", password: "" });
  const { run, pending, Notice } = useSave();
  const set = (patch: Partial<typeof v>) => setV(s => ({ ...s, ...patch }));
  return (
    <form className="mt-6 max-w-[900px]" onSubmit={e => { e.preventDefault(); run(() => saveGstPortal(v, was), "", () => { const blank = { apiKey: "", apiSecret: "", password: "" }; set(blank); saved({ ...v, ...blank }); }); }}>
      <Card>
        <h2 className="pw-h4">Government e-invoice portal</h2>
        <p className="mt-2 font-semibold">{initial.on ? "On. Invoices and credit notes for customers with a GSTIN are registered the moment they are approved, and then emailed to the customer." : "Off. For customers with a GSTIN the accountant makes the invoice in your own accounts and uploads its PDF on the order’s invoice page. Nothing below is needed for that."}</p>
        <ol className="ml-5 mt-4 grid list-decimal gap-1">
          <li>Save the company GSTIN, city and pincode above first.</li>
          <li>Make an account on Sandbox.co.in and copy its live API key and secret.</li>
          <li>On einvoice1.gst.gov.in open API Registration, then User Credentials, then Create API User. Choose “Through GSP” and pick Quicko Infosoft Pvt. Ltd. Copy the user name and password you make there.</li>
          <li>Fill in the four boxes, tick the switch and save. The site checks the login before it turns on.</li>
        </ol>
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <Secret label="Sandbox.co.in API key" saved={initial.apiKey} value={v.apiKey} onChange={apiKey => set({ apiKey })} />
          <Secret label="Sandbox.co.in API secret" saved={initial.apiSecret} value={v.apiSecret} onChange={apiSecret => set({ apiSecret })} />
          <label className="grid content-start gap-1"><span className="field-label">E-invoice portal API user name</span><input className="field" maxLength={300} autoComplete="off" spellCheck={false} value={v.username} onChange={e => set({ username: e.target.value })} /></label>
          <Secret label="E-invoice portal API password" saved={initial.password} value={v.password} onChange={password => set({ password })} />
        </div>
        <div className="mt-5"><Switch checked={v.on} onChange={on => set({ on })} label="Register invoices with the government automatically" /></div>
        <p className="meta mt-2">The keys are stored encrypted. Invoices for customers without a GSTIN are not registered one by one: they are in the monthly GST Excel file.</p>
        <div className="mt-5 grid justify-items-start gap-3"><Notice /><button className="btn btn-pink" disabled={pending}>{pending ? "Checking…" : v.on ? "Check and save" : "Save"}</button></div>
      </Card>
    </form>
  );
}
