import type { Metadata } from "next";
import ComingSoon from "../coming-soon";

export const metadata: Metadata = { title: "Annotate" };

export default function Page() {
  return <ComingSoon slug="annotate" />;
}
