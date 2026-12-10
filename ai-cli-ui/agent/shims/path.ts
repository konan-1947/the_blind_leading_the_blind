// Stand-in for Node's `path`: core's platform-aware path functions.
import { host } from './host';

export const basename = (p: string, ext?: string) => host().path.basename(p, ext);
export const extname = (p: string) => host().path.extname(p);
export const relative = (from: string, to: string) => host().path.relative(from, to);
export const join = (...paths: string[]) => host().path.join(...paths);
export const dirname = (p: string) => host().path.dirname(p);
// `path.sep` is read as a property of the namespace import, so it is a live binding set by configure()
export let sep = '/';
export function setSep(value: string): void {
  sep = value;
}
