import type { Metadata } from "next";
import AnnotateTool from "./AnnotateTool";
import AnnotateGuide from "./guide";

export const metadata: Metadata = {
  title: "Annotate",
  description:
    "Highlight, underline, add notes, draw and type on PDFs and pictures, then download a marked-up copy. Your file never leaves your device.",
};

export default function Page() {
  return (
    <section className="mx-auto max-w-7xl px-2 py-4 sm:px-4">
      <AnnotateTool />
      <div className="px-2 pb-12">
        <AnnotateGuide />
      </div>
    </section>
  );
}
