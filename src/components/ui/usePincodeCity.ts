"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { lookupPincode } from "@/app/pincode-actions";
import { useContent } from "@/content/SiteProvider";

type Status = "idle" | "finding" | "found" | "notFound" | "offline";

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Pincode first, then the city: once all 6 digits are in, the city is looked up and handed to `fill`.
 * A city the customer typed themselves is kept; one filled in from an earlier pincode is replaced, or cleared when
 * the new pincode can't be found. `note` is the line to show under the city field, `choices` the taps.
 */
export function usePincodeCity(pincode: string, city: string, fill: (city: string) => void) {
  const { forms: fm } = useContent();
  const [answer, setAnswer] = useState<{ pin: string; status: Status; choices: string[] } | null>(null);
  const complete = /^\d{6}$/.test(pincode);
  const status: Status = !complete ? "idle" : answer?.pin === pincode ? answer.status : "finding";
  /** the cities the last answer offered: a city box holding one of these was filled in by us, not typed */
  const offered = useRef<string[]>([]);

  /** The city box was just filled from the customer's saved details: treat it as theirs, not as one we looked up. */
  const keepCity = () => { offered.current = []; };

  const onAnswer = useEffectEvent((ok: boolean, best: string, choices: string[]) => {
    const ours = !city.trim() || offered.current.some(c => same(c, city));
    if (ok) {
      if (ours) fill(best);
      offered.current = choices;
    } else if (ours && city.trim()) fill(""); // the city from the old pincode would be wrong now
  });

  useEffect(() => {
    if (!complete) return;
    let live = true;
    lookupPincode(pincode)
      .then(r => {
        if (!live) return;
        const choices = r.ok ? (r.choices?.length ? r.choices : [r.city]) : [];
        onAnswer(r.ok, r.ok ? r.city : "", choices);
        setAnswer({ pin: pincode, status: r.ok ? "found" : r.reason, choices });
      })
      .catch(() => {
        if (!live) return;
        onAnswer(false, "", []);
        setAnswer({ pin: pincode, status: "offline", choices: [] });
      });
    return () => { live = false; };
  }, [pincode, complete]);

  // taps when there is more than one likely city (Kadi or Mehsana), or when the box holds another city the
  // customer typed and the pincode suggests something else
  const found = status === "found" && answer ? answer.choices : [];
  const theirs = !!city.trim() && !found.some(c => same(c, city));
  const choices = found.length > 1 || theirs ? found : [];
  const foundNote = theirs ? fm.pincodeSuggest : choices.length ? fm.pincodeChoose : fm.pincodeFound;
  const note = { idle: "", finding: fm.pincodeFinding, found: foundNote, notFound: fm.pincodeNotFound, offline: fm.pincodeOffline }[status];
  return { status, note, finding: status === "finding", choices, keepCity };
}
