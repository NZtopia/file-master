import type { Metadata } from "next";
import CombinePdfs from "./combine-pdfs";

export const metadata: Metadata = { title: "Combine" };

export default function Page() {
  return (
    <section className="mx-auto max-w-3xl px-4 py-14 sm:px-6 sm:py-20">
      <h1 className="text-4xl font-semibold tracking-[-0.03em] text-zinc-900 sm:text-5xl">
        Combine PDFs
      </h1>
      <p className="mt-4 text-lg text-zinc-500">
        Put several PDFs into one file, in the order you choose. Everything
        happens on your device; nothing is uploaded.
      </p>
      <div className="mt-10">
        <CombinePdfs />
      </div>
    </section>
  );
}
