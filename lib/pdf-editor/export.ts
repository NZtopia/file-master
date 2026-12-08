/** Saving the edited PDF, or parts of it. Everything is built on the device. */
import { downloadBlob, makeZip } from "@/lib/image/zip";
import { safeFileName } from "@/lib/file-name";
import { engine } from "./engine/client";
import { chunks, describePages, toPlan, type PageItem } from "./model";
import { editor, markSaved } from "./session";

const pdf = (bytes: ArrayBuffer) => new Blob([bytes], { type: "application/pdf" });

/** The PDF the person opened: saves build on it, keeping its bookmarks, title etc. */
const openedPdf = () => Object.keys(editor.get().sources)[0];

/** "report.pdf" → "report"; then a safe "<base><suffix>.pdf". */
export function pdfName(original: string, suffix = ""): string {
  const base = original.replace(/\.pdf$/i, "") || "document";
  return safeFileName(`${base}${suffix}`, "pdf", "document.pdf");
}

export type SaveChoices = {
  fileName: string;
  /** Protect the saved PDF with this password. */
  password?: string;
  /** The opened PDF had a password: save without it. */
  removePassword?: boolean;
};

/** Builds the whole edited document and downloads it. */
export async function saveDocument(choices: SaveChoices): Promise<void> {
  const s = editor.get();
  const bytes = await engine.assemble(toPlan(s.pages), {
    base: openedPdf(),
    password: choices.password || null,
    removePassword: choices.removePassword,
  });
  downloadBlob(pdf(bytes), safeFileName(choices.fileName, "pdf", "document.pdf"));
  markSaved();
}

/** Downloads just these pages, in document order, as one PDF. */
export async function extractPages(keys: Set<string>): Promise<void> {
  const s = editor.get();
  const picked: PageItem[] = [];
  const numbers: number[] = [];
  s.pages.forEach((p, i) => {
    if (keys.has(p.key)) {
      picked.push(p);
      numbers.push(i + 1);
    }
  });
  if (picked.length === 0) return;
  const bytes = await engine.assemble(toPlan(picked), { base: openedPdf() });
  const label = numbers.length === 1 ? ` (page ${numbers[0]})` : ` (pages ${describePages(numbers)})`;
  downloadBlob(pdf(bytes), pdfName(s.name, label));
}

/** Splits into PDFs of `size` pages each, downloaded together as a zip. */
export async function splitDocument(size: number): Promise<number> {
  const s = editor.get();
  const groups = chunks(s.pages, size);
  if (groups.length < 2) return groups.length;
  const entries = [];
  let first = 1;
  for (const group of groups) {
    const last = first + group.length - 1;
    const bytes = await engine.assemble(toPlan(group), { base: openedPdf() });
    const label = group.length === 1 ? ` (page ${first})` : ` (pages ${first}-${last})`;
    entries.push({ name: pdfName(s.name, label), blob: pdf(bytes) });
    first = last + 1;
  }
  downloadBlob(await makeZip(entries), safeFileName(`${s.name.replace(/\.pdf$/i, "")} (split)`, "zip", "split.zip"));
  return groups.length;
}
