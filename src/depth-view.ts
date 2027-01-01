// The histogram's spot, shared with the depth map and 3D cloud once measured.
// All three fill one box, so switching between them moves nothing else.
import type { CloudView } from "./cloud-view";
import { cleanDepth, depthGray } from "./depth";
import type { DepthMap } from "./gpu/depth";
import { el } from "./ui";

export function depthView(histogram: HTMLCanvasElement, cloud: CloudView, width: number, height: number) {
  const map = el("canvas");
  map.width = width;
  map.height = height;
  map.className = "depth-map";
  map.setAttribute("role", "img");
  map.ariaLabel = "Depth map: near is light, far is dark";
  map.hidden = true;
  const status = el("p", "Depth map waiting…");
  status.className = "status";
  const depth = el("div");
  depth.append(map, status);

  const box = el("div");
  box.className = "view-box";
  box.append(histogram, depth, cloud.node);

  const choices = el("div");
  choices.className = "choices";
  const views = [
    ["Histogram", histogram],
    ["Depth", depth],
    ["3D", cloud.node],
  ] as const;
  const buttons = views.map(([label, view]) => {
    const button = el("button", label);
    button.addEventListener("click", () => choose(view));
    return button;
  });
  const choose = (chosen: HTMLElement) => {
    views.forEach(([, view], i) => {
      view.hidden = view !== chosen;
      buttons[i]!.setAttribute("aria-pressed", String(view === chosen));
    });
    if (chosen === cloud.node) cloud.draw();
  };

  // expanded, the box covers the picture and leaves the sidebar usable
  const expand = el("button", "⤢");
  expand.className = "expand";
  const setExpanded = (expanded: boolean) => {
    box.classList.toggle("expanded", expanded);
    expand.setAttribute("aria-pressed", String(expanded));
    expand.title = expand.ariaLabel = expanded ? "Shrink (Esc)" : "Expand";
  };
  expand.addEventListener("click", () => setExpanded(!box.classList.contains("expanded")));
  const listening = new AbortController();
  addEventListener("keydown", (e) => e.key === "Escape" && setExpanded(false), { signal: listening.signal });
  setExpanded(false);

  choices.append(...buttons, expand);
  choose(histogram);
  const node = el("div");
  node.append(choices, box);

  const say = (text: string) => {
    status.textContent = text;
    cloud.note(text);
  };
  return {
    node,
    progress: (fraction: number) => say(`Measuring depth… ${Math.round(100 * fraction)}%`),
    show: async (measured: DepthMap) => {
      const clean = await cleanDepth(measured);
      if (listening.signal.aborted) return;
      map.getContext("2d")!.putImageData(new ImageData(depthGray(clean), width, height), 0, 0);
      map.hidden = false;
      say("");
      cloud.show(clean);
    },
    fail: (message: string) => say(`No depth map: ${message}`),
    destroy: () => listening.abort(),
  };
}
