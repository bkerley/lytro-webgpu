import { indexTar } from "./tar";

const MANIFEST = "cal_file_manifest.json";

export interface Calibration {
  serialNumber?: string;
  /** manifest hash -> file name */
  byHash: Map<string, string>;
  files: Map<string, Blob>;
}

export interface WhiteImage {
  name: string;
  raw: Blob;
  info: Blob;
}

export async function readCalibration(tar: Blob): Promise<Calibration> {
  const entries = await indexTar(tar);
  const path = [...entries.keys()].find((n) => n === MANIFEST || n.endsWith(`/${MANIFEST}`));
  if (!path) throw new Error(`No ${MANIFEST} in this tar; is it a caldata archive?`);

  const dir = path.slice(0, -MANIFEST.length);
  const files = new Map<string, Blob>();
  for (const [name, data] of entries) {
    if (name.startsWith(dir)) files.set(name.slice(dir.length), data);
  }

  const manifest = JSON.parse(await entries.get(path)!.text());
  const byHash = new Map<string, string>(manifest.calibrationFiles.map((f: any) => [f.hash, f.name]));
  const unit = files.get("unit_info.json");
  const serialNumber = unit ? JSON.parse(await unit.text()).camera?.serialNumber : undefined;

  return { serialNumber, byHash, files };
}

/** The white image taken at the zoom/focus position this shot's geometry came from. */
export function findWhiteImage(cal: Calibration, geometryRef: string): WhiteImage | undefined {
  const gct = cal.byHash.get(geometryRef);
  if (!gct) return undefined;
  const stem = gct.replace(/\.gct$/i, "");
  const raw = cal.files.get(`${stem}.RAW`);
  const info = cal.files.get(`${stem}.TXT`);
  return raw && info ? { name: `${stem}.RAW`, raw, info } : undefined;
}
