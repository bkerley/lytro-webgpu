// LFP/LFR container reader. Section layout follows bkerley/lfp-viewer.
// Only headers are read up front; payloads stay on disk until sliced.

const FILE_HEADER = 16;
const SECTION_HEADER = 96;
const SIGNATURE = [0x0d, 0x0a, 0x1a, 0x0a];

export interface Section {
  kind: "metadata" | "content";
  /** "sha1-<hex>", how other sections refer to this one */
  ref: string;
  data: Blob;
}

function hasMagic(b: Uint8Array, type: string): boolean {
  return (
    b[0] === 0x89 &&
    b[1] === 0x4c && // L
    b[2] === 0x46 && // F
    b[3] === type.charCodeAt(0) &&
    SIGNATURE.every((v, i) => b[4 + i] === v)
  );
}

async function bytes(blob: Blob, start: number, length: number): Promise<Uint8Array> {
  return new Uint8Array(await blob.slice(start, start + length).arrayBuffer());
}

export async function readContainer(file: Blob): Promise<Section[]> {
  if (!hasMagic(await bytes(file, 0, FILE_HEADER), "P")) {
    throw new Error("Not an LFP/LFR file");
  }

  const sections: Section[] = [];
  let offset = FILE_HEADER;
  while (offset + SECTION_HEADER <= file.size) {
    const header = await bytes(file, offset, SECTION_HEADER);
    const metadata = hasMagic(header, "M");
    if (!metadata && !hasMagic(header, "C")) {
      throw new Error(`Bad section header at byte ${offset}`);
    }
    const length = new DataView(header.buffer).getUint32(12, false);
    const start = offset + SECTION_HEADER;
    if (start + length > file.size) throw new Error("File is truncated");

    sections.push({
      kind: metadata ? "metadata" : "content",
      ref: new TextDecoder().decode(header.subarray(16)).replace(/\0+$/, ""),
      data: file.slice(start, start + length),
    });
    offset = Math.ceil((start + length) / 16) * 16;
  }
  return sections;
}
