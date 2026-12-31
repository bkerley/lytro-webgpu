// The developed sensor image, with a toggle for the white image.
import { gpuDevice } from "./gpu/device";
import { develop } from "./gpu/develop";
import { rawParams } from "./gpu/params";
import { screen } from "./gpu/screen";
import viewCode from "./gpu/sensor-view.wgsl?raw";
import type { WhiteImage } from "./lfp/calibration";
import type { Picture } from "./lfp/picture";
import { el, slider } from "./ui";

export async function sensorPanel(picture: Picture, white: WhiteImage): Promise<{ node: HTMLElement; destroy(): void }> {
  const device = await gpuDevice();
  const [shot, lens] = await Promise.all([picture.raw!.arrayBuffer(), white.raw.arrayBuffer()]);
  const params = rawParams(picture.metadata);
  const developed = await develop(device, shot, lens, params);
  let flatWhite: GPUTexture | undefined;

  const canvas = el("canvas");
  canvas.width = 1288;
  canvas.height = Math.round((1288 * params.height) / params.width);
  canvas.className = "sensor";
  const draw = screen(device, canvas, viewCode, 32);
  let zoom: [number, number] | undefined;
  let showWhite = false;

  const exposure = slider("Exposure (stops)", -3, 3, 0.1, 0, () => render());
  const toggle = el("input");
  toggle.type = "checkbox";
  const toggleLabel = el("label", " Show the white image");
  toggleLabel.prepend(toggle);

  const render = () => {
    const extent = zoom ? [canvas.width / 4, canvas.height / 4] : [params.width, params.height];
    const origin = zoom ? [zoom[0] - extent[0]! / 2, zoom[1] - extent[1]! / 2] : [0, 0];
    const texture = showWhite && flatWhite ? flatWhite : developed;
    const gain = showWhite ? 1 : 2 ** exposure.value();
    draw(new Float32Array([...origin, ...extent, gain, 0, 0, 0]), texture.createView());
  };

  toggle.addEventListener("change", async () => {
    showWhite = toggle.checked;
    // the white image developed against itself at unit gain would be flat, so
    // divide it by a blank frame instead
    flatWhite ??= showWhite ? await develop(device, lens, blankLens(lens.byteLength), neutral(params)) : undefined;
    render();
  });
  canvas.addEventListener("click", (e) => {
    const box = canvas.getBoundingClientRect();
    zoom = zoom
      ? undefined
      : [((e.clientX - box.left) / box.width) * params.width, ((e.clientY - box.top) / box.height) * params.height];
    render();
  });
  render();

  const node = el("div");
  node.append(
    el("h3", "Developed raw"),
    el("p", "Click to zoom in on the microlens images."),
    canvas,
    exposure.node,
    toggleLabel,
  );
  return { node, destroy: () => (developed.destroy(), flatWhite?.destroy()) };
}

function neutral(p: ReturnType<typeof rawParams>) {
  return { ...p, gains: [1, 1, 1, 1] as [number, number, number, number], ccm: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
}

/** A packed raw of uniform full white, so flat-fielding leaves the input alone. */
function blankLens(bytes: number): ArrayBuffer {
  return new Uint8Array(bytes).fill(255).buffer;
}
