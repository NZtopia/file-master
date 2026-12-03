import type { Metadata } from "next";
import Combine from "./combine";
import CombineGuide from "./guide";

export const metadata: Metadata = {
  title: "Combine",
  description:
    "Combine several PDFs, or several PowerPoint presentations, into one file in the order you choose. On your device.",
};

export default function Page() {
  return (
    <section className="mx-auto max-w-2xl px-4 py-16 sm:px-6 sm:py-20">
      <div className="text-center">
        <h1 className="text-4xl font-semibold tracking-[-0.03em] text-zinc-900 sm:text-5xl">
          Combine files
        </h1>
        <p className="mt-4 text-lg text-zinc-500">
          Put several PDFs or PowerPoint presentations into one file, in the
          order you choose. Everything happens on your device; nothing is
          uploaded.
        </p>
      </div>
      <div className="mt-10">
        <Combine />
      </div>
      <CombineGuide />
    </section>
  );
}
