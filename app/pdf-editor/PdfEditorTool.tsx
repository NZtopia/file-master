"use client";

import { useEffect, useState } from "react";
import Dropzone from "@/components/Dropzone";
import { createFilePolicy } from "@/lib/files";
import { useStore } from "@/lib/image/sessionStore";
import { restoreSaved, startAutosave } from "@/lib/pdf-editor/persist";
import { editor, openFile } from "@/lib/pdf-editor/session";
import { PasswordDialog } from "./_components/Dialogs";
import Editor from "./_components/Editor";

const policy = createFilePolicy(["pdf"]);

export default function PdfEditorTool() {
  const s = useStore(editor);
  const [restoring, setRestoring] = useState(false);

  // Bring back the last document worked on (e.g. after a refresh).
  useEffect(() => {
    startAutosave();
    if (editor.get().status !== "empty") return;
    let live = true;
    queueMicrotask(() => live && setRestoring(true));
    void restoreSaved().finally(() => live && setRestoring(false));
    return () => {
      live = false;
    };
  }, []);

  return (
    <>
      {s.status === "ready" ? (
        <Editor />
      ) : (
        <div className="mx-auto max-w-3xl py-8 sm:py-12">
          <h1 className="text-4xl font-semibold tracking-[-0.03em] text-zinc-900 sm:text-5xl">Edit PDF</h1>
          <p className="mt-3 text-lg text-zinc-500">
            Rearrange, rotate, delete and add pages, combine PDFs, split them apart, search them and protect them with a
            password. Your file never leaves your device.
          </p>
          <div className="mt-10 space-y-4">
            {s.status === "opening" ? (
              <p className="flex items-center gap-3 rounded-2xl border border-zinc-200 bg-white px-4 py-6 text-sm text-zinc-500">
                <span className="size-4 animate-spin rounded-full border-2 border-zinc-300 border-t-accent" aria-hidden="true" />
                {restoring ? "Bringing back your last document…" : "Opening your PDF…"}
              </p>
            ) : (
              <Dropzone policy={policy} multiple={false} onFiles={(files) => void openFile(files[0])} />
            )}
            {s.notice && (
              <p role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                {s.notice}
              </p>
            )}
            <p className="text-xs text-zinc-500">
              Your work is kept in this browser as you go, so you can close the tab and come back later. Password-protected
              PDFs aren&apos;t kept, because the password isn&apos;t stored.
            </p>
          </div>
        </div>
      )}
      {s.password && <PasswordDialog key={s.password.file.name + String(s.password.wrong)} prompt={s.password} />}
    </>
  );
}
