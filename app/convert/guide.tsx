import ToolGuide from "@/components/ToolGuide";
import { MAX_FILES } from "./batch";
import { MAX_HTML_BYTES } from "./convert-html";
import { MAX_PIXELS } from "./convert-image";
import { MAX_PDF_BYTES, MAX_PDF_PAGES } from "./convert-pdf";

const MB = 1024 * 1024;

/** Help text under the Convert tool. Only describes what Convert does today. */
export default function ConvertGuide() {
  return (
    <ToolGuide
      toolName="Convert"
      steps={[
        <>Drop your files on the box above, or click it to choose them. You can add up to {MAX_FILES} at once, even of different kinds.</>,
        <>Pick what to turn them into. Only the formats that make sense for your files are shown.</>,
        <>For JPEG, WebP or PowerPoint, move the <strong className="font-medium text-zinc-900">Quality</strong> slider: lower makes smaller files, higher keeps more detail. Your files are converted again as you change it.</>,
        <>Download each file, or all of them together as a .zip.</>,
      ]}
      files={[
        ["Pictures", <>PNG, JPEG, WebP, AVIF and HEIC/HEIF (iPhone photos) become PNG, JPEG or WebP. PNG, JPEG, WebP and AVIF can also become an HTML page with the picture inside. Up to {MAX_PIXELS / 1_000_000} megapixels.</>],
        ["Web pages", <>HTML files become PNG, JPEG or WebP pictures of the page, laid out 1,280 pixels wide. Up to {MAX_HTML_BYTES / MB} MB.</>],
        ["Videos", <>MP4 videos become MP3 audio (just the sound).</>],
        ["PDFs", <>PDFs become PowerPoint (.pptx) files, one slide per page. Up to {MAX_PDF_BYTES / MB} MB and {MAX_PDF_PAGES} pages.</>],
      ]}
      faqs={[
        { q: "Are my files uploaded?", a: <>No. Everything is converted inside your browser, on your device. Your files never leave it.</> },
        {
          q: "Can I edit the text in a PowerPoint made from a PDF?",
          a: <>No. Each slide is a picture of a PDF page, so it looks exactly like the PDF, but the words can&apos;t be edited or searched in PowerPoint. You can still add your own text boxes on top.</>,
        },
        {
          q: "Why can't I turn a picture into AVIF or HEIC?",
          a: <>Web browsers can read those formats but can&apos;t create them. WebP is a good alternative: it makes small files and opens almost everywhere.</>,
        },
        {
          q: "Why is my HEIC photo skipped when I choose HTML?",
          a: <>Most browsers can&apos;t show HEIC pictures, so a web page with one inside wouldn&apos;t display. Convert it to JPEG or PNG instead.</>,
        },
        {
          q: "What happens to see-through parts of a picture?",
          a: <>PNG and WebP keep them. JPEG can&apos;t be see-through, so those parts become white.</>,
        },
        {
          q: "Why does my web page look different as a picture?",
          a: <>For safety, the page&apos;s scripts don&apos;t run and nothing is loaded from other websites, so pictures and fonts hosted elsewhere won&apos;t appear, and pages built by scripts may come out mostly empty. Very long pages are cut off at 16,000 pixels tall.</>,
        },
        {
          q: "My video didn't become an MP3. Why?",
          a: <>The video needs a sound track, and your browser needs to be able to read it. If you see a message about your browser, try a recent version of Chrome, Edge or Firefox.</>,
        },
        {
          q: "Can I convert a password-protected PDF?",
          a: <>No. Remove the password first (for example in Acrobat or Preview), then add the PDF again.</>,
        },
      ]}
    />
  );
}
