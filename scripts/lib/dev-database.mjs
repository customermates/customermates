import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { createServer } from "node:net";
import { basename } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { DEV_DATABASE } from "./dev-database.config.mjs";

const { product, databaseName, labelPrefix, major, image } = DEV_DATABASE;

const USER = "postgres";
const PASSWORD = "postgres";
const DATA_DIRECTORY = "/var/lib/postgresql/data";
const PORT_MIN = 20_000;
const PORT_SPAN = 19_997;
const LABEL_SCHEMA = "1";
const ANSWER_ATTEMPTS = 60;
const ENVIRONMENT = [`POSTGRES_DB=${databaseName}`, `POSTGRES_PASSWORD=${PASSWORD}`, `POSTGRES_USER=${USER}`];

export const LABELS = {
  owner: `${labelPrefix}.dev-database`,
  worktree: `${labelPrefix}.worktree-id`,
  major: `${labelPrefix}.postgres-major`,
  port: `${labelPrefix}.host-port`,
  schema: `${labelPrefix}.provisioner-schema`,
  invocation: `${labelPrefix}.provisioner-invocation`,
};

let dockerEndpoint = null;

function fail(message) {
  throw new Error(message);
}

export function parseArguments(given) {
  const known = ["--destroy", "--help", "--recreate"];
  const unknown = given.filter((argument) => !known.includes(argument));
  if (unknown.length > 0) fail(`Unknown option: ${unknown.join(", ")}`);
  const [destroy, help, recreate] = known.map((argument) => given.includes(argument));
  if (destroy && recreate) fail("Use either --destroy or --recreate, not both.");
  return { destroy, help, recreate };
}

export function deriveWorktreeIdentity(directory) {
  const root = realpathSync(directory);
  const hash = createHash("sha256").update(root).digest("hex");
  const name = basename(root)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .replace(new RegExp(`^${product}-`), "");
  const slug = name.slice(0, 32).replace(/-+$/, "") || "worktree";
  const prefix = `${product}-${slug}-${hash}`;
  return { containerName: `${prefix}-db`, volumeName: `${prefix}-postgres-${major}`, hash, root };
}

export function candidatePorts(hash, count = PORT_SPAN) {
  const offset = Number.parseInt(hash.slice(0, 8), 16) % PORT_SPAN;
  const step = 1 + (Number.parseInt(hash.slice(8, 16), 16) % (PORT_SPAN - 1));
  const portAt = (_, index) => PORT_MIN + ((offset + index * step) % PORT_SPAN);
  return Array.from({ length: Math.min(count, PORT_SPAN) }, portAt);
}

export function buildDatabaseUrl(port) {
  return `postgresql://${USER}:${PASSWORD}@127.0.0.1:${port}/${databaseName}`;
}

export function assertLocalDockerEndpoint(endpoint) {
  if (!endpoint.startsWith("unix:///"))
    fail(`Refusing Docker endpoint ${endpoint || "<empty>"}; development databases may only use a local Unix socket.`);
}

export function dockerCommandArguments(given, endpoint) {
  return endpoint ? ["--host", endpoint, ...given] : given;
}

const outputOf = (result) => (result.stderr || result.stdout || `Docker exited with status ${result.status}`).trim();

function docker(given, { allowFailure = false } = {}) {
  const result = spawnSync("docker", dockerCommandArguments(given, dockerEndpoint), { encoding: "utf8" });
  if (result.error) fail(`Could not run Docker: ${result.error.message}`);
  if (result.status !== 0 && !allowFailure) fail(outputOf(result));
  return result;
}

const linesOf = (result) => result.stdout.trim().split("\n").filter(Boolean);

function useLocalDocker() {
  dockerEndpoint = null;
  const context = process.env.DOCKER_CONTEXT?.trim();
  const host = context ? "" : process.env.DOCKER_HOST?.trim();
  const inspected = ["context", "inspect", ...(context ? [context] : []), "--format", "{{.Endpoints.docker.Host}}"];
  const endpoint = host || docker(inspected).stdout.trim();
  assertLocalDockerEndpoint(endpoint);
  dockerEndpoint = endpoint;
}

function inspect(kind, name) {
  const result = docker([kind, "inspect", name], { allowFailure: true });
  if (result.status !== 0) {
    if (/no such (container|object|volume)/i.test(result.stderr)) return null;
    fail(outputOf(result));
  }
  const values = JSON.parse(result.stdout);
  if (!Array.isArray(values) || values.length !== 1)
    fail(`Docker returned an invalid inspection for ${kind} ${name}.`);
  return values[0];
}

