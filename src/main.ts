import licenseUrl from "../LICENSE?url&no-inline";
import "./style.css";
import { fitLattice, latticeSeed } from "./grid";
import { refocusPanel } from "./refocus-panel";
import { findWhiteImage, readCalibration, type Calibration } from "./lfp/calibration";
import { readPicture, type DepthMap, type FocalImage, type Picture } from "./lfp/picture";
import { sensorPanel } from "./sensor-panel";
import { el } from "./ui";

const byId = (id: string) => document.getElementById(id)!;
const status = byId("status");
(byId("license") as HTMLAnchorElement).href = licenseUrl;

let calibration: Calibration | undefined;
let picture: Picture | undefined;
let pictureName = "";
let urls: string[] = [];

function objectUrl(blob: Blob): string {
  const url = URL.createObjectURL(blob);
  urls.push(url);
  return url;
}

function image(blob: Blob, alt: string): HTMLImageElement {
  const img = el("img");
  img.src = objectUrl(blob);
  img.alt = alt;
  return img;
}

function focalViewer(stack: FocalImage[]): HTMLElement[] {
  const sources = stack.map((s) => objectUrl(s.jpeg));
  const img = el("img");
  const label = el("p");
  const slider = el("input");
  slider.type = "range";
  slider.max = String(stack.length - 1);
  slider.value = String(Math.floor(stack.length / 2));
  slider.ariaLabel = "Focus";
  const show = () => {
    const i = Number(slider.value);
    img.src = sources[i]!;
    img.alt = `Lytro's render at focus ${stack[i]!.focus}`;
    label.textContent = `Focus ${stack[i]!.focus} (rendered by Lytro's software)`;
  };
  slider.addEventListener("input", show);
  show();
  return [el("h3", "Focal stack"), img, slider, label];
}

function depthCanvas({ width, height, values }: DepthMap): HTMLCanvasElement {
  const canvas = el("canvas");
  canvas.width = width;
  canvas.height = height;
  const min = values.reduce((a, b) => Math.min(a, b), Infinity);
  const max = values.reduce((a, b) => Math.max(a, b), -Infinity);
  const pixels = new ImageData(width, height);
  values.forEach((v, i) => {
    const g = Math.round((255 * (v - min)) / (max - min || 1));
    pixels.data.set([g, g, g, 255], i * 4);
  });
  canvas.getContext("2d")!.putImageData(pixels, 0, 0);
  return canvas;
}

function describe(p: Picture): HTMLDListElement {
  const m = p.metadata;
  const list = el("dl");
  const rows: [string, unknown][] = [
    ["Camera", m.camera?.model],
    ["Taken", m.devices?.clock?.zuluTime],
    ["Sensor", m.image && `${m.image.width} × ${m.image.height}, ${m.image.pixelPacking?.bitsPerPixel}-bit`],
    ["ISO", m.image?.iso],
    ["Zoom / focus step", m.devices?.lens && `${m.devices.lens.zoomStep} / ${m.devices.lens.focusStep}`],
    ["Raw data", p.raw ? `${(p.raw.size / 1e6).toFixed(1)} MB` : "none (preview file)"],
  ];
  for (const [term, value] of rows) {
    if (value !== undefined) list.append(el("dt", term), el("dd", String(value)));
  }
  return list;
}

function calibrationStatus(): string {
  if (!calibration) return "No calibration loaded.";
  const loaded = `Calibration loaded (${calibration.byHash.size} files).`;
  if (!picture) return loaded;
  if (!picture.geometryRef) return `${loaded} Open an .LFR to match a white image.`;
  if (picture.serialNumber && calibration.serialNumber && picture.serialNumber !== calibration.serialNumber) {
    return `${loaded} It belongs to a different camera than this photo.`;
  }
  const white = findWhiteImage(calibration, picture.geometryRef);
  return white ? `${loaded} This photo uses white image ${white.name}.` : `${loaded} It has no match for this photo.`;
}

let panels: { destroy(): void }[] = [];
let generation = 0;

/** GPU work for a shot that has both its raw data and its white image. */
async function process(): Promise<void> {
  const mine = ++generation;
  const shot = picture;
  if (!shot?.raw || !shot.geometryRef || !calibration) return;
  if (shot.serialNumber && calibration.serialNumber && shot.serialNumber !== calibration.serialNumber) return;
  const white = findWhiteImage(calibration, shot.geometryRef);
  if (!white) return;
  const stale = () => mine !== generation;
  try {
    status.textContent = "Developing on the GPU…";
    const sensor = await sensorPanel(shot, white);
    if (stale()) return sensor.destroy();
    panels.push(sensor);
    byId("picture").append(sensor.node);

    status.textContent = "Finding the microlens grid…";
    const { width, height } = shot.metadata.image;
    const lattice = await fitLattice({
      white: await white.raw.arrayBuffer(),
      width,
      height,
      ...latticeSeed(shot.metadata),
    });
    if (stale()) return;

    status.textContent = "Decoding the light field…";
    const refocus = await refocusPanel(sensor.texture, lattice, pictureName);
    if (stale()) return refocus.destroy();
    panels.push(refocus);
    sensor.node.before(refocus.node);
    status.textContent = "";
  } catch (error) {
    if (!stale()) status.textContent = error instanceof Error ? error.message : String(error);
  }
}

function render(): void {
  byId("calibration").replaceChildren(el("p", calibrationStatus()));
  const section = byId("picture");
  urls.forEach((u) => URL.revokeObjectURL(u));
  urls = [];
  section.replaceChildren();
  panels.forEach((p) => p.destroy());
  panels = [];
  if (!picture) return;

  section.append(el("h2", pictureName), describe(picture));
  if (picture.thumbnail) section.append(image(picture.thumbnail, "Embedded thumbnail"));
  if (picture.focalStack.length) section.append(...focalViewer(picture.focalStack));
  if (picture.depthMap) section.append(el("h3", "Depth map"), depthCanvas(picture.depthMap));
}

async function open(files: Iterable<File>): Promise<void> {
  const problems: string[] = [];
  status.textContent = "Reading…";
  for (const file of files) {
    try {
      if (/\.tar$/i.test(file.name)) {
        calibration = await readCalibration(file);
      } else {
        picture = await readPicture(file);
        pictureName = file.name;
      }
    } catch (error) {
      problems.push(`${file.name}: ${error instanceof Error ? error.message : error}`);
    }
  }
  status.textContent = problems.join(" · ");
  render();
  await process();
}

const input = byId("files") as HTMLInputElement;
input.addEventListener("change", () => void open(input.files ?? []));
addEventListener("dragover", (e) => {
  e.preventDefault();
  document.body.classList.add("dragging");
});
addEventListener("dragleave", (e) => {
  if (!e.relatedTarget) document.body.classList.remove("dragging");
});
addEventListener("drop", (e) => {
  e.preventDefault();
  document.body.classList.remove("dragging");
  void open(e.dataTransfer?.files ?? []);
});
render();
