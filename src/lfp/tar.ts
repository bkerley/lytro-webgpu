// Minimal tar indexer: hops from header to header without reading file bodies.

const BLOCK = 512;

export async function indexTar(tar: Blob): Promise<Map<string, Blob>> {
  const entries = new Map<string, Blob>();
  const decoder = new TextDecoder();
  let offset = 0;

  while (offset + BLOCK <= tar.size) {
    const h = new Uint8Array(await tar.slice(offset, offset + BLOCK).arrayBuffer());
    if (h.every((b) => b === 0)) break; // end-of-archive marker

    const field = (start: number, length: number) =>
      decoder.decode(h.subarray(start, start + length)).replace(/\0[\s\S]*$/, "");

    // checksum is computed with its own field read as spaces
    const sum = h.reduce((acc, b, i) => acc + (i >= 148 && i < 156 ? 32 : b), 0);
    if (sum !== parseInt(field(148, 8), 8)) throw new Error("Not a tar file, or it is damaged");

    const size = parseInt(field(124, 12).trim() || "0", 8);
    const start = offset + BLOCK;
    if (!Number.isFinite(size) || start + size > tar.size) throw new Error("Tar file is truncated");

    const type = field(156, 1);
    if (type === "" || type === "0") {
      const prefix = field(345, 155);
      const name = (prefix ? `${prefix}/` : "") + field(0, 100);
      entries.set(name.replace(/^\.\//, ""), tar.slice(start, start + size));
    }
    offset = start + Math.ceil(size / BLOCK) * BLOCK;
  }
  return entries;
}
