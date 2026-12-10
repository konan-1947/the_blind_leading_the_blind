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
