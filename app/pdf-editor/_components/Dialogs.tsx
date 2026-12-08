"use client";

import { useState } from "react";
import { extractPages, pdfName, saveDocument, splitDocument } from "@/lib/pdf-editor/export";
import { describePages, parsePages, resize as resizePages, shownSize } from "@/lib/pdf-editor/model";
import {
  cancelPassword,
  change,
  closeDocument,
  editor,
  messageFor,
  submitPassword,
  type PasswordPrompt,
} from "@/lib/pdf-editor/session";
import Dialog, { buttonClass, inputClass } from "./Dialog";
import { Icon, icons } from "./icons";

function PasswordField({
  label,
  value,
  onChange,
  autoComplete = "new-password",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <label className="block">
      <span className="font-medium text-zinc-900">{label}</span>
      <span className="mt-1.5 flex items-center gap-1">
        <input
          type={show ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          spellCheck={false}
          className={inputClass}
        />
        <button
          type="button"
          onClick={() => setShow(!show)}
          aria-label={show ? "Hide password" : "Show password"}
          aria-pressed={show}
          className="rounded-full p-2 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
        >
          <Icon>{icons.eye}</Icon>
        </button>
      </span>
    </label>
  );
}

type PasswordChoice = "keep" | "remove" | "new";

/** Save the whole document: name, and optionally a password. */
export function SaveDialog({ onClose }: { onClose: () => void }) {
  const s = editor.get();
  const primary = Object.values(s.sources)[0];
  const locked = !!primary?.encrypted;
  const [name, setName] = useState(pdfName(s.name));
  const [choice, setChoice] = useState<PasswordChoice>(locked ? "keep" : "remove");
  const [protect, setProtect] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const wantsNew = locked ? choice === "new" : protect;
  const mismatch = wantsNew && confirm !== "" && password !== confirm;
  const ready = !busy && name.trim() !== "" && (!wantsNew || (password !== "" && password === confirm));

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await saveDocument({
        fileName: name,
        password: wantsNew ? password : undefined,
        removePassword: locked && choice === "remove",
      });
      onClose();
    } catch (err) {
      setError(messageFor(err));
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Download PDF"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={save} disabled={!ready} className={buttonClass.primary}>
            {busy ? "Preparing…" : "Download"}
          </button>
        </>
      }
    >
      <label className="block">
        <span className="font-medium text-zinc-900">File name</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && ready && save()}
          spellCheck={false}
          className={`${inputClass} mt-1.5`}
        />
      </label>

      {locked ? (
        <fieldset className="space-y-2">
          <legend className="font-medium text-zinc-900">This PDF has a password</legend>
          {(
            [
              ["keep", "Keep the same password"],
              ["remove", "Remove the password"],
              ["new", "Change the password"],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="flex items-center gap-2">
              <input type="radio" name="pw" checked={choice === value} onChange={() => setChoice(value)} className="accent-accent" />
              {label}
            </label>
          ))}
        </fieldset>
      ) : (
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={protect} onChange={(e) => setProtect(e.target.checked)} className="size-4 accent-accent" />
          <span className="flex items-center gap-1.5">
            <Icon className="size-4 text-zinc-500">{icons.lock}</Icon> Protect with a password
          </span>
        </label>
      )}

      {wantsNew && (
        <div className="space-y-3 rounded-xl bg-zinc-50 p-3">
          <PasswordField label="Password" value={password} onChange={setPassword} />
          <PasswordField label="Type it again" value={confirm} onChange={setConfirm} />
          {mismatch && <p className="text-xs text-red-700">The passwords don&apos;t match.</p>}
          <p className="text-xs text-zinc-500">
            Anyone opening the PDF will need this password. Keep it somewhere safe: it can&apos;t be recovered.
          </p>
        </div>
      )}

      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
    </Dialog>
  );
}

