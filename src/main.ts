import licenseUrl from "../LICENSE?url&no-inline";
import { gpuDevice } from "./gpu/device";
import { fitLattice, latticeSeed, type Lattice } from "./grid";
import { findWhiteImage, readCalibration, type Calibration, type WhiteImage } from "./lfp/calibration";
import { readPicture, type Picture } from "./lfp/picture";
import { previewPanels } from "./preview-panels";
import { refocusPanel } from "./refocus-panel";
import { sensorPanel } from "./sensor-panel";
import "./style.css";
import { timings, type Timings } from "./timings";
import { el, type Panel } from "./ui";

const byId = (id: string) => document.getElementById(id)!;
const status = byId("status");
const stage = byId("stage");
(byId("license") as HTMLAnchorElement).href = licenseUrl;

let calibration: Calibration | undefined;
let picture: Picture | undefined;
let pictureName = "";
let generation = 0;
/** Fitted grids by calibration hash, so shots sharing a white image fit once. */
const lattices = new Map<string, Lattice>();

/** The photograph, and other things that can be looked at from the Info tab. */
let photo: Panel | undefined;
let others: Panel[] = [];
let viewing: Panel | undefined;
let tab: "photo" | "info" = "photo";

function layout(): void {
  const shown = tab === "info" ? viewing : photo;
  for (const panel of [photo, ...others]) {
    if (panel) panel.stage.hidden = panel !== shown;
  }
  byId("photo").hidden = tab !== "photo";
  byId("tools").hidden = tab !== "photo";
  byId("about").hidden = tab !== "info";
  byId("photo-tab").setAttribute("aria-pressed", String(tab === "photo"));
  byId("info-tab").setAttribute("aria-pressed", String(tab === "info"));

  byId("view-controls").replaceChildren(...(viewing && viewing !== photo ? [viewing.controls] : []));
  byId("views").hidden = !photo || others.length === 0;
  byId("view-list").replaceChildren(
    ...(photo ? [photo, ...others] : []).map((panel) => {
      const button = el("button", panel.label);
      button.setAttribute("aria-pressed", String(panel === viewing));
      button.addEventListener("click", () => {
        viewing = panel;
        layout();
      });
      return button;
    }),
  );
  shown?.show?.();
}

function setPanels(next: Panel | undefined, rest: Panel[]): void {
  viewing = viewing && viewing !== photo && rest.includes(viewing) ? viewing : next;
  photo = next;
  others = rest;
  const all = next ? [next, ...rest] : [];
  stage.replaceChildren(...all.map((p) => p.stage));
  byId("controls").replaceChildren(...(next ? [next.controls] : []));
  byId("tools").replaceChildren(...(next?.tools ? [next.tools] : []));
  byId("histogram").replaceChildren(...(next?.histogram ? [next.histogram] : []));
  layout();
}

for (const name of ["photo", "info"] as const) {
  byId(`${name}-tab`).addEventListener("click", () => {
    tab = name;
    layout();
  });
}

function describe(p: Picture): HTMLElement[] {
  const m = p.metadata;
  const rows: [string, unknown][] = [
    ["File", pictureName],
    ["Camera", m.camera?.model],
    ["Taken", m.devices?.clock?.zuluTime],
    ["Sensor", m.image && `${m.image.width} × ${m.image.height}, ${m.image.pixelPacking?.bitsPerPixel}-bit`],
    ["ISO", m.image?.iso],
    ["Lens", m.devices?.lens?.fNumber && `f/${m.devices.lens.fNumber.toFixed(1)}`],
    ["Zoom / focus step", m.devices?.lens && `${m.devices.lens.zoomStep} / ${m.devices.lens.focusStep}`],
  ];
  return rows.flatMap(([term, value]) => (value === undefined ? [] : [el("dt", term), el("dd", String(value))]));
}

/** The shot's white image, or why there isn't one to use. */
function calibrationFor(p: Picture): { white?: WhiteImage; problem?: string } {
  if (!p.raw || !p.geometryRef) return {};
  if (!calibration) return { problem: "Add your caldata .tar to develop this photo." };
  if (p.serialNumber && calibration.serialNumber && p.serialNumber !== calibration.serialNumber) {
    return { problem: "This calibration belongs to a different camera." };
  }
  const white = findWhiteImage(calibration, p.geometryRef);
  return white ? { white } : { problem: "The calibration has no white image for this photo." };
}

