import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { withFolder } from './code-copy.mjs';
import { writeWhole } from './files.mjs';
import { run } from './process.mjs';
import { isPicture } from './pull-request/images.mjs';

const MOST_SECONDS = Number(process.env.NOSLOP_SCREENSHOT_SECONDS ?? 20);
const HELP = `Usage: node checks/screenshot.mjs <address or HTML file> <image.png> [options]

  --size <width>x<height>  The size of the window. The default is 1280x800.
  --dark                   Ask the page for its dark colours.
  --test                   Only try if screenshots work on this computer.`;

function browsers() {
  const windows = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(
    Boolean,
  );
  const places = {
    win32: [
      ...windows.map((folder) => join(folder, 'Google/Chrome/Application/chrome.exe')),
      ...windows.map((folder) => join(folder, 'Microsoft/Edge/Application/msedge.exe')),
    ].filter(existsSync),
    darwin: [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    ].filter(existsSync),
  };
  return process.env.NOSLOP_SCREENSHOT_BROWSERS
    ? JSON.parse(process.env.NOSLOP_SCREENSHOT_BROWSERS)
    : (places[process.platform] ?? [
        'google-chrome',
        'google-chrome-stable',
        'chromium',
        'chromium-browser',
        'microsoft-edge',
      ]);
}

const tryBrowser = ([program, ...first], address, image, { size, dark }) =>
  withFolder(async (profile) => {
    const options = [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--no-first-run',
      `--user-data-dir=${profile}`,
      `--window-size=${size.replace('x', ',')}`,
      `--screenshot=${image}`,
      ...(dark ? ['--blink-settings=preferredColorScheme=0'] : []),
    ];
    const { exitCode, startError, stderr, isTooSlow } = await run(program, [...first, ...options, address], {
      folder: profile,
      mostSeconds: MOST_SECONDS,
      variables: { TEMP: profile, TMP: profile, TMPDIR: profile },
    });
    if (isPicture(image)) {
      return null;
    }
    return isTooSlow
      ? `it did not finish in ${MOST_SECONDS} seconds`
      : (startError?.message ?? `exit code ${exitCode}. ${stderr.trim().split('\n').at(-1)}`);
  });

async function takePicture(address, image, options) {
  const problems = [];
  mkdirSync(dirname(image), { recursive: true });
  for (const program of browsers()) {
    rmSync(image, { force: true });
    const problem = await tryBrowser([program].flat(), address, image, options);
    if (!problem) {
      return;
    }
    problems.push(`${[program].flat()[0]}: ${problem}`);
  }
  throw new Error(problems.length > 0 ? problems.join('\n') : 'Chrome and Edge are not installed.');
}

const addressOf = (target) => (/^https?:\/\//.test(target) ? target : pathToFileURL(resolve(target)).href);

const testPicture = (options) =>
  withFolder(async (folder) => {
    writeWhole(join(folder, 'test.html'), '<!doctype html><title>Test</title><h1>Screenshots work</h1>');
    await takePicture(addressOf(join(folder, 'test.html')), join(folder, 'test.png'), options);
    return 'Screenshots work on this computer.';
  });

async function main() {
  const {
    values,
    positionals: [target, image],
  } = parseArgs({
    allowPositionals: true,
    options: { size: { type: 'string', default: '1280x800' }, dark: { type: 'boolean' }, test: { type: 'boolean' } },
  });
  if (!/^\d+x\d+$/.test(values.size) || (!values.test && (!target || !image?.endsWith('.png')))) {
    throw new Error(HELP);
  }
  if (values.test) {
    return testPicture(values);
  }
  await takePicture(addressOf(target), resolve(image), values);
  return `Saved ${resolve(image)} (${Math.round(statSync(image).size / 1024)} kB). Look at it before you use it, also for names, keys and real customer data.`;
}

try {
  console.log(await main());
} catch (error) {
  console.error(`No screenshot: ${error.message}`);
  process.exitCode = 1;
}
