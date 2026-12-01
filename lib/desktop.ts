/**
 * Talking to the desktop app (src-tauri). Only used when `isDesktop`; the
 * website build leaves all of this out, as the flag is fixed at build time.
 *
 * File contents never go over IPC. To work on files in Rust, the page asks
 * WebView2 where they are on disk (`fileIds`), and Rust hands back opaque
 * ids for them, which the commands then take.
 */

/** True in the desktop app's build (see next.config.ts), false on the website. */
export const isDesktop = process.env.NEXT_PUBLIC_FILEMASTER_DESKTOP === "1";

type WebView2 = {
  postMessageWithAdditionalObjects(message: unknown, objects: ArrayLike<File>): void;
};

const BRIDGE_TIMEOUT_MS = 15_000;

/**
 * Registers files with the app and returns an id for each, or null for one
 * that isn't a file on disk (which shouldn't happen for dropped or picked files).
 */
export async function fileIds(files: File[]): Promise<(number | null)[]> {
  const webview = (window as unknown as { chrome?: { webview?: WebView2 } }).chrome?.webview;
  if (!webview?.postMessageWithAdditionalObjects) throw new Error("WebView2 file bridge unavailable");
  const { listen } = await import("@tauri-apps/api/event");
  const request = crypto.randomUUID();

  let unlisten = () => {};
  try {
    return await new Promise<(number | null)[]>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("WebView2 file bridge timed out")), BRIDGE_TIMEOUT_MS);
      listen<{ request: string; ids: (number | null)[] }>("filemaster://file-ids", (event) => {
        if (event.payload.request !== request) return;
        clearTimeout(timer);
        resolve(event.payload.ids);
      })
        .then((stop) => {
          unlisten = stop;
          // A string: see file_bridge in src-tauri/src/lib.rs for why.
          webview.postMessageWithAdditionalObjects(`filemaster-files:${request}`, files);
        })
        .catch(reject);
    });
  } finally {
    unlisten();
  }
}

/** Calls a command in src-tauri/src/lib.rs. Rejects with what the command returned as its error. */
export async function invoke<T>(command: string, args: Record<string, unknown>): Promise<T> {
  const tauri = await import("@tauri-apps/api/core");
  return tauri.invoke<T>(command, args);
}

/** The shape of a Rust `Failure`: a user-facing message, and which file caused it. */
export type DesktopFailure = { message: string; index?: number };

export function isDesktopFailure(value: unknown): value is DesktopFailure {
  return typeof value === "object" && value !== null && typeof (value as DesktopFailure).message === "string";
}
