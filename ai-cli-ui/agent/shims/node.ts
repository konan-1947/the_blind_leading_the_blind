// fontInstaller.ts is bundled only for its font table (findInstallableForPrimary); its install code
// runs in the AI CLI host. These stubs let its Node imports and top-level promisify() evaluate.
export const promisify = <T>(fn: T): T => fn;
export const URL = globalThis.URL;
const unavailable = (): never => { throw new Error('not available in the webview bundle'); };
export const execFile = unavailable;
export const homedir = unavailable;
export const get = unavailable;
export const promises = {};
export default {};

// The renderer has no `process`: vite.config.mts imports this one into the modules that read it.
import { host } from './host';
export const process = {
  get platform(): string {
    return host().platform;
  },
  env: {} as Record<string, string | undefined>,
};
