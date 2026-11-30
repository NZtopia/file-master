import type { Metadata } from "next";
import ComingSoon from "../coming-soon";

export const metadata: Metadata = { title: "Combine" };

export default function Page() {
  return <ComingSoon slug="combine" />;
}
