import { Suspense } from "react";
import Account from "./Account";

export default function AccountPage() {
  return (
    <Suspense fallback={<div className="min-h-[70vh]" />}>
      <Account />
    </Suspense>
  );
}
