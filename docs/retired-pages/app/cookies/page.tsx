import type { Metadata } from "next";
import LegalDoc from "@/components/layout/LegalDoc";

export const metadata: Metadata = { title: "Cookie policy", description: "What Pouchwale Mini stores in your browser and why." };

export default function CookiesPage() {
  return (
    <LegalDoc current="/cookies" title={["Cookie", "policy."]}
      intro="Short version: no advertising or tracking cookies. We only keep what makes the shop work."
      sections={[
        { title: "What we store in your browser", body: <ul className="space-y-2">
          <li>Your cart, so it is still there when you come back.</li>
          <li>Your recent orders on this device, for quick tracking.</li>
          <li>A note that you have watched the intro film, so it does not play again.</li>
        </ul> },
        { title: "Where it lives", body: <p>These are kept in your browser’s local storage on your device. They are not sent to us with every page, and clearing your browser data removes them.</p> },
        { title: "What we don’t use", body: <p>No advertising cookies, no third-party tracking and no analytics today.</p> },
        { title: "If this changes", body: <p>If we add analytics or login sessions, we will list them here first and ask for your consent where the law requires it.</p> },
      ]} />
  );
}