function render(): void {
  [photo, ...others].forEach((p) => p?.destroy());
  viewing = photo = undefined;
  const [first, ...rest] = picture ? previewPanels(picture) : [];
  setPanels(first, rest);

  byId("name").textContent = pictureName || "Drop files";
  byId("hint").textContent = picture
    ? "drop or click to open another"
    : calibration
      ? "calibration loaded; now a photo"
      : "photo and caldata .tar, or click";
  const white = picture && calibrationFor(picture).white;
  byId("calibration").textContent = !calibration
    ? "No calibration loaded."
    : `Calibration loaded (${calibration.byHash.size} files).` +
      (white ? ` This photo uses white image ${white.name}.` : "");
  byId("details").replaceChildren(...(picture ? describe(picture) : []));
}

/** GPU work for a shot that has both its raw data and its white image. */
async function process(timed: Timings): Promise<void> {
  const mine = ++generation;
  const shot = picture;
  if (!shot) return;
  const { white, problem } = calibrationFor(shot);
  if (problem) status.textContent ||= problem;
  if (!white) return;
  const stale = () => mine !== generation;
  try {
    status.textContent = "Developing on the GPU…";
    const sensor = await sensorPanel(shot, white, timed, calibration!.files.get("HOTPIXEL.BIN"));
    if (stale()) return sensor.destroy();
    // Lytro's preview stays as the photo until ours is ready
    const previews = photo ? [photo, ...others] : [];
    setPanels(photo ?? sensor, photo ? [...others, sensor] : []);

    let lattice = lattices.get(shot.geometryRef!);
    if (!lattice) {
      status.textContent = "Finding the microlens grid…";
      const { width, height } = shot.metadata.image;
      lattice = await timed.time("Find the grid", async () =>
        fitLattice({ white: await white.raw.arrayBuffer(), width, height, ...latticeSeed(shot.metadata) }),
      );
      lattices.set(shot.geometryRef!, lattice);
    } else {
      timed.note("Find the grid", "cached");
    }
    if (stale()) return;

    status.textContent = "Decoding the light field…";
    const lensFNumber = shot.metadata.devices?.lens?.fNumber ?? 2;
    const refocus = await timed.time("Decode light field (GPU)", async () => {
      const panel = await refocusPanel(sensor.texture, lattice, pictureName, lensFNumber);
      await (await gpuDevice()).queue.onSubmittedWorkDone();
      return panel;
    });
    if (stale()) return refocus.destroy();
    setPanels(refocus, [sensor, ...previews]);
    status.textContent = "";
    void refocus.background?.(timed);
  } catch (error) {
    if (!stale()) status.textContent = error instanceof Error ? error.message : String(error);
  }
}

async function open(files: Iterable<File>): Promise<void> {
  const problems: string[] = [];
  generation++; // abandon work on whatever was open before
  status.textContent = "Reading…";
  const timed = timings(byId("timings"));
  for (const file of files) {
    try {
      if (/\.tar$/i.test(file.name)) {
        calibration = await timed.time("Index calibration", () => readCalibration(file));
      } else {
        picture = await timed.time("Open photo", () => readPicture(file));
        pictureName = file.name;
      }
    } catch (error) {
      problems.push(`${file.name}: ${error instanceof Error ? error.message : error}`);
    }
  }
  status.textContent = problems.join(" · ");
  render();
  await process(timed);
}

const input = byId("files") as HTMLInputElement;
input.addEventListener("change", () => void open(input.files ?? []));
addEventListener("dragover", (e) => {
  e.preventDefault();
  byId("well").classList.add("dragging");
});
addEventListener("dragleave", (e) => {
  if (!e.relatedTarget) byId("well").classList.remove("dragging");
});
addEventListener("drop", (e) => {
  e.preventDefault();
  byId("well").classList.remove("dragging");
  void open(e.dataTransfer?.files ?? []);
});
render();
