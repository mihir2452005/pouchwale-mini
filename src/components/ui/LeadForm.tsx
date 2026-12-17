"use client";

import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Check, ChevronDown, CircleAlert } from "lucide-react";
import { submitLead, type LeadKind, type LeadState } from "@/app/lead-actions";
import { ArrowGo, Roll } from "@/components/ui/Hover";
import { scrollToY } from "@/components/layout/SmoothScroll";

export type LeadField = {
  name: string;
  label: string;
  type?: "text" | "email" | "tel" | "textarea" | "select";
  options?: readonly string[];
  autoComplete?: string;
  optional?: boolean;
  wide?: boolean;
  defaultValue?: string;
  hint?: string;
};

/**
 * Enquiry form: validated by the submitLead Server Function, errors shown under each field,
 * focus moves to the first problem, and a colour-block thank-you wipes in on success.
 */
export default function LeadForm({ kind, fields, submit, done, note }: {
  kind: LeadKind;
  fields: LeadField[];
  submit: string;
  done: { title: string; body: string };
  note?: string;
}) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [state, setState] = useState<LeadState>({ status: "idle" });
  const [pending, start] = useTransition();
  const still = useReducedMotion();
  const errors = state.status === "error" ? state.errors : {};

  // after a failed submit, take the user straight to the first field that needs fixing.
  // The smooth scroller would cancel the browser's own focus scroll, so glide there through it.
  useEffect(() => {
    if (state.status !== "error") return;
    const field = form.current?.querySelector<HTMLElement>("[aria-invalid='true']");
    if (!field) return;
    const label = form.current?.querySelector(`label[for="${field.id}"]`) ?? field;
    const top = label.getBoundingClientRect().top;
    if (top < 140 || top > window.innerHeight - 120) scrollToY(window.scrollY + top - 160);
    field.focus({ preventScroll: true });
  }, [state]);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    start(async () => setState(await submitLead(kind, data)));
  }

  if (state.status === "ok") {
    return (
      <motion.div role="status"
        initial={still ? false : { clipPath: "inset(0 100% 0 0)" }} animate={{ clipPath: "inset(0 0% 0 0)" }}
        transition={{ duration: 0.36, ease: [0.2, 0.8, 0.2, 1] }}
        className="rounded-[20px] border-[3px] border-ink bg-yellow p-8 shadow-pw-lg md:p-12">
        <span className="grid h-16 w-16 place-items-center rounded-full border-2 border-ink bg-pink text-white"><Check size={30} strokeWidth={3} /></span>
        <p className="pw-h2 mt-6">{done.title}</p>
        <p className="mt-3 max-w-[48ch] text-[18px] font-semibold leading-[1.5]">{done.body}</p>
        <p className="meta mt-6 !text-ink">Reference {state.ref}</p>
      </motion.div>
    );
  }

  return (
    <form ref={form} onSubmit={onSubmit} noValidate className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
      {fields.map(f => {
        const fid = `${id}-${f.name}`;
        const err = errors[f.name]?.[0];
        const described = [f.hint && `${fid}-hint`, err && `${fid}-err`].filter(Boolean).join(" ") || undefined;
        const common = {
          id: fid, name: f.name, defaultValue: f.defaultValue, autoComplete: f.autoComplete,
          required: !f.optional, "aria-invalid": err ? true : undefined, "aria-describedby": described,
          className: `field ${err ? "!border-pink-shade" : ""}`,
        };
        return (
          <div key={f.name} className={f.wide || f.type === "textarea" ? "sm:col-span-2" : undefined}>
            <label htmlFor={fid} className="field-label">
              {f.label}{f.optional && <span className="normal-case tracking-normal"> (optional)</span>}
            </label>
            {f.type === "textarea" ? (
              <textarea {...common} rows={4} className={`${common.className} resize-y`} />
            ) : f.type === "select" ? (
              <div className="relative">
                <select {...common} defaultValue={f.defaultValue ?? ""} className={`${common.className} appearance-none pr-12`}>
                  <option value="" disabled>Choose one</option>
                  {f.options?.map(o => <option key={o} value={o}>{o}</option>)}
                </select>
                <ChevronDown aria-hidden size={20} strokeWidth={2.4} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2" />
              </div>
            ) : (
              <input {...common} type={f.type ?? "text"} inputMode={f.type === "tel" ? "tel" : undefined} />
            )}
            {f.hint && <p id={`${fid}-hint`} className="meta mt-2">{f.hint}</p>}
            {err && (
              <p id={`${fid}-err`} className="mt-2 flex items-center gap-2 text-[14px] font-bold">
                <CircleAlert aria-hidden size={16} strokeWidth={2.6} className="shrink-0 text-pink-shade" />{err}
              </p>
            )}
          </div>
        );
      })}
      {errors.form?.[0] && (
        <p role="alert" className="flex items-center gap-2 text-[15px] font-bold sm:col-span-2">
          <CircleAlert aria-hidden size={18} strokeWidth={2.6} className="shrink-0 text-pink-shade" />{errors.form[0]}
        </p>
      )}
      <div className="flex flex-col items-start gap-4 pt-2 sm:col-span-2 sm:flex-row sm:items-center">
        <button type="submit" disabled={pending} className="btn btn-pink btn-pop">
          <Roll>{pending ? "Sending…" : submit}</Roll> <ArrowGo />
        </button>
        {note && <p className="meta">{note}</p>}
      </div>
    </form>
  );
}
