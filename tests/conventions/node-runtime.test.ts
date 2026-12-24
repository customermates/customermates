import { setTimeout } from "node:timers/promises";
import { TransformStream } from "node:stream/web";

import { describe, expect, it } from "vitest";

import { readSourceText } from "./walk";

describe("Node runtime contract", () => {
  it("uses the Node 24 line in CI and Docker too", () => {
    expect(readSourceText("Dockerfile")).toMatch(/^FROM node:24-bookworm-slim AS base/m);
    expect(readSourceText(".github/workflows/test.yml")).toMatch(/node-version: 24/);
    expect(readSourceText(".github/workflows/page-shipping-e2e.yml")).toMatch(/node-version: 24/);
  });

  it("applies the committed dependency patches when the Docker image installs dependencies", () => {
    const { scripts } = JSON.parse(readSourceText("package.json"));
    const dockerfile = readSourceText("Dockerfile");
    const depsStage = dockerfile.slice(dockerfile.indexOf(" AS deps"), dockerfile.indexOf(" AS builder"));

    expect(scripts.postinstall).toContain("patch-package --error-on-fail");
    expect(depsStage).toContain("COPY patches ./patches");
    expect(depsStage.indexOf("COPY patches ./patches")).toBeLessThan(depsStage.indexOf("RUN yarn install"));
  });

  it("does not leak Node's internal transformAlgorithm TypeError during a cancel/write race", async () => {
    const stream = new TransformStream({
      transform(chunk, controller) {
        controller.enqueue(chunk);
      },
    });

    await setTimeout(10);

    const reader = stream.readable.getReader();
    const writer = stream.writable.getWriter();
    const results = await Promise.allSettled([
      reader.read(),
      reader.cancel(new Error("client disconnected")),
      writer.write("late-write"),
    ]);

    const internalFailures = results.filter(
      (result) =>
        result.status === "rejected" &&
        result.reason instanceof TypeError &&
        result.reason.message.includes("transformAlgorithm is not a function"),
    );

    expect(internalFailures).toEqual([]);
  });
});
