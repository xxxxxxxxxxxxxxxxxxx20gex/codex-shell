import { basename, resolve } from 'node:path';

// Keep exercising the browser capture, but only persist evidence on request.
const root = process.env.XIZHOU_TEST_SCREENSHOTS?.trim();
const output = root && resolve(root, basename(process.argv[1], '.mjs'));
if (output) console.log(`Screenshots: ${output}`);

export async function screenshot(target, filename) {
  await target.screenshot(output ? { path: resolve(output, filename) } : {});
}
