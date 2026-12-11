import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The production image runs plain Node on the compiled server (packages/server/dist), with no tsx and no
// TypeScript source (Dockerfile). So nothing the ops scripts or the compose files run inside it may reach for either.
const repo = join(import.meta.dirname, "..", "..", "..");
const read = (file: string) => readFileSync(join(repo, file), "utf8");
const opsFiles = [
  ...readdirSync(join(repo, "scripts"))
    .filter((f) => f.endsWith(".sh"))
    .map((f) => `scripts/${f}`),
  ...readdirSync(repo).filter((f) => /^compose.*\.ya?ml$/.test(f)),
];
// Comments may mention tsx (to explain why it isn't used); commands may not.
const commands = (text: string) =>
  text
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"))
    .join("\n");

describe("Ops scripts and the production image", () => {
  it("finds the ops scripts and compose files to check", () => {
    expect(opsFiles).toEqual(
      expect.arrayContaining(["scripts/backup.sh", "scripts/restore.sh", "scripts/deploy.sh", "scripts/pull-backups.sh", "compose.yaml", "compose.prod.yaml"]),
    );
  });

  it.each(opsFiles)("%s runs nothing through tsx or from the TypeScript source", (file) => {
    const text = commands(read(file));
    expect(text).not.toMatch(/\btsx\b/);
    expect(text).not.toMatch(/packages\/server\/src\//);
  });

  it("backup.sh runs the compiled backup inside the container", () => {
    expect(commands(read("scripts/backup.sh"))).toMatch(/exec\b.*\bnode packages\/server\/dist\/backup\.js/);
  });

  it("the image's runtime stage starts the compiled server and copies no TypeScript source", () => {
    const runtime = commands(read("Dockerfile")).split(/^FROM /m).at(-1)!;
    expect(runtime).not.toMatch(/\btsx\b/);
    expect(runtime).not.toMatch(/packages\/server\/src/);
    expect(runtime).toMatch(/CMD \["node", "--conditions=compiled", "packages\/server\/dist\/main\.js"\]/);
  });

  it("the build drops dev dependencies, tsx among them, before the runtime stage copies node_modules", () => {
    expect(read("Dockerfile")).toMatch(/npm prune --omit=dev/);
    const server = JSON.parse(read("packages/server/package.json"));
    expect(server.dependencies).not.toHaveProperty("tsx");
  });
});
