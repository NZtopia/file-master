import type { Metadata } from "next";
import PdfEditorTool from "./PdfEditorTool";

export const metadata: Metadata = { title: "Edit PDF" };

export default function Page() {
  return (
    <section className="mx-auto max-w-[1600px] px-2 py-4 sm:px-4">
      <PdfEditorTool />
    </section>
  );
}
