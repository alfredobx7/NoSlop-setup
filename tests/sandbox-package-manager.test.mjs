import assert from 'node:assert/strict';
import test from 'node:test';
import { withPackageManagerOf } from '../skills/noslop-setup/templates/shared/checks/sandbox/package-manager.mjs';
import { tarOf } from '../skills/noslop-setup/templates/shared/checks/sandbox/tar.mjs';
import { createProject } from './temporary-project.mjs';

const OLD = '{"name":"old","packageManager":"pnpm@10.11.0"}';
const TODAY = '{"packageManager":"pnpm@10.12.1"}';

test('gives old code the version of today only in what is sent, never on the computer', (t) => {
  const today = createProject(t, { 'package.json': TODAY, 'web/package.json': '{}' });
  const old = createProject(t, {
    'package.json': OLD,
    'web/package.json': OLD,
    'gone/package.json': OLD,
    'a.json': OLD,
  });
  const files = ['package.json', 'web/package.json', 'gone/package.json', 'a.json'];
  const change = withPackageManagerOf({ folder: today.folder, files: ['package.json', 'web/package.json'] });
  const sent = Object.fromEntries(files.map((file) => [file, JSON.parse(change(file, Buffer.from(OLD)))]));
  assert.equal(sent['package.json'].packageManager, 'pnpm@10.12.1');
  assert.equal(sent['package.json'].name, 'old');
  assert.equal(sent['web/package.json'].packageManager, undefined);
  assert.equal(sent['gone/package.json'].packageManager, 'pnpm@10.12.1');
  assert.equal(sent['a.json'].packageManager, 'pnpm@10.11.0');
  const archive = Buffer.concat([...tarOf(old.folder, files, change)]).toString('utf8');
  assert.match(archive, /pnpm@10\.12\.1/);
  assert.ok(files.every((file) => old.read(file) === OLD));
  assert.equal(change('package.json', Buffer.from('not json')).toString(), 'not json');
});

test('changes nothing but the version in the text of package.json', (t) => {
  const version = (number) => `\t"packageManager": "pnpm@${number}"`;
  const file = (...lines) => `{\r\n${['\t"files": ["a", "b"]', ...lines, '\t"private": true'].join(',\r\n')}\r\n}\r\n`;
  const send = (today, old) => {
    const { folder } = createProject(t, { 'package.json': today });
    const change = withPackageManagerOf({ folder, files: ['package.json'] });
    return change('package.json', Buffer.from(old)).toString();
  };
  assert.equal(send(TODAY, file(version('10.12.1'))), file(version('10.12.1')));
  assert.equal(send(TODAY, file(version('10.11.0'))), file(version('10.12.1')));
  assert.equal(send('{}', file()), file());
  assert.equal(send(TODAY, file()), file().replace('true\r\n}', `true,\r\n${version('10.12.1')}\r\n}`));
  assert.equal(JSON.parse(send('{}', file(version('10.11.0')))).packageManager, undefined);
  assert.equal(send(TODAY, '{}'), '{\n  "packageManager": "pnpm@10.12.1"\n}\n');
});

test('never writes a version twice when only one of the two fields was there', (t) => {
  const manager = (number) => `  "packageManager": "pnpm@${number}"`;
  const engines = (number) =>
    `  "devEngines": {\n    "packageManager": {\n      "name": "pnpm",\n      "version": "${number}"\n    }\n  }`;
  const file = (...lines) => `{\n${lines.join(',\n')}\n}\n`;
  const send = (today, old) => {
    const { folder } = createProject(t, { 'package.json': today });
    return withPackageManagerOf({ folder, files: ['package.json'] })('package.json', Buffer.from(old)).toString();
  };
  const [old, newest] = ['10.11.0', '10.12.1'];
  const cases = [
    [file(manager(newest), engines(newest)), file(manager(newest))],
    [file(manager(newest), engines(newest)), file(manager(old))],
    [file(engines(newest), manager(newest)), file(engines(newest))],
    [file(manager(newest), engines(newest)), file(manager(old), engines(old))],
    [file(manager(newest)), file(manager(old), engines(old))],
    [file(engines(newest)), file(engines(old))],
  ];
  for (const [today, before] of cases) {
    assert.equal(send(today, before), today);
  }
  const nested = file('  "config": {\n    "packageManager": "other"\n  }', manager(old));
  assert.equal(send(file(manager(newest)), nested), nested.replace(old, newest));
});
