import licenseUrl from "../LICENSE?url&no-inline";
import { fitLattice, latticeSeed } from "./grid";
import { findWhiteImage, readCalibration, type Calibration } from "./lfp/calibration";
import { readPicture, type Picture } from "./lfp/picture";
import { previewPanels } from "./preview-panels";
import { refocusPanel } from "./refocus-panel";
import { sensorPanel } from "./sensor-panel";
import "./style.css";
import { el, type Panel } from "./ui";

const byId = (id: string) => document.getElementById(id)!;
const status = byId("status");
const stage = byId("stage");
const tabs = byId("tabs");
const controls = byId("controls");
(byId("license") as HTMLAnchorElement).href = licenseUrl;

let calibration: Calibration | undefined;
let picture: Picture | undefined;
let pictureName = "";
let panels: Panel[] = [];
let generation = 0;

function select(panel: Panel): void {
  for (const p of panels) {
    const hidden = p !== panel;
    p.stage.hidden = hidden;
    p.controls.hidden = hidden;
  }
  [...tabs.children].forEach((tab, i) => tab.setAttribute("aria-pressed", String(panels[i] === panel)));
  panel.show?.();
}

/** Keeps the tabs in the order given, and shows `focus` if there is one. */
function setPanels(next: Panel[], focus = next[0]): void {
  panels = next;
  stage.querySelectorAll(":scope > :not(#empty)").forEach((n) => n.remove());
  stage.append(...panels.map((p) => p.stage));
  controls.replaceChildren(...panels.map((p) => p.controls));
  tabs.replaceChildren(
    ...panels.map((p) => {
      const tab = el("button", p.label);
      tab.addEventListener("click", () => select(p));
      return tab;
    }),
  );
  tabs.hidden = panels.length < 2;
  byId("empty").hidden = panels.length > 0;
  if (focus) select(focus);
}

function describe(p: Picture): HTMLElement[] {
  const m = p.metadata;
  const list = el("dl");
  const rows: [string, unknown][] = [
    ["Camera", m.camera?.model],
    ["Taken", m.devices?.clock?.zuluTime],
    ["Sensor", m.image && `${m.image.width} × ${m.image.height}, ${m.image.pixelPacking?.bitsPerPixel}-bit`],
    ["ISO", m.image?.iso],
    ["Lens", m.devices?.lens?.fNumber && `f/${m.devices.lens.fNumber.toFixed(1)}`],
    ["Zoom / focus step", m.devices?.lens && `${m.devices.lens.zoomStep} / ${m.devices.lens.focusStep}`],
  ];
  for (const [term, value] of rows) {
    if (value !== undefined) list.append(el("dt", term), el("dd", String(value)));
  }
  return [el("summary", "Photo info"), list];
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

function render(): void {
  panels.forEach((p) => p.destroy());
  setPanels(picture ? previewPanels(picture) : []);
  byId("calibration").textContent = calibrationStatus();
  byId("name").textContent = pictureName;
  const info = byId("info");
  info.hidden = !picture;
  info.replaceChildren(...(picture ? describe(picture) : []));
}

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
    const sensor = await sensorPanel(shot, white, calibration.files.get("HOTPIXEL.BIN"));
    if (stale()) return sensor.destroy();
    setPanels([sensor, ...panels]);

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
    const lensFNumber = shot.metadata.devices?.lens?.fNumber ?? 2;
    const refocus = await refocusPanel(sensor.texture, lattice, pictureName, lensFNumber);
    if (stale()) return refocus.destroy();
    setPanels([refocus, ...panels]);
    status.textContent = "";
  } catch (error) {
    if (!stale()) status.textContent = error instanceof Error ? error.message : String(error);
  }
}

async function open(files: Iterable<File>): Promise<void> {
  const problems: string[] = [];
  generation++; // abandon work on whatever was open before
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
