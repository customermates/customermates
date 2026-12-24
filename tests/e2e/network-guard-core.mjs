import http from "node:http";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import net from "node:net";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const WITHOUT_NETWORK = new Set(["data:", "blob:"]);
const PROTOCOLS = new Set(["http:", "https:", "postgres:", "postgresql:"]);

function reject(target) {
  throw new Error(`Local test transport blocked a non-loopback connection to ${target}`);
}

function checkHost(host) {
  if (!LOOPBACK.has(host ?? "localhost")) reject(host);
}

function checkUrl(input) {
  const url = new URL(input);
  if (WITHOUT_NETWORK.has(url.protocol)) return;
  if (!PROTOCOLS.has(url.protocol) || !LOOPBACK.has(url.hostname)) reject(url.host || url.protocol);
}

function guardFetch(providers) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = function (input, init) {
    for (const provider of providers) {
      const local = provider(input, init);
      if (local) return local;
    }
    checkUrl(typeof input === "string" || input instanceof URL ? input : input.url);
    return originalFetch.call(this, input, init);
  };
}

function guardSockets() {
  const connect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (...args) {
    const options = Array.isArray(args[0]) ? args[0][0] : args[0];
    if (options && typeof options === "object") {
      if (!options.path) checkHost(options.host ?? options.hostname);
    } else if (typeof options === "number") {
      if (typeof args[1] === "string") checkHost(args[1]);
    } else if (typeof options !== "string") reject("an unknown target");
    return connect.apply(this, args);
  };
}

function guardRequests() {
  for (const transport of [http, https]) {
    const request = transport.request;
    transport.request = function (...args) {
      const options = args[0];
      if (typeof options === "string" || options instanceof URL) checkUrl(options);
      else if (!options?.socketPath) checkHost(options?.hostname ?? options?.host);
      return request.apply(this, args);
    };
    transport.get = function (...args) {
      const result = transport.request(...args);
      result.end();
      return result;
    };
  }
}

export function installNetworkGuard({ flag, urls, databasePattern, providers }) {
  if (process.env[flag] !== "true") throw new Error(`The browser test transport needs ${flag}`);
  for (const name of urls) {
    if (!process.env[name]) throw new Error(`The browser test transport needs a local ${name}`);
    checkUrl(process.env[name]);
  }
  if (!databasePattern.test(new URL(process.env.DATABASE_URL).pathname))
    throw new Error("The browser test transport needs a database of its own");

  guardFetch(providers);
  guardSockets();
  guardRequests();
  syncBuiltinESMExports();
}
