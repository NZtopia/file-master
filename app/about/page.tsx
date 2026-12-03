import type { Metadata } from "next";
import Link from "next/link";
import TextPage from "@/components/TextPage";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: "About",
  description: `What ${SITE_NAME} is, who makes it, and why your files never leave your device.`,
};

export default function Page() {
  return (
    <TextPage title={`About ${SITE_NAME}`} intro="Free file tools that work on your device, so your files stay yours.">
      <h2>What {SITE_NAME} is</h2>
      <p>{SITE_NAME} is a set of everyday file tools in one place:</p>
      <ul>
        <li>
          <Link href="/convert">Convert</Link>: turn pictures into other formats (including iPhone HEIC photos), web
          pages into pictures, MP4 videos into MP3 audio, and PDFs into PowerPoint slides.
        </li>
        <li>
          <Link href="/annotate">Annotate</Link>: highlight, underline, add notes, draw and type on PDFs and pictures, then
          download a marked-up copy.
        </li>
        <li>
          <Link href="/image-tools">Image tools</Link>: make pictures smaller, sharper and bigger, or crop and straighten
          them.
        </li>
        <li>
          <Link href="/combine">Combine</Link>: put several PDFs, or several PowerPoint presentations, into one file.
        </li>
      </ul>
      <p>There&apos;s no account to create and nothing to install. Open a tool, add your file and download the result.</p>

      <h2>Who runs it</h2>
      <p>
        {SITE_NAME} is built and run by a small independent team. We wanted simple file tools that we&apos;d trust with
        our own files, so we made them work without uploading anything.
      </p>

      <h2>Why everything happens on your device</h2>
      <p>
        Most online file tools upload your file to their servers, process it there, and send it back. {SITE_NAME} does the
        work in your web browser instead. That means:
      </p>
      <ul>
        <li>
          <strong>Your files stay private.</strong> They&apos;re never uploaded, so nobody else can see, keep or leak them.
        </li>
        <li>
          <strong>No queues or upload waits.</strong> There&apos;s no uploading or downloading of big files, and you
          don&apos;t share a server with anyone.
        </li>
        <li>
          <strong>It&apos;s free to run.</strong> Because your device does the work, we can keep the tools free, paid for by
          ads instead of subscriptions.
        </li>
      </ul>
      <p>
        The trade-off is that very large files are limited by your device&apos;s memory, so each tool has sensible size
        limits and tells you clearly if a file is too big.
      </p>

      <h2>Get in touch</h2>
      <p>
        Found a bug or have an idea? We&apos;d love to hear from you on the <Link href="/contact">contact page</Link>.
      </p>
    </TextPage>
  );
}
