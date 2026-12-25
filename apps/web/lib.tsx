import React from "react";
import { QueryClient } from "@tanstack/react-query";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { cva } from "class-variance-authority";
import { Slot } from "@radix-ui/react-slot";
export const qc = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
const style = cva(
  "inline-flex items-center justify-center gap-2 rounded-xl font-medium",
  { variants: { variant: { default: "primary", outline: "outline-btn" } } },
);
export function Button({
  asChild,
  variant = "default",
  ...props
}: React.ComponentProps<"button"> & {
  asChild?: boolean;
  variant?: "default" | "outline";
}) {
  const Comp = asChild ? Slot : "button";
  return <Comp {...props} className={style({ variant })} />;
}
export function bytes(n: number) {
  let i = 0;
  while (n >= 1024 && i < 4) {
    n /= 1024;
    i++;
  }
  return (
    Number(n).toFixed(i ? 1 : 0) + " " + ["B", "KiB", "MiB", "GiB", "TiB"][i]
  );
}
export const notify = (message: string) =>
  window.dispatchEvent(new CustomEvent("notice", { detail: message }));
let refreshing: Promise<any> | undefined;
export async function api(
  path: string,
  data?: any,
  method = data ? "POST" : "GET",
  digest?: string,
  retry = true,
  signal?: AbortSignal,
): Promise<any> {
  const res = await fetch("/api/" + path, {
    method,
    signal,
    headers: {
      "X-Vault": "1",
      ...(data
        ? {
            "Content-Type": digest
              ? "application/octet-stream"
              : "application/json",
          }
        : {}),
      ...(digest ? { "X-SHA256": digest } : {}),
    },
    body: digest ? data : JSON.stringify(data),
  });
  if (
    res.status === 401 &&
    retry &&
    !["refresh", "login", "register"].includes(path)
  ) {
    refreshing ??= api("refresh", {}, "POST", undefined, false).finally(
      () => (refreshing = undefined),
    );
    await refreshing;
    return api(path, data, method, digest, false, signal);
  }
  if (!res.ok)
    throw Error(
      (await res.json().catch(() => null))?.error ||
        "Request failed " + res.status,
    );
  if (res.headers.get("content-type")?.includes("json")) return res.json();
  return res;
}
export const refresh = () => qc.invalidateQueries();
export function save(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export async function upload(
  file: File,
  u: any,
  signal: AbortSignal,
  update: (n: number, s: string) => void,
) {
  if (file.size !== Number(u.bytes)) throw Error("Select the original file");
  const existing = new Map(u.parts?.map((p: any) => [p.idx, p.digest]));
  const total = Math.ceil(file.size / u.block),
    hash = sha256.create();
  let done = 0;
  const concurrency = Math.max(
    1,
    Math.min(5, Math.floor(Number(localStorage.parallel)) || 3),
  );
  for (let i = 0; i < total; i += concurrency) {
    signal.throwIfAborted();
    const blocks = await Promise.all(
      Array.from(
        { length: Math.min(total - i, concurrency) },
        async (_, j) =>
          new Uint8Array(
            await file
              .slice((i + j) * u.block, (i + j + 1) * u.block)
              .arrayBuffer(),
          ),
      ),
    );
    for (const b of blocks) hash.update(b);
    await Promise.all(
      blocks.map(async (b, j) => {
        const k = i + j,
          d = bytesToHex(sha256(b));
        if (existing.has(k) && existing.get(k) !== d)
          throw Error("Selected content differs");
        if (!existing.has(k)) {
          for (let attempt = 0; ; attempt++) {
            signal.throwIfAborted();
            try {
              await api("uploads/" + u.id + "/" + k, b, "PUT", d, true, signal);
              break;
            } catch (e) {
              if (attempt >= 4) throw e;
              await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
            }
          }
        }
        update(
          (++done / total) * 95,
          "Chunk " + (k + 1) + " of " + total + " verified",
        );
      }),
    );
  }
  signal.throwIfAborted();
  update(96, "Verifying file");
  await api("uploads/" + u.id, { digest: bytesToHex(hash.digest()) });
  update(100, "Completed");
  await refresh();
}
