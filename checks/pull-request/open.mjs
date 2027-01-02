import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeWhole } from '../files.mjs';
import { hideSecretsInText } from '../hide-in-text.mjs';
import { isProtected } from '../hooks/protected-branches.mjs';
import { hasReceipt, readReceipt } from '../receipt.mjs';
import { SECRETS } from '../secrets.mjs';
import { SettingsError } from '../settings.mjs';
import { settingsFor } from '../settings-for.mjs';
import { compose } from './compose.mjs';
import { fileWithNewDesign } from './design-changes.mjs';
import { problemsIn, problemsInText } from './description.mjs';
import { canUseGh, linkFor, openWithGh, projectOn } from './github.mjs';
import { saveFindings } from './findings-issue.mjs';
import { readRow, readVideo, saveImages } from './images.mjs';
import { readLastTime, saveForNextTime } from './last-time.mjs';
import { pushSafely } from './push.mjs';
import { findTarget } from './target.mjs';

const stop = (message) => {
  throw new SettingsError(message);
};

function readText(repository, base, file, last) {
  if (file) {
    const [title, ...lines] = readFileSync(file, 'utf8').split(/\r?\n/);
    return { title: title.trim(), body: lines.join('\n').trim() };
  }
  if (last.title) {
    return { title: last.title, body: last.body };
  }
  const [first] = repository.git('rev-list', '--reverse', '--no-merges', `${base}..HEAD`).split('\n');
  return first
    ? {
        title: repository.git('log', '-1', '--format=%s', first),
        body: repository.git('log', '-1', '--format=%b', first),
      }
    : stop('There is no commit to open a pull request for.');
}

function checkTexts(text, extras, settings) {
  const problems = [...problemsIn(text, settings), ...extras.flatMap((extra) => problemsInText(extra, settings))];
  if (problems.length > 0) {
    stop(
      `The description is not ready:\n${problems.map((problem) => `  - ${problem}`).join('\n')}\nChange the text in a file, with the title on the first line, and run this again with --text <file>.`,
    );
  }
}

export async function checkSecrets(repository, settings, texts) {
  if (!settings.tools.includes(SECRETS)) {
    return;
  }
  const { value, problem } = await hideSecretsInText(repository, texts);
  if (problem || JSON.stringify(value) !== JSON.stringify(texts)) {
    stop(
      problem
        ? `The description could not be searched for secrets. ${problem}`
        : 'The description has a secret in it. Write it without the secret.',
    );
  }
}

export async function withoutSecrets(repository, settings, findings) {
  if (findings.length === 0 || !settings.tools.includes(SECRETS)) return findings;
  const { value, problem } = await hideSecretsInText(repository, findings);
  return problem ? stop(`The minor findings could not be searched for secrets. ${problem}`) : value;
}

function checkScreenshots(repository, settings, base, { rows, videos, reason }) {
  if (rows.length + videos.length > 0 && reason) {
    stop('Use --screenshot or --video, or --no-screenshot, not both.');
  }
  const changed = settings.screenshots && base ? fileWithNewDesign(repository, settings, base, 'HEAD') : null;
  if (changed && rows.length + videos.length === 0 && !reason) {
    stop(
      `This change looks different on the screen (${changed}), so it needs images or a video. Take images with node checks/screenshot.mjs, look at them, and add --screenshot "<what to look at> | <before.png or new> | <after.png>". For movement, record a short video and add --video "<what to look at> | <file.mp4>". If it is impossible, or nothing looks different, use --no-screenshot "<why, with the exact error>".`,
    );
  }
}

function checkThatItIsReady(repository) {
  const { branch } = repository;
  if (branch === 'no branch' || isProtected(repository, branch)) {
    stop('A pull request needs its own branch: git switch -c <name>');
  }
  if (!repository.isClean() || !hasReceipt(repository, 'HEAD')) {
    stop('Commit everything and run node checks/check.mjs until it is green. Then run this again.');
  }
  return branch;
}

export async function openPullRequest(repository, options) {
  const { text: file, screenshot = [], video = [], 'no-screenshot': reason } = options;
  const branch = checkThatItIsReady(repository);
  const settings = settingsFor(repository, 'full');
  const project = projectOn(repository) ?? stop('The remote "origin" is not a GitHub project.');
  const last = readLastTime(repository);
  const { target, isPart } = findTarget(repository, settings, options, last.target);
  const { base } = repository.findBase(`origin/${target}`, 'HEAD', { includeUncommitted: false });
  const text = { ...readText(repository, base, file, last), isPart };
  const rows = screenshot.map(readRow);
  const videos = video.map(readVideo);
  const receipt = readReceipt(repository, repository.treeOf('HEAD'));
  const extras = [
    reason ?? '',
    ...[...rows, ...videos].map(({ caption }) => caption),
    ...receipt.lookAt.map((item) => item.replace(/^.*Reason given: /, '')),
  ];
  checkTexts(text, extras, settings);
  await checkSecrets(repository, settings, [text.title, text.body, ...extras]);
  const given = (options.remaining ?? last.remaining ?? []).filter(Boolean);
  const remaining = await withoutSecrets(repository, settings, given);
  checkScreenshots(repository, settings, base, { rows, videos, reason });
  const images = rows.length + videos.length > 0 ? saveImages(repository, branch, rows, videos) : null;
  await pushSafely(repository, [
    { commit: repository.commitOf('HEAD'), ref: `refs/heads/${branch}` },
    ...(images ? [images] : []),
  ]);
  const { title, body: words } = text;
  const protectedFiles = (options.protected ?? last.protectedFiles ?? []).filter(Boolean);
  saveForNextTime(repository, { target, title, body: words, remaining, protectedFiles });
  const screens = { commit: images?.commit, rows: images?.rows ?? [], videos: images?.videos ?? [], reason };
  const body = compose(text.body, receipt, screens, { remaining, protectedFiles });
  const bodyFile = join(
    repository.mainFolder,
    '.checks',
    'pull-requests',
    `${branch.replace(/[^\p{L}\p{N}]+/gu, '-')}.md`,
  );
  writeWhole(bodyFile, body);
  const request = { project, base: target, branch, title: text.title, body, bodyFile };
  if (!(await canUseGh(repository.folder))) return { ...linkFor(request), bodyFile };
  const url = await openWithGh(repository.folder, request);
  if (settings.findingsIssue !== true) return { url };
  const issueFile = bodyFile.replace(/\.md$/, '-issue.md');
  return {
    url,
    ...(await saveFindings(repository.folder, { project, url, findings: remaining, bodyFile: issueFile })),
  };
}
