import ToolGuide from "@/components/ToolGuide";
import { MAX_MERGE_FILES } from "@/lib/pdf/merge";

const strong = "font-medium text-zinc-900";

/** Help text under Combine. Only describes what Combine does today. */
export default function CombineGuide() {
  return (
    <ToolGuide
      toolName="Combine"
      steps={[
        <>Choose <strong className={strong}>PDF</strong> or <strong className={strong}>PowerPoint</strong> at the top. Each combines files of that type.</>,
        <>Drop two or more files on the box above, or click it to choose them. You can add up to {MAX_MERGE_FILES}.</>,
        <>Put them in order: drag the rows, or use the arrows. Remove any you don&apos;t want with ✕.</>,
        <>Give the new file a name if you like, then combine and download it.</>,
      ]}
      files={[
        ["PDF", <>Any PDFs that aren&apos;t locked with a password. Every page is kept, in the order you choose.</>],
        ["PowerPoint", <>.pptx presentations. Each slide keeps its own design, layout and pictures.</>],
        ["Limits", <>Up to {MAX_MERGE_FILES} files at once. The size limit for all the files together is shown if you go over it.</>],
      ]}
      faqs={[
        { q: "Are my files uploaded?", a: <>No. Your files are combined inside your browser, on your device. They never leave it.</> },
        { q: "Can I combine a PDF with a PowerPoint?", a: <>Not directly. Each combine uses one type. You can turn a PDF into PowerPoint slides with Convert first, then combine the presentations.</> },
        { q: "Why was my file refused?", a: <>Password-protected files can&apos;t be combined, and neither can PowerPoint files with macros. Damaged files and files with no pages or slides are refused too. The message next to the file says which.</> },
        {
          q: "Will my combined presentation look the same?",
          a: <>Mostly. The first presentation decides the slide size, so slides from a presentation with a different size may not fit exactly. Comments and embedded fonts from the second presentation onwards aren&apos;t included. You&apos;ll see a note if any of this applies.</>,
        },
        {
          q: "Do links, bookmarks and forms still work?",
          a: <>Each page&apos;s content, links and comments are kept. Bookmarks (the table of contents in the side panel) and fillable form fields may not survive, so check them if your PDF relies on them.</>,
        },
      ]}
    />
  );
}
