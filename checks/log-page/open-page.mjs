import '../installed-programs.mjs';
import { spawn } from 'node:child_process';

const OPENERS = { win32: ['rundll32', 'url.dll,FileProtocolHandler'], darwin: ['open'], linux: ['xdg-open'] };

const WINDOWS_ITSELF = ['explorer.exe'];

function opener(path) {
  const chosen = process.env.NOSLOP_BROWSER;
  if (chosen) {
    return JSON.parse(chosen);
  }
  return process.platform === 'win32' && path.startsWith('http://') ? WINDOWS_ITSELF : OPENERS[process.platform];
}

export function openPage(path) {
  const askTheUser = () => console.error(`The log page could not be opened. Open it yourself: ${path}`);
  if (process.env.CI) {
    return;
  }
  try {
    const [program, ...args] = opener(path);
    const child = spawn(program, [...args, path], { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', askTheUser);
    child.unref();
  } catch {
    askTheUser();
  }
}