export function assertOwnedLabels(labels, worktree, resource) {
  if (labels?.[LABELS.owner] !== "true" || labels?.[LABELS.worktree] !== worktree)
    fail(`Refusing to modify ${resource}; it is not owned by this worktree.`);
}

function assertOwnVolume(volume, identity) {
  assertOwnedLabels(volume.Labels, identity.hash, `volume ${identity.volumeName}`);
}

function assertOwnContainer(container, identity) {
  assertOwnedLabels(container.Config?.Labels, identity.hash, `container ${identity.containerName}`);
  const ownVolume = container.Mounts?.some(
    ({ Type, Destination, Name }) =>
      Type === "volume" && Destination === DATA_DIRECTORY && Name === identity.volumeName,
  );
  if (!ownVolume)
    fail(`Refusing container ${identity.containerName}; it does not mount the worktree's expected database volume.`);
}

function portFrom(text, message) {
  const port = Number.parseInt(text ?? "", 10);
  return Number.isInteger(port) && port > 0 && port <= 65_535 ? port : fail(message);
}

export function containerPort(container) {
  const published = container.HostConfig?.PortBindings ?? {};
  const used = Object.values(published).filter((bindings) => Array.isArray(bindings) && bindings.length > 0);
  if (used.length !== 1) fail(`Refusing container ${container.Name}; it has unexpected published ports.`);
  const [binding, ...further] = published["5432/tcp"] ?? [];
  if (binding?.HostIp !== "127.0.0.1" || further.length > 0)
    fail(`Refusing container ${container.Name}; PostgreSQL is not bound exclusively to 127.0.0.1.`);
  return portFrom(binding.HostPort, `Container ${container.Name} has an invalid host port.`);
}

export function validateCurrentConfiguration(container, volume, identity) {
  assertOwnContainer(container, identity);
  assertOwnVolume(volume, identity);
  const port = containerPort(container);
  const expected = { [LABELS.major]: String(major), [LABELS.port]: String(port), [LABELS.schema]: LABEL_SCHEMA };
  for (const [label, value] of Object.entries(expected))
    if (container.Config?.Labels?.[label] !== value || volume.Labels?.[label] !== value)
      fail("The database of this worktree was made with other settings. Run yarn db:provision --recreate.");
  if (container.Config?.Image !== image)
    fail(`Container ${identity.containerName} does not use ${image}. Run yarn db:provision --recreate.`);
  const environment = new Set(container.Config?.Env ?? []);
  if (ENVIRONMENT.some((value) => !environment.has(value)))
    fail(`Container ${identity.containerName} has unexpected PostgreSQL settings. Run yarn db:provision --recreate.`);
  return port;
}

function volumePort(volume, identity) {
  assertOwnVolume(volume, identity);
  if (volume.Labels?.[LABELS.major] !== String(major) || volume.Labels?.[LABELS.schema] !== LABEL_SCHEMA)
    fail(`Volume ${identity.volumeName} is from another PostgreSQL major. Run yarn db:provision --recreate.`);
  return portFrom(volume.Labels?.[LABELS.port], `Volume ${identity.volumeName} has no valid host-port label.`);
}

function labelArguments(identity, port, invocation) {
  const labels = {
    [LABELS.major]: String(major),
    [LABELS.owner]: "true",
    [LABELS.port]: String(port),
    [LABELS.schema]: LABEL_SCHEMA,
    [LABELS.worktree]: identity.hash,
    ...(invocation ? { [LABELS.invocation]: invocation } : {}),
  };
  return Object.entries(labels).flatMap(([name, value]) => ["--label", `${name}=${value}`]);
}

function removeOwn(container, volume, identity) {
  if (container) {
    assertOwnContainer(container, identity);
    docker(["container", "rm", "--force", identity.containerName]);
  }
  if (volume) {
    assertOwnVolume(volume, identity);
    docker(["volume", "rm", identity.volumeName]);
  }
}

function createVolume(identity, port) {
  docker(["volume", "create", ...labelArguments(identity, port), identity.volumeName]);
  const volume = inspect("volume", identity.volumeName);
  if (!volume) fail(`Docker did not create volume ${identity.volumeName}.`);
  assertOwnVolume(volume, identity);
}

function runContainer(identity, port, invocation) {
  const options = {
    "--name": identity.containerName,
    "--publish": `127.0.0.1:${port}:5432`,
    "--mount": `type=volume,source=${identity.volumeName},target=${DATA_DIRECTORY}`,
    "--health-cmd": `pg_isready -U ${USER} -d ${databaseName}`,
    "--health-interval": "1s",
    "--health-timeout": "5s",
    "--health-retries": "30",
  };
  return docker(
    [
      "run",
      "--detach",
      ...labelArguments(identity, port, invocation),
      ...ENVIRONMENT.flatMap((value) => ["--env", value]),
      ...Object.entries(options).flat(),
      image,
    ],
    { allowFailure: true },
  );
}

