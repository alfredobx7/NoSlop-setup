import { checkedAt, ready } from './setup-ready-fixture.mjs';

export function activeCopy(t, files = {}) {
  const box = ready(t, false, files);
  checkedAt(box, box.commit);
  box.done('placement', '--keep', 'private', '--answer', 'Private');
  box.done('report', '--text', 'Ready');
  const before = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  Object.assign(process.env, { HOME: box.home, USERPROFILE: box.home });
  t.after(() => {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  box.project.git('remote', 'remove', 'origin');
  return box;
}

export function newOnMain({ project }, file, text = 'New work\n') {
  project.write(file, text);
  project.git('add', '--force', '--', file);
  project.git('commit', '--quiet', '-m', `Add ${file}`);
  return project.git('rev-parse', 'main');
}
