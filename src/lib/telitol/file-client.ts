import {
  finishAttachmentUpload,
  startAttachmentUpload,
} from "@/lib/telitol/attachment-server";
import type { UploadedAttachment } from "@/lib/telitol/shared";

const BLOB_API = "https://vercel.com/api/blob";

type Pass = { pathname: string; token: string; storeId: string; apiVersion: string };

/** Send a file or photo straight to storage with a one-file pass from our server. */
export function putToStorage(
  body: Blob,
  pass: Pass,
  contentType: string,
  onProgress?: (fraction: number) => void,
): Promise<{ url: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", `${BLOB_API}/?${new URLSearchParams({ pathname: pass.pathname })}`);
    xhr.setRequestHeader("authorization", `Bearer ${pass.token}`);
    xhr.setRequestHeader("x-api-version", pass.apiVersion);
    xhr.setRequestHeader("x-vercel-blob-store-id", pass.storeId);
    xhr.setRequestHeader("x-vercel-blob-access", "public");
    xhr.setRequestHeader("x-content-type", contentType);
    xhr.setRequestHeader("x-content-length", String(body.size));
    xhr.setRequestHeader("x-add-random-suffix", "0");
    xhr.setRequestHeader("x-cache-control-max-age", "31536000");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) onProgress(event.loaded / event.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const parsed = JSON.parse(xhr.responseText) as { url?: string };
          if (parsed.url) return resolve({ url: parsed.url });
        } catch {
          // fall through
        }
      }
      reject(new Error("The upload didn't finish. Check your connection and try again."));
    };
    xhr.onerror = () =>
      reject(new Error("The upload didn't finish. Check your connection and try again."));
    xhr.send(body);
  });
}

/**
 * Upload one file: get a one-file pass from our server, send the file
 * straight to storage (with progress), then have our server check and
 * record it. Throws with a readable message.
 */
export async function uploadFile(
  file: File,
  purpose: "question" | "answer" | "ai",
  onProgress?: (fraction: number) => void,
): Promise<UploadedAttachment> {
  const start = await startAttachmentUpload({
    data: { purpose, name: file.name, size: file.size },
  });
  if (!start.ok) throw new Error(start.error);

  const stored = await putToStorage(file, start, start.contentType, onProgress);
  onProgress?.(1);
  const done = await finishAttachmentUpload({
    data: { purpose, name: file.name, url: stored.url },
  });
  if (!done.ok) throw new Error(done.error);
  return done.file;
}
