// Texture worker: runs one compute job per message and transfers the typed arrays back (zero copy).
import { JOBS, cobbleTextures, mergeCobble } from './texcore.js';
const RUN = { ...JOBS, cobbleBand: (N, y0, y1) => cobbleTextures(N, y0, y1, true), mergeCobble };
self.onmessage = (e) => {
  const { id, name, args } = e.data;
  const result = RUN[name](...args);
  const transfer = [];
  for (const k of ['alb', 'rgh', 'nrm', 'hgt']) if (result && result[k]) transfer.push(result[k].buffer);
  self.postMessage({ id, result }, transfer);
};
