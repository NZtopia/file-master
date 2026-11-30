import type { Metadata } from "next";
import SubToolComingSoon from "../_components/SubToolComingSoon";

export const metadata: Metadata = { title: "Upscale images" };

export default function Page() {
  return (
    <SubToolComingSoon
      name="Upscale"
      tagline="Make your pictures bigger and sharper."
    />
  );
}
