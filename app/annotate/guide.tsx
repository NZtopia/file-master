import ToolGuide from "@/components/ToolGuide";
import { MAX_IMAGE_PIXELS } from "@/lib/annotate/types";

/** Help text under Annotate. Only describes what Annotate does today. */
export default function AnnotateGuide() {
  return (
    <ToolGuide
      toolName="Annotate"
      steps={[
        <>Drop a PDF or a picture on the box above, or click it to choose one.</>,
        <>Pick a tool from the toolbar: highlight, underline or cross out text, add a highlight with a note, a sticky note or a text box, draw with the pen, or add a rectangle, circle, arrow or line. Choose a colour next to the tools.</>,
        <>To change something, use <strong className="font-medium text-zinc-900">Select</strong>: click a mark to move it, resize it, change its colour or delete it. Ctrl+Z undoes.</>,
        <>Open <strong className="font-medium text-zinc-900">Annotations</strong> to see every mark and note in one list, filter them by colour label, and jump to any of them.</>,
        <>Click <strong className="font-medium text-zinc-900">Download</strong> and choose a format. For a PDF that&apos;s an Editable or Flattened PDF; for a picture, PNG or JPG. You can also download your highlights and notes as a text summary.</>,
      ]}
      files={[
        ["PDFs", <>Any PDF that isn&apos;t locked with a password. Long PDFs (hundreds of pages) are fine. Scanned PDFs work too, but as they&apos;re pictures of pages, text tools like Highlight can&apos;t be used on them.</>],
        ["Pictures", <>JPG, PNG, WebP and HEIC/HEIF (iPhone photos), up to {MAX_IMAGE_PIXELS / 1_000_000} megapixels. Downloaded at full size as PNG or JPG.</>],
        ["Downloads", <>Editable PDF, Flattened PDF, PNG, JPG, and a notes summary (.md text file).</>],
      ]}
      faqs={[
        { q: "Is my file uploaded?", a: <>No. Your file is opened and annotated in your browser, on your device. It never leaves it.</> },
        {
          q: "What's the difference between Editable and Flattened PDF?",
          a: <>An <strong className="font-medium text-zinc-900">Editable</strong> PDF keeps your marks as real PDF comments, so they can still be changed in Adobe Acrobat, Edge or Preview. A <strong className="font-medium text-zinc-900">Flattened</strong> PDF draws them into the pages, so everyone sees them exactly the same way, but they can&apos;t be edited. Sticky notes appear as icons without their text in a flattened copy.</>,
        },
        {
          q: "Will I lose my work if I close the tab?",
          a: <>No. Your file and marks are saved in your browser as you go, so a refresh or closing the tab brings them back. Only your most recent file is kept. &ldquo;Clear &amp; close&rdquo; removes it. In a private window your browser may not allow saving; you&apos;ll see a note at the bottom if so.</>,
        },
        {
          q: "What are colour labels?",
          a: <>Each highlight colour can have a meaning, such as Yellow for &ldquo;Important&rdquo; or Green for &ldquo;Definition&rdquo;. Click a colour&apos;s circle to change it, use &ldquo;+&rdquo; to add a label, or &ldquo;⋯&rdquo; to rename or delete one. Labels are used in the Annotations list and in the notes summary.</>,
        },
        {
          q: "Why can't I highlight text in my PDF?",
          a: <>The page is probably a scan, which is a picture of a page with no real text in it. You can still draw, add sticky notes, text boxes and shapes.</>,
        },
        {
          q: "Does it open comments made in other apps?",
          a: <>Yes. Comments already in a PDF (for example from Acrobat) are shown and kept when you download, but they can&apos;t be moved or edited here.</>,
        },
        { q: "Can I annotate Word or PowerPoint files?", a: <>Not yet. Save them as PDF first, then open the PDF here.</> },
      ]}
    />
  );
}