/** Download some pages as their own PDF. */
export function ExtractDialog({ initial, onClose }: { initial: number[]; onClose: () => void }) {
  const count = editor.get().pages.length;
  const [text, setText] = useState(initial.length ? describePages(initial) : "1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const numbers = parsePages(text, count);

  async function run() {
    if (!numbers) return;
    setBusy(true);
    setError(null);
    try {
      const pages = editor.get().pages;
      await extractPages(new Set(numbers.map((n) => pages[n - 1].key)));
      onClose();
    } catch (err) {
      setError(messageFor(err));
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Extract pages"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={run} disabled={!numbers || busy} className={buttonClass.primary}>
            {busy ? "Preparing…" : "Download"}
          </button>
        </>
      }
    >
      <p>Download these pages as a separate PDF. Your document stays as it is.</p>
      <label className="block">
        <span className="font-medium text-zinc-900">Pages</span>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && numbers && run()}
          placeholder="e.g. 1-3, 5"
          className={`${inputClass} mt-1.5`}
        />
        <span className={`mt-1 block text-xs ${numbers ? "text-zinc-500" : "text-red-700"}`}>
          {numbers
            ? `${new Set(numbers).size} ${new Set(numbers).size === 1 ? "page" : "pages"}`
            : `Use page numbers from 1 to ${count}, like 1-3, 5.`}
        </span>
      </label>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
    </Dialog>
  );
}

/** Split into several PDFs of N pages each. */
export function SplitDialog({ onClose }: { onClose: () => void }) {
  const count = editor.get().pages.length;
  const [size, setSize] = useState(Math.max(1, Math.min(10, Math.ceil(count / 2))));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = Number.isInteger(size) && size >= 1 && size < count;
  const files = valid ? Math.ceil(count / size) : 0;

  async function run() {
    setBusy(true);
    setError(null);
    try {
      await splitDocument(size);
      onClose();
    } catch (err) {
      setError(messageFor(err));
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Split into separate PDFs"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={run} disabled={!valid || busy} className={buttonClass.primary}>
            {busy ? `Making ${files} PDFs…` : "Download as .zip"}
          </button>
        </>
      }
    >
      <label className="flex items-center gap-2">
        Every
        <input
          type="number"
          min={1}
          max={Math.max(1, count - 1)}
          value={Number.isNaN(size) ? "" : size}
          onChange={(e) => setSize(Math.floor(Number(e.target.value)))}
          className={`${inputClass} w-24`}
        />
        {size === 1 ? "page" : "pages"}
      </label>
      <p className={valid ? "text-zinc-500" : "text-red-700"}>
        {count < 2
          ? "There's only one page, so there's nothing to split."
          : valid
            ? `Makes ${files} PDFs from your ${count} pages, downloaded together as a .zip file.`
            : `Choose a number from 1 to ${count - 1}.`}
      </p>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
    </Dialog>
  );
}

/** Asks for the password of a protected PDF. */
export function PasswordDialog({ prompt }: { prompt: PasswordPrompt }) {
  const [password, setPassword] = useState("");
  return (
    <Dialog
      title="This PDF is protected"
      onClose={cancelPassword}
      footer={
        <>
          <button type="button" onClick={cancelPassword} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={() => submitPassword(password)} disabled={!password} className={buttonClass.primary}>
            Open
          </button>
        </>
      }
    >
      <p>
        Enter the password for <span className="font-medium text-zinc-900">{prompt.file.name}</span>.
      </p>
      <PasswordFieldWithEnter value={password} onChange={setPassword} onEnter={() => password && submitPassword(password)} />
      {prompt.wrong && (
        <p role="alert" className="text-red-700">
          That password isn&apos;t right. Please try again.
        </p>
      )}
    </Dialog>
  );
}

function PasswordFieldWithEnter({ value, onChange, onEnter }: { value: string; onChange: (v: string) => void; onEnter: () => void }) {
  return (
    <div onKeyDown={(e) => e.key === "Enter" && onEnter()}>
      <PasswordField label="Password" value={value} onChange={onChange} autoComplete="current-password" />
    </div>
  );
}

