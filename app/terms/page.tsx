import type { Metadata } from "next";
import Link from "next/link";
import TextPage, { ContactEmail } from "@/components/TextPage";
import { CONTACT_EMAIL, SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: "Terms",
  description: `The terms for using ${SITE_NAME}'s free file tools.`,
};

export default function Page() {
  return (
    <TextPage title="Terms of use" intro={`The short version: ${SITE_NAME} is free, your files stay yours, and please keep backups.`} updated="3 December 2026">
      <h2>Using {SITE_NAME}</h2>
      <p>
        {SITE_NAME} gives you free tools to convert, annotate, shrink, upscale, crop and combine files in your web browser.
        By using the site you agree to these terms. If you don&apos;t agree, please don&apos;t use it.
      </p>

      <h2>Your files</h2>
      <ul>
        <li>
          Your files are processed on your own device and are never uploaded to us (see our{" "}
          <Link href="/privacy">privacy policy</Link>). You keep all rights to them.
        </li>
        <li>Only use files you have the right to use, and don&apos;t use the tools for anything illegal.</li>
        <li>
          Keep a copy of your original files. The tools make new files and don&apos;t change your originals, but we
          can&apos;t recover anything for you, because we never have your files.
        </li>
      </ul>

      <h2>No guarantees</h2>
      <p>
        We work hard to make the tools reliable, but they are provided &ldquo;as is&rdquo;, without warranties of any kind.
        Results can differ between files, browsers and devices. Please check the result before you rely on it, for example
        before sending or printing an important document.
      </p>

      <h2>Limit of liability</h2>
      <p>
        As far as the law allows, {SITE_NAME} and the people who run it aren&apos;t responsible for any loss or damage
        arising from your use of the site, including lost data or files. Nothing in these terms limits rights you have
        under consumer law that can&apos;t be excluded.
      </p>

      <h2>Advertising and other websites</h2>
      <p>
        The site shows ads, provided by Google AdSense. Ads and links may take you to other websites, which have their own
        terms and privacy policies. We aren&apos;t responsible for their content.
      </p>

      <h2>Changes</h2>
      <p>
        We may update the tools or these terms. If we change the terms, we&apos;ll update this page and the date at the top.
        Using the site after a change means you accept the new terms.
      </p>

      <h2>Contact</h2>
      <p>
        Questions about these terms? Email us at <ContactEmail email={CONTACT_EMAIL} />.
      </p>
    </TextPage>
  );
}
