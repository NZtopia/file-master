import type { Metadata } from "next";
import SubToolComingSoon from "../_components/SubToolComingSoon";

export const metadata: Metadata = { title: "Compress images" };

export default function Page() {
  return (
    <SubToolComingSoon name="Compress" tagline="Make your pictures smaller." />
  );
}
