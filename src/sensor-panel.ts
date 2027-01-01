// The developed sensor image, with a toggle for the white image.
import { gpuDevice } from "./gpu/device";
import { develop } from "./gpu/develop";
import { rawParams } from "./gpu/params";
import { screen } from "./gpu/screen";
import viewCode from "./gpu/sensor-view.wgsl?raw";
import type { WhiteImage } from "./lfp/calibration";
import { hotPixelMask } from "./lfp/hotpixels";
import type { Picture } from "./lfp/picture";
import type { Timings } from "./timings";
import { el, group, pointInPicture, slider } from "./ui";

export async function sensorPanel(picture: Picture, white: WhiteImage, { time }: Timings, hotPixels?: Blob) {
  const device = await gpuDevice();
  const [shot, lens] = await time("Read raw and white image", () =>
    Promise.all([picture.raw!.arrayBuffer(), white.raw.arrayBuffer()]),
  );
  const params = rawParams(picture.metadata);
  // without a list every bit stays clear and nothing is repaired
  const hot = hotPixels
    ? hotPixelMask(await hotPixels.arrayBuffer(), params.width, params.height)
    : new Uint32Array(Math.ceil((params.width * params.height) / 32));
  const developed = await time("Develop (GPU)", async () => {
    const texture = await develop(device, shot, lens, params, hot);
    await device.queue.onSubmittedWorkDone(); // submitting alone returns early
    return texture;
  });
  let flatWhite: GPUTexture | undefined;

  const canvas = el("canvas");
  canvas.width = 1932;
  canvas.height = Math.round((1932 * params.height) / params.width);
  canvas.className = "sensor";
  canvas.title = "Click to zoom in on the microlens images";
  const draw = screen(device, canvas, viewCode, 32);
  let zoom: [number, number] | undefined;
  let showWhite = false;

  const exposure = slider("Exposure", { min: -3, max: 3, step: 0.1, value: 0, change: () => render() });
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
    flatWhite ??= showWhite ? await develop(device, lens, blankLens(lens.byteLength), neutral(params), hot) : undefined;
    render();
  });
  canvas.addEventListener("click", (e) => {
    const [x, y] = pointInPicture(canvas, e);
    zoom = zoom ? undefined : [x * params.width, y * params.height];
    render();
  });
  render();

  const controls = group("Sensor", exposure.node, toggleLabel);
  const destroy = () => (developed.destroy(), flatWhite?.destroy());
  return { label: "Sensor", stage: canvas, controls, show: render, texture: developed, destroy };
}

function neutral(p: ReturnType<typeof rawParams>) {
  return { ...p, gains: [1, 1, 1, 1] as [number, number, number, number], ccm: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
}

/** A packed raw of uniform full white, so flat-fielding leaves the input alone. */
function blankLens(bytes: number): ArrayBuffer {
  return new Uint8Array(bytes).fill(255).buffer;
}
