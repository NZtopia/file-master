import type { Metadata } from "next";
import TextPage, { ContactEmail } from "@/components/TextPage";
import { CONTACT_EMAIL, SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: "Contact",
  description: `How to get in touch with ${SITE_NAME}: questions, bug reports and ideas.`,
};

export default function Page() {
  return (
    <TextPage title="Contact" intro="Questions, bug reports and ideas are all welcome.">
      <h2>Email</h2>
      <p>
        You can reach us at <ContactEmail email={CONTACT_EMAIL} />. We read every message.
      </p>

      <h2>Reporting a problem</h2>
      <p>It helps us a lot if you tell us:</p>
      <ul>
        <li>which tool you were using (for example Convert or Annotate),</li>
        <li>what kind of file it was (for example a 40-page PDF, or an iPhone photo),</li>
        <li>which browser and device you used (for example Chrome on Windows, or Safari on iPhone),</li>
        <li>and what happened, including any message you saw.</li>
      </ul>
      <p>
        Please don&apos;t send us private files. {SITE_NAME} never uploads your files, and we don&apos;t need them to look
        into most problems. If a sample would really help, we&apos;ll ask first, and you can choose to share a file you
        don&apos;t mind sending.
      </p>
    </TextPage>
  );
}
