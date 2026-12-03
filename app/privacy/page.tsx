import type { Metadata } from "next";
import Link from "next/link";
import TextPage, { ContactEmail } from "@/components/TextPage";
import { CONTACT_EMAIL, SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: "Privacy",
  description: `How ${SITE_NAME} handles your files and data: files are processed on your device and never uploaded.`,
};

export default function Page() {
  return (
    <TextPage
      title="Privacy"
      intro="Your files stay on your device. Here's exactly what that means, and what information we and our advertising partners do use."
      updated="3 December 2026"
    >
      <h2>Your files are never uploaded</h2>
      <p>
        Every tool on {SITE_NAME} (Convert, Annotate, Image tools and Combine) works inside your web browser, on your own
        device. When you add a file, it is read and processed by your browser. It is not sent to us or to anyone else, and
        we never see, store or keep copies of it.
      </p>
      <p>
        Some tools download extra parts the first time you use them, such as the AI models for upscaling pictures or the
        code that reads iPhone (HEIC) photos. These are downloads <em>to</em> your device from our website; nothing about
        your files is sent back.
      </p>

      <h2>What we store on your device</h2>
      <p>To make the tools work smoothly, your browser keeps a few things on your device. None of it is sent to us:</p>
      <ul>
        <li>
          <strong>Annotate</strong> saves the file you&apos;re working on, your marks and your colour labels in your
          browser&apos;s storage (IndexedDB), so a refresh doesn&apos;t lose your work. &ldquo;Clear &amp; close&rdquo; removes it.
        </li>
        <li>
          <strong>Image tools</strong> remember for the current tab whether you had work open, and the upscaler keeps its
          AI model files so it can work offline next time.
        </li>
      </ul>
      <p>You can remove all of this at any time by clearing your browser&apos;s site data for {SITE_NAME}.</p>

      <h2>Information collected when you visit</h2>
      <p>
        Like any website, the servers that deliver {SITE_NAME} receive basic technical information when your browser loads
        a page, such as your IP address, browser type and the address of the page. This is needed to deliver the site and
        keep it secure. We don&apos;t use it to identify you, and we don&apos;t sell it.
      </p>
      <p>We don&apos;t ask you to create an account, and we don&apos;t collect your name or email address unless you contact us.</p>

      <h2>Advertising and cookies</h2>
      <p>
        {SITE_NAME} is free to use and is paid for by advertising. We use <strong>Google AdSense</strong> to show ads.
      </p>
      <ul>
        <li>
          Third-party vendors, including Google, use cookies to show ads based on your previous visits to this website or
          other websites.
        </li>
        <li>
          Google&apos;s use of advertising cookies lets it and its partners show you ads based on your visits to this site
          and/or other sites on the internet.
        </li>
        <li>
          Google explains how it uses this information in{" "}
          <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener noreferrer">
            How Google uses information from sites or apps that use our services
          </a>
          .
        </li>
      </ul>
      <p>
        Ads are shown around the tools only. Advertisers never get access to your files, because your files never leave
        your device.
      </p>

      <h2>How to opt out of personalised ads</h2>
      <ul>
        <li>
          You can turn off personalised advertising from Google in{" "}
          <a href="https://www.google.com/settings/ads" target="_blank" rel="noopener noreferrer">
            Google&apos;s Ads Settings
          </a>
          .
        </li>
        <li>
          You can opt out of personalised ads from many other advertising companies at{" "}
          <a href="https://www.aboutads.info/choices/" target="_blank" rel="noopener noreferrer">
            aboutads.info/choices
          </a>{" "}
          or, in Europe, at{" "}
          <a href="https://www.youronlinechoices.eu/" target="_blank" rel="noopener noreferrer">
            youronlinechoices.eu
          </a>
          .
        </li>
        <li>You can also block or delete cookies in your browser&apos;s settings. You&apos;ll still see ads, but they won&apos;t be personalised.</li>
      </ul>
      <p>
        Where the law requires it (for example in the European Economic Area, the UK and Switzerland), you&apos;ll be asked
        for your consent before cookies are used to personalise ads.
      </p>

      <h2>Children</h2>
      <p>{SITE_NAME} is not aimed at children under 13, and we don&apos;t knowingly collect information from them.</p>

      <h2>Changes to this policy</h2>
      <p>If we change how we handle information, we&apos;ll update this page and the date at the top.</p>

      <h2>Contact</h2>
      <p>
        Questions about privacy? Email us at <ContactEmail email={CONTACT_EMAIL} />, or see the{" "}
        <Link href="/contact">contact page</Link>.
      </p>
    </TextPage>
  );
}
