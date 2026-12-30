import LegalPage from "@/components/legal/LegalPage";
import { policyMetadata } from "@/server/policy-metadata";

export const generateMetadata = () => policyMetadata("cookies");

export default function Page() {
  return <LegalPage id="cookies" />;
}