/** Confirms closing when there are changes not yet downloaded. */
export function CloseDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog
      title="Close this PDF?"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Keep editing
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              void closeDocument();
            }}
            className={buttonClass.danger}
          >
            Close without downloading
          </button>
        </>
      }
    >
      <p>Your changes haven&apos;t been downloaded. If you close now, they&apos;ll be lost.</p>
    </Dialog>
  );
}

const MM = 72 / 25.4;
const PAPER: [string, number, number][] = [
  ["A4", 595.28, 841.89],
  ["A3", 841.89, 1190.55],
  ["A5", 419.53, 595.28],
  ["Letter", 612, 792],
  ["Legal", 612, 1008],
  ["Tabloid", 792, 1224],
];

/** "210 × 297 mm" (or inches). */
function describeSize(w: number, h: number, unit: "mm" | "in") {
  const f = (v: number) => (unit === "mm" ? Math.round(v / MM) : Math.round((v / 72) * 100) / 100);
  return `${f(w)} × ${f(h)} ${unit}`;
}

/** Change the size of some pages (or all). */
export function ResizeDialog({ targets, onClose }: { targets: Set<string>; onClose: () => void }) {
  const s = editor.get();
  const positions = s.pages.flatMap((p, i) => (targets.has(p.key) ? [i] : []));
  const firstTarget = s.pages[positions[0]] ?? s.pages[0];
  const current = shownSize(firstTarget, s.sources);
  const landscape = current.width > current.height;

  // Suggest the most common size among the other pages.
  const counts = new Map<string, { n: number; position: number }>();
  s.pages.forEach((p, i) => {
    if (targets.has(p.key)) return;
    const z = shownSize(p, s.sources);
    const k = `${Math.round(z.width)}x${Math.round(z.height)}`;
    const c = counts.get(k);
    counts.set(k, { n: (c?.n ?? 0) + 1, position: c?.position ?? i });
  });
  const common = [...counts.values()].sort((a, b) => b.n - a.n)[0];

  const [all, setAll] = useState(false);
  const [mode, setMode] = useState<"match" | "paper" | "custom">(common ? "match" : "paper");
  const [matchPage, setMatchPage] = useState(String((common?.position ?? 0) + 1));
  const [paper, setPaper] = useState(0);
  const [portrait, setPortrait] = useState(!landscape);
  const [unit, setUnit] = useState<"mm" | "in">("mm");
  const toUnit = (v: number) => String(unit === "mm" ? Math.round(v / MM) : Math.round((v / 72) * 100) / 100);
  const [cw, setCw] = useState(toUnit(current.width));
  const [ch, setCh] = useState(toUnit(current.height));
  const [fit, setFit] = useState<"scale" | "canvas">("scale");

  let size: { width: number; height: number } | null = null;
  if (mode === "match") {
    const n = Number(matchPage);
    if (Number.isInteger(n) && n >= 1 && n <= s.pages.length) size = shownSize(s.pages[n - 1], s.sources);
  } else if (mode === "paper") {
    const [, w, h] = PAPER[paper];
    size = portrait ? { width: w, height: h } : { width: h, height: w };
  } else {
    const k = unit === "mm" ? MM : 72;
    const w = Number(cw) * k;
    const h = Number(ch) * k;
    if (w >= 36 && h >= 36 && w <= 14400 && h <= 14400) size = { width: w, height: h };
  }
  const keys = all ? new Set(s.pages.map((p) => p.key)) : targets;
  const resized = s.pages.some((p) => keys.has(p.key) && "src" in p && p.size);

  function apply(next: Parameters<typeof resizePages>[2]) {
    change((pages) => resizePages(pages, keys, next));
    onClose();
  }

  const radio = (value: typeof mode, label: string) => (
    <label className="flex items-center gap-2 font-medium text-zinc-900">
      <input type="radio" name="size-mode" checked={mode === value} onChange={() => setMode(value)} className="accent-accent" />
      {label}
    </label>
  );

  return (
    <Dialog
      title="Page size"
      onClose={onClose}
      footer={
        <>
          {resized && (
            <button type="button" onClick={() => apply(null)} className={`${buttonClass.secondary} mr-auto`}>
              Reset to original size
            </button>
          )}
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => size && apply({ width: size.width, height: size.height, fit })}
            disabled={!size}
            className={buttonClass.primary}
          >
            Apply
          </button>
        </>
      }
    >
      <p>
        {positions.length > 1 ? `${positions.length} selected pages` : `Page ${positions[0] + 1}`} · now{" "}
        {describeSize(current.width, current.height, unit)}
      </p>

      <div className="space-y-3">
        {radio("match", "Same size as another page")}
        {mode === "match" && (
          <label className="ml-6 flex items-center gap-2">
            Page
            <input
              value={matchPage}
              onChange={(e) => setMatchPage(e.target.value.replace(/\D/g, ""))}
              inputMode="numeric"
              className={`${inputClass} w-20`}
            />
            {size && <span className="text-zinc-500">{describeSize(size.width, size.height, unit)}</span>}
          </label>
        )}

        {radio("paper", "Standard paper size")}
        {mode === "paper" && (
          <div className="ml-6 flex gap-2">
            <select value={paper} onChange={(e) => setPaper(Number(e.target.value))} className={inputClass} aria-label="Paper size">
              {PAPER.map(([name], i) => (
                <option key={name} value={i}>
                  {name}
                </option>
              ))}
            </select>
            <select
              value={portrait ? "portrait" : "landscape"}
              onChange={(e) => setPortrait(e.target.value === "portrait")}
              className={inputClass}
              aria-label="Orientation"
            >
              <option value="portrait">Portrait</option>
              <option value="landscape">Landscape</option>
            </select>
          </div>
        )}

        {radio("custom", "Custom size")}
        {mode === "custom" && (
          <div className="ml-6 flex items-center gap-2">
            <input value={cw} onChange={(e) => setCw(e.target.value)} inputMode="decimal" aria-label="Width" className={`${inputClass} w-24`} />
            ×
            <input value={ch} onChange={(e) => setCh(e.target.value)} inputMode="decimal" aria-label="Height" className={`${inputClass} w-24`} />
            <select
              value={unit}
              onChange={(e) => {
                const next = e.target.value as "mm" | "in";
                const from = unit === "mm" ? MM : 72;
                const to = next === "mm" ? MM : 72;
                const conv = (v: string) => String(Math.round(((Number(v) * from) / to) * 100) / 100);
                setCw(conv(cw));
                setCh(conv(ch));
                setUnit(next);
              }}
              aria-label="Unit"
              className={`${inputClass} w-20`}
            >
              <option value="mm">mm</option>
              <option value="in">in</option>
            </select>
          </div>
        )}
      </div>

      <fieldset className="space-y-2 border-t border-zinc-100 pt-3">
        <legend className="sr-only">Content</legend>
        <label className="flex items-start gap-2">
          <input type="radio" name="fit" checked={fit === "scale"} onChange={() => setFit("scale")} className="mt-1 accent-accent" />
          <span>
            <span className="font-medium text-zinc-900">Scale the content to fit</span>
            <span className="block text-xs text-zinc-500">Shrinks or enlarges everything on the page, keeping its shape.</span>
          </span>
        </label>
        <label className="flex items-start gap-2">
          <input type="radio" name="fit" checked={fit === "canvas"} onChange={() => setFit("canvas")} className="mt-1 accent-accent" />
          <span>
            <span className="font-medium text-zinc-900">Keep the content&apos;s size</span>
            <span className="block text-xs text-zinc-500">Only the paper changes: margins grow, or edges are trimmed.</span>
          </span>
        </label>
      </fieldset>

      <label className="flex items-center gap-2 border-t border-zinc-100 pt-3">
        <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} className="size-4 accent-accent" />
        Apply to all {s.pages.length} pages
      </label>
    </Dialog>
  );
}
