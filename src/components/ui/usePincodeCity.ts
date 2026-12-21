"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { lookupPincode } from "@/app/pincode-actions";
import { useContent } from "@/content/SiteProvider";

type Status = "idle" | "finding" | "found" | "notFound" | "offline";

/**
 * Pincode first, then the city: once all 6 digits are in, the city is looked up and handed to `fill`.
 * The customer can still change the city. `note` is the line to show under the city field.
 */
export function usePincodeCity(pincode: string, fill: (city: string) => void) {
  const { forms: fm } = useContent();
  const [answer, setAnswer] = useState<{ pin: string; status: Status; choices: string[] } | null>(null);
  const complete = /^\d{6}$/.test(pincode);
  const status: Status = !complete ? "idle" : answer?.pin === pincode ? answer.status : "finding";
  const onCity = useEffectEvent(fill);

  useEffect(() => {
    if (!complete) return;
    let live = true;
    lookupPincode(pincode)
      .then(r => {
        if (!live) return;
        if (r.ok) onCity(r.city);
        setAnswer({ pin: pincode, status: r.ok ? "found" : r.reason, choices: r.ok ? r.choices ?? [r.city] : [] });
      })
      .catch(() => live && setAnswer({ pin: pincode, status: "offline", choices: [] }));
    return () => { live = false; };
  }, [pincode, complete]);

  // more than one likely city (Kadi or Mehsana): the customer taps the right one
  const choices = status === "found" && answer ? answer.choices : [];
  const note = { idle: "", finding: fm.pincodeFinding, found: choices.length > 1 ? fm.pincodeChoose : fm.pincodeFound, notFound: fm.pincodeNotFound, offline: fm.pincodeOffline }[status];
  return { status, note, finding: status === "finding", choices: choices.length > 1 ? choices : [] };
}