function isPortAvailable(port) {
  return new Promise((answer) => {
    const server = createServer();
    server.unref();
    server.once("error", () => answer(false));
    server.listen({ exclusive: true, host: "127.0.0.1", port }, () => server.close(() => answer(true)));
  });
}

function reservedPorts(identity) {
  const ports = new Set();
  for (const id of linesOf(docker(["container", "ls", "--all", "--quiet"])))
    for (const bindings of Object.values(inspect("container", id)?.HostConfig?.PortBindings ?? {}))
      for (const { HostPort } of bindings ?? []) ports.add(Number.parseInt(HostPort, 10));
  for (const name of linesOf(docker(["volume", "ls", "--quiet", "--filter", `label=${LABELS.owner}=true`])))
    if (name !== identity.volumeName)
      ports.add(Number.parseInt(inspect("volume", name)?.Labels?.[LABELS.port] ?? "", 10));
  return ports;
}

async function waitUntilHealthy(identity) {
  for (let attempt = 0; attempt < ANSWER_ATTEMPTS; attempt += 1) {
    const state = inspect("container", identity.containerName)?.State;
    if (state?.Health?.Status === "healthy") return;
    if (state?.Health?.Status === "unhealthy" || state?.Status === "exited") break;
    await delay(1_000);
  }
  const logs = docker(["container", "logs", "--tail", "30", identity.containerName], { allowFailure: true });
  fail(`PostgreSQL did not become healthy.\n${outputOf(logs)}`);
}

export function createdByInvocation(container, invocation) {
  return container?.Config?.Labels?.[LABELS.invocation] === invocation;
}

const isPortConflict = (result) =>
  /address already in use|bind.+failed|port is already allocated/i.test(`${result.stderr}\n${result.stdout}`);

async function joinContainer(container, volume, identity) {
  if (!volume) fail(`Container ${identity.containerName} is missing its owned volume; refusing to continue.`);
  const port = validateCurrentConfiguration(container, volume, identity);
  if (!container.State?.Running) docker(["container", "start", identity.containerName]);
  await waitUntilHealthy(identity);
  return port;
}

async function startOrJoinContainer(identity, port) {
  const invocation = randomUUID();
  const result = runContainer(identity, port, invocation);
  if (result.status === 0) {
    await waitUntilHealthy(identity);
    return port;
  }
  const present = inspect("container", identity.containerName);
  if (present && !createdByInvocation(present, invocation))
    return joinContainer(present, inspect("volume", identity.volumeName), identity);
  if (present) {
    assertOwnContainer(present, identity);
    docker(["container", "rm", "--force", identity.containerName]);
  }
  if (isPortConflict(result))
    fail(
      `Host port ${port} became busy while Docker started. The volume was kept; free the port or run ` +
        `yarn db:provision --recreate.\n${outputOf(result)}`,
    );
  fail(outputOf(result));
}

async function createDatabase(volume, identity) {
  const reserved = reservedPorts(identity);
  const isFree = async (port) => !reserved.has(port) && (await isPortAvailable(port));

  if (volume) {
    const port = volumePort(volume, identity);
    if (await isFree(port)) return startOrJoinContainer(identity, port);
    const present = inspect("container", identity.containerName);
    if (present) return joinContainer(present, volume, identity);
    fail(`Host port ${port} belongs to this worktree's volume but is busy. Free it and run the command again.`);
  }

  for (const port of candidatePorts(identity.hash)) {
    if (!(await isFree(port))) continue;
    createVolume(identity, port);
    return startOrJoinContainer(identity, port);
  }
  fail(`No free loopback port was available in ${PORT_MIN}-${PORT_MIN + PORT_SPAN - 1}.`);
}

function ownResources(root) {
  useLocalDocker();
  const identity = deriveWorktreeIdentity(root);
  const container = inspect("container", identity.containerName);
  const volume = inspect("volume", identity.volumeName);
  if (container) assertOwnContainer(container, identity);
  if (volume) assertOwnVolume(volume, identity);
  return { identity, container, volume };
}

export function destroyDevDatabase(root) {
  const { identity, container, volume } = ownResources(root);
  removeOwn(container, volume, identity);
  return Boolean(container ?? volume);
}

export async function provideDevDatabase(root, { recreate = false } = {}) {
  if (recreate) destroyDevDatabase(root);
  const { identity, container, volume } = ownResources(root);
  const port = await (container ? joinContainer(container, volume, identity) : createDatabase(volume, identity));
  return { containerName: identity.containerName, volumeName: identity.volumeName, major, url: buildDatabaseUrl(port) };
}
