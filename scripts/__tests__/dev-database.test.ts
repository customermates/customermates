import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { DEV_DATABASE } from "../lib/dev-database.config.mjs";
import {
  assertLocalDockerEndpoint,
  assertOwnedLabels,
  buildDatabaseUrl,
  candidatePorts,
  createdByInvocation,
  deriveWorktreeIdentity,
  destroyDevDatabase,
  dockerCommandArguments,
  LABELS,
  parseArguments,
  provideDevDatabase,
  validateCurrentConfiguration,
} from "../lib/dev-database.mjs";

const { product, databaseName, major, image } = DEV_DATABASE;
const folders: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const folder of folders.splice(0)) rmSync(folder, { force: true, recursive: true });
});

function worktree(name: string) {
  const parent = mkdtempSync(join(tmpdir(), "dev-database-"));
  folders.push(parent);
  const folder = join(parent, name);
  mkdirSync(folder);
  return folder;
}

function resources(name: string, changed: Record<string, string> = {}) {
  const identity = deriveWorktreeIdentity(worktree(name));
  const [port] = candidatePorts(identity.hash, 1);
  const labels: Record<string, string> = {
    [LABELS.owner]: "true",
    [LABELS.worktree]: identity.hash,
    [LABELS.major]: String(major),
    [LABELS.port]: String(port),
    [LABELS.schema]: "1",
    ...changed,
  };
  const binding = { HostIp: "127.0.0.1", HostPort: String(port) };
  const mount = { Destination: "/var/lib/postgresql/data", Name: identity.volumeName, Type: "volume" };
  const container = {
    Config: {
      Env: [`POSTGRES_DB=${databaseName}`, "POSTGRES_PASSWORD=postgres", "POSTGRES_USER=postgres"],
      Image: image,
      Labels: labels,
    },
    HostConfig: { PortBindings: { "5432/tcp": [binding] } },
    Mounts: [mount],
    Name: `/${identity.containerName}`,
  };
  return { binding, container, identity, labels, mount, port, volume: { Labels: labels } };
}

const portOf = ({ container, volume, identity }: ReturnType<typeof resources>) =>
  validateCurrentConfiguration(container, volume, identity);

describe("the development database of a worktree", () => {
  it("has one name per folder, also when a link leads there", () => {
    const first = worktree(`${product}-first-worktree-with-a-long-name`);
    const link = join(first, "..", "link");
    symlinkSync(first, link);
    const { containerName, hash } = deriveWorktreeIdentity(first);
    expect(deriveWorktreeIdentity(link)).toEqual(deriveWorktreeIdentity(first));
    expect(containerName).not.toContain(`${product}-${product}`);
    expect(containerName).not.toContain("--");
    expect(deriveWorktreeIdentity(worktree("second")).hash).not.toBe(hash);
  });

  it("tries the same ports in the same order, each once", () => {
    const { hash } = deriveWorktreeIdentity(worktree("ports"));
    const ports = candidatePorts(hash, 1_000);
    expect(ports).toEqual(candidatePorts(hash, 1_000));
    expect(new Set(ports)).toHaveLength(1_000);
    expect(ports.every((port) => port >= 20_000 && port <= 39_996)).toBe(true);
  });

  it("uses the Docker of this machine and no other", () => {
    expect(() => assertLocalDockerEndpoint("unix:///var/run/docker.sock")).not.toThrow();
    for (const endpoint of ["tcp://127.0.0.1:2375", "ssh://docker.example.com", ""])
      expect(() => assertLocalDockerEndpoint(endpoint), endpoint).toThrow("local Unix socket");
    expect(dockerCommandArguments(["container", "ls"], "unix:///run/docker.sock")).toEqual([
      "--host",
      "unix:///run/docker.sock",
      "container",
      "ls",
    ]);
  });

  it("neither makes nor removes anything on another machine", async () => {
    vi.stubEnv("DOCKER_CONTEXT", "");
    vi.stubEnv("DOCKER_HOST", "tcp://127.0.0.1:2375");
    const folder = worktree("elsewhere");
    await expect(provideDevDatabase(folder)).rejects.toThrow("local Unix socket");
    await expect(provideDevDatabase(folder, { recreate: true })).rejects.toThrow("local Unix socket");
    expect(() => destroyDevDatabase(folder)).toThrow("local Unix socket");
  });

  it("leaves everything alone that another worktree made", () => {
    const { identity, labels } = resources("ownership");
    expect(() => assertOwnedLabels(labels, identity.hash, "a volume")).not.toThrow();
    expect(() => assertOwnedLabels({}, identity.hash, "a volume")).toThrow("not owned");
    expect(() => assertOwnedLabels(labels, "another-worktree", "a volume")).toThrow("not owned");
  });

  it("knows its own container when two runs start at the same time", () => {
    const { container } = resources("concurrent", { [LABELS.invocation]: "first" });
    expect(createdByInvocation(container, "first")).toBe(true);
    expect(createdByInvocation(container, "second")).toBe(false);
  });

  it("goes on only with the expected version, volume and a port nobody else can reach", () => {
    const current = resources("current");
    expect(portOf(current)).toBe(current.port);

    expect(() => portOf(resources("old-major", { [LABELS.major]: "16" }))).toThrow("--recreate");

    const exposed = resources("exposed");
    exposed.binding.HostIp = "0.0.0.0";
    expect(() => portOf(exposed)).toThrow("127.0.0.1");

    const foreign = resources("foreign-volume");
    foreign.mount.Name = "foreign";
    expect(() => portOf(foreign)).toThrow("expected database volume");
  });

  it("reads its options and refuses what it does not know", () => {
    expect(parseArguments([])).toEqual({ destroy: false, help: false, recreate: false });
    expect(parseArguments(["--recreate"])).toEqual({ destroy: false, help: false, recreate: true });
    expect(parseArguments(["--destroy"])).toEqual({ destroy: true, help: false, recreate: false });
    expect(() => parseArguments(["--recreate", "--destroy"])).toThrow("either");
    expect(() => parseArguments(["--force"])).toThrow("Unknown option");
  });

  it("answers with a local address", () => {
    expect(buildDatabaseUrl(24_321)).toBe(`postgresql://postgres:postgres@127.0.0.1:24321/${databaseName}`);
  });
});
