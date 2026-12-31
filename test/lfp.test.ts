import { describe, expect, it } from "vitest";
import { unpack10 } from "../src/gpu/params";
import { findWhiteImage, readCalibration } from "../src/lfp/calibration";
import { readContainer } from "../src/lfp/container";
import { readPicture } from "../src/lfp/picture";
import { indexTar } from "../src/lfp/tar";

const enc = new TextEncoder();

function lfp(...sections: ["M" | "C", string, string][]): Blob {
  const parts: number[] = [0x89, 0x4c, 0x46, 0x50, 13, 10, 26, 10, 0, 0, 0, 1, 0, 0, 0, 0];
  for (const [kind, ref, body] of sections) {
    const header = new Uint8Array(96);
    header.set([0x89, 0x4c, 0x46, kind.charCodeAt(0), 13, 10, 26, 10]);
    const data = enc.encode(body);
    new DataView(header.buffer).setUint32(12, data.length);
    header.set(enc.encode(ref), 16);
    parts.push(...header, ...data);
    while (parts.length % 16) parts.push(0);
  }
  return new Blob([new Uint8Array(parts)]);
}

function tar(files: Record<string, string>): Blob {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  for (const [name, body] of Object.entries(files)) {
    const data = enc.encode(body);
    const h = new Uint8Array(512);
    h.set(enc.encode(name));
    h.set(enc.encode(data.length.toString(8).padStart(11, "0")), 124);
    h.fill(32, 148, 156);
    h[156] = 48;
    const sum = h.reduce((a, b) => a + b, 0);
    h.set(enc.encode(`${sum.toString(8).padStart(6, "0")}\0 `), 148);
    const padded = new Uint8Array(Math.ceil(data.length / 512) * 512);
    padded.set(data);
    parts.push(h, padded);
  }
  parts.push(new Uint8Array(1024));
  return new Blob(parts);
}

describe("container", () => {
  it("reads sections by reference", async () => {
    const sections = await readContainer(lfp(["M", "sha1-a", "{}"], ["C", "sha1-b", "hello"]));
    expect(sections.map((s) => [s.kind, s.ref])).toEqual([["metadata", "sha1-a"], ["content", "sha1-b"]]);
    expect(await sections[1]!.data.text()).toBe("hello");
  });

  it("rejects other and truncated files", async () => {
    await expect(readContainer(new Blob(["nope"]))).rejects.toThrow("Not an LFP");
    const whole = lfp(["C", "sha1-b", "x".repeat(64)]);
    await expect(readContainer(whole.slice(0, whole.size - 32))).rejects.toThrow("truncated");
  });

  it("follows .LFR style references", async () => {
    const root = { frames: [{ frame: { metadataRef: "sha1-m", imageRef: "sha1-r", geometryCorrectionRef: "sha1-g" } }] };
    const picture = await readPicture(
      lfp(["C", "sha1-m", '{"camera":{"model":"ILLUM"}}'], ["C", "sha1-r", "raw!"], ["M", "sha1-t", JSON.stringify(root)]),
    );
    expect(picture.metadata.camera.model).toBe("ILLUM");
    expect(picture.raw?.size).toBe(4);
    expect(picture.geometryRef).toBe("sha1-g");
  });
});

describe("calibration", () => {
  const manifest = { calibrationFiles: [{ name: "MOD_0007.GCT", hash: "sha1-g" }] };
  const archive = tar({
    "unitdata/MOD_0007.RAW": "white",
    "unitdata/MOD_0007.TXT": "{}",
    "unitdata/cal_file_manifest.json": JSON.stringify(manifest),
  });

  it("indexes a tar", async () => {
    const entries = await indexTar(archive);
    expect(entries.size).toBe(3);
    expect(await entries.get("unitdata/MOD_0007.RAW")!.text()).toBe("white");
  });

  it("finds the white image for a geometry hash", async () => {
    const cal = await readCalibration(archive);
    expect(findWhiteImage(cal, "sha1-g")?.name).toBe("MOD_0007.RAW");
    expect(findWhiteImage(cal, "sha1-other")).toBeUndefined();
  });

  it("rejects junk", async () => {
    await expect(indexTar(new Blob(["x".repeat(2048)]))).rejects.toThrow("Not a tar");
  });
});

describe("10-bit unpacking", () => {
  it("takes four high bytes then their low bits", () => {
    const bytes = new Uint8Array([0xff, 0x00, 0x80, 0x01, 0b11_10_01_00]);
    expect([0, 1, 2, 3].map((i) => unpack10(bytes, i))).toEqual([1020, 1, 514, 7]);
  });
});
