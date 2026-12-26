import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

// scripts/restore.sh with a stand-in `docker`: the app "running" in it holds old Photos, and the stand-in records what
// the restore container would have copied in. Found in the move to the shared droplet (2026-12-26): restore.sh's
// first step, backup.sh, replaced backups/photos with the running app's old ones, so they were what got restored.
const repo = join(import.meta.dirname, "..", "..", "..");

const fakeDocker = `#!/usr/bin/env bash
# Answers only the docker calls restore.sh and backup.sh make.
echo "$*" >> "$WORK/docker.log"
args=" $* "
case "$args" in
  *" compose ps -q app "*) echo cid ;;
  *" exec "*"backup.js"*) echo /data/backups/elephant-2026-12-26T0000Z.db ;;
  *" exec "*) exit 0 ;;
  *" cp app:/data/backups/"*) cp "$WORK/running.db" "backups/elephant-2026-12-26T0000Z.db" ;;
  *" cp app:/data/photos "*) mkdir -p "$4" && echo old > "$4/old.jpg" ;;
  *" cp app:/data/themes "*) mkdir -p "$4" && echo old > "$4/old.png" ;;
  *" run "*)
    dir=$(printf '%s\\n' "$@" | sed -n 's/^\\(.*\\):\\/restore:ro$/\\1/p')
    name=\${@: -1}
    cat "$dir/$name" > "$WORK/restored-db"
    ls "$dir/photos" > "$WORK/restored-photos"
    ls "$dir/themes" > "$WORK/restored-themes" ;;
  *" inspect "*) echo healthy ;;
esac
exit 0
`;

let work = "";
afterEach(() => {
  if (work) rmSync(work, { recursive: true, force: true });
});

function setUp() {
  work = mkdtempSync(join(tmpdir(), "restore-test-"));
  const app = join(work, "app");
  mkdirSync(join(app, "scripts"), { recursive: true });
  for (const s of ["restore.sh", "backup.sh"]) cpSync(join(repo, "scripts", s), join(app, "scripts", s));
  mkdirSync(join(work, "bin"));
  writeFileSync(join(work, "bin", "docker"), fakeDocker);
  chmodSync(join(work, "bin", "docker"), 0o755);
  writeFileSync(join(work, "running.db"), "the running app's database");
  return app;
}

const run = (app: string, file: string) =>
  execFileSync("bash", ["scripts/restore.sh", file], {
    cwd: app,
    env: { ...process.env, PATH: `${join(work, "bin")}:${process.env.PATH}`, WORK: work },
    stdio: "pipe",
  });

const read = (name: string) => readFileSync(join(work, name), "utf8");

describe("scripts/restore.sh", () => {
  it("restores the backup's own Photos and Theme images from ./backups, not the ones the pre-restore backup copies there", () => {
    const app = setUp();
    const backups = join(app, "backups");
    mkdirSync(join(backups, "photos"), { recursive: true });
    mkdirSync(join(backups, "themes"));
    writeFileSync(join(backups, "elephant-2026-12-25T1115Z.db"), "the backup's database");
    writeFileSync(join(backups, "photos", "new.jpg"), "new");
    writeFileSync(join(backups, "themes", "new.png"), "new");

    run(app, "backups/elephant-2026-12-25T1115Z.db");

    expect(read("restored-db")).toBe("the backup's database");
    expect(read("restored-photos").trim()).toBe("new.jpg");
    expect(read("restored-themes").trim()).toBe("new.png");
    // The running app was still backed up first, so the restore can be undone.
    expect(existsSync(join(backups, "elephant-2026-12-26T0000Z.db"))).toBe(true);
  });

  it("restores from a folder outside ./backups as before", () => {
    const app = setUp();
    const from = join(app, "move");
    mkdirSync(join(from, "photos"), { recursive: true });
    mkdirSync(join(from, "themes"));
    writeFileSync(join(from, "elephant-2026-12-25T1115Z.db"), "the backup's database");
    writeFileSync(join(from, "photos", "new.jpg"), "new");
    writeFileSync(join(from, "themes", "new.png"), "new");

    run(app, "move/elephant-2026-12-25T1115Z.db");

    expect(read("restored-db")).toBe("the backup's database");
    expect(read("restored-photos").trim()).toBe("new.jpg");
  });

  it("leaves no staging folder behind", () => {
    const app = setUp();
    mkdirSync(join(app, "backups", "photos"), { recursive: true });
    writeFileSync(join(app, "backups", "elephant-2026-12-25T1115Z.db"), "db");
    run(app, "backups/elephant-2026-12-25T1115Z.db");
    expect(execFileSync("ls", ["-A", app]).toString().split("\n").filter(Boolean).sort()).toEqual(["backups", "scripts"]);
  });
});
