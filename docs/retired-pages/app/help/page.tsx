import type { Metadata } from "next";
import PageHero from "@/components/layout/PageHero";
import Faq from "./Faq";

export const metadata: Metadata = {
  title: "Help centre",
  description: "Answers about MOQ, dispatch time, artwork, payments, the ±200 rule and refunds.",
};

export default function HelpPage() {
  return (
    <>
      <PageHero color="pink" title={["Questions?", "Straight answers."]}
        intro="MOQ, dispatch time, artwork, payments and refunds — explained in plain words." />
      <Faq />
    </>
  );
}
