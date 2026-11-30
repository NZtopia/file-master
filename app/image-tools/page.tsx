import type { Metadata } from "next";
import ComingSoon from "../coming-soon";

export const metadata: Metadata = { title: "Image tools" };

export default function Page() {
  return <ComingSoon slug="image-tools" />;
}
