import { sandboxSettings } from '../sandbox-choice.mjs';

const GIVE_TOOLS_AND_PACKAGES = `image=$1 setup=$2 install=$3
given="$HOME/.noslop-tools"
if [ "$(cat "$given" 2>/dev/null)" != "$image $setup" ]; then
  (
    box=$(docker create "$image" true)
    programs=$(mktemp)
    trap 'rm -f "$programs"; docker rm "$box" > /dev/null' EXIT
    docker cp "$box:/usr/local/." - > "$programs"
    sudo tar -x -f "$programs" -C /usr/local --no-same-owner
  )
  sudo find /usr/local/bin -xtype l -delete
  [ -z "$setup" ] || sudo sh -ec "$setup"
  printf '%s\\n' "$image $setup" > "$given"
fi
kept_out=$(git rev-parse --git-path info/exclude)
mkdir -p "$(dirname "$kept_out")"
grep -qxF .pnpm-store/ "$kept_out" 2>/dev/null || echo .pnpm-store/ >> "$kept_out"
[ -z "$install" ] || sh -ec "$install"`;

const reachable = (image) => image.replace(/^ghcr\.io\/astral-sh\/uv\b/, 'docker.io/astral/uv');

export function projectTools(settings, project) {
  const { image, setup = '', install = '' } = settings.sandbox ?? sandboxSettings(project, 'docker');
  return ['sh', '-ec', GIVE_TOOLS_AND_PACKAGES, 'sh', reachable(image), setup, install];
}
