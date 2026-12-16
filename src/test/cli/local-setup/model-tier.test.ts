import { describe, expect, it } from "vitest";

import { MODEL_TIERS } from "../../../cli/local-setup/local-setup-constants.js";
import { GpuVendor, ModelMeasurement } from "../../../cli/local-setup/local-setup-types.js";
import { parseNvidiaSmiOutput, readMachineProfile, resolveModelStoreDirectory } from "../../../cli/local-setup/machine-profile.js";
import { buildDerivedModelTag, chooseModel } from "../../../cli/local-setup/model-tier.js";
import { commandLines, createFakeMachine } from "./support/fake-local-setup-machine.js";

describe("machine profile", () => {
  it("keeps the GPU with the most memory and rounds a 24 GB card's MiB up to 24", () => {
    expect(parseNvidiaSmiOutput("NVIDIA GeForce RTX 3060, 12288\nNVIDIA GeForce RTX 4090, 24564\n")).toEqual({
      name: "NVIDIA GeForce RTX 4090",
      memoryGb: 24,
    });
  });

  it("reads nothing from output that is not nvidia-smi's CSV", () => {
    expect(parseNvidiaSmiOutput("")).toBeUndefined();
    expect(parseNvidiaSmiOutput("NVIDIA-SMI has failed because it couldn't communicate with the NVIDIA driver.")).toBeUndefined();
  });

  it("reads an NVIDIA machine's GPU, memory and available disk", async () => {
    const machine = await readMachineProfile(createFakeMachine({ totalMemoryGb: 64, freeDiskGb: 812 }).dependencies);

    expect(machine).toMatchObject({
      gpuVendor: GpuVendor.Nvidia,
      gpuName: "NVIDIA GeForce RTX 5090",
      gpuMemoryGb: 32,
      systemMemoryGb: 64,
      freeDiskGb: 812,
    });
  });

  it("reads Apple Silicon's unified memory without asking nvidia-smi", async () => {
    const fakeMachine = createFakeMachine({ platform: "darwin", architecture: "arm64", totalMemoryGb: 64 });

    const machine = await readMachineProfile(fakeMachine.dependencies);

    expect(machine).toMatchObject({ gpuVendor: GpuVendor.AppleSilicon, gpuMemoryGb: 64 });
    expect(commandLines(fakeMachine)).toEqual([]);
  });

  it("reads a machine without nvidia-smi as having no covered GPU", async () => {
    const machine = await readMachineProfile(createFakeMachine({ nvidiaSmiOutput: undefined }).dependencies);

    expect(machine).toMatchObject({ gpuVendor: GpuVendor.None, gpuMemoryGb: 0 });
  });

  it("follows OLLAMA_MODELS to the model store", () => {
    const hostFacts = { platform: "linux" as const, architecture: "x64", totalMemoryBytes: 0, homeDirectory: "/home/me", env: {} };

    expect(resolveModelStoreDirectory({ ...hostFacts, env: { OLLAMA_MODELS: "/data/models" } })).toBe("/data/models");
    expect(resolveModelStoreDirectory(hostFacts)).toMatch(/\.ollama[\\/]models$/);
  });
});

describe("model tiers", () => {
  const baseMachine = {
    platform: "win32" as NodeJS.Platform,
    architecture: "x64",
    systemMemoryGb: 64,
    freeDiskGb: 500,
    modelStoreDirectory: "/models",
  };

  it("gives an NVIDIA GPU with 24 GB or more the measured model", () => {
    for (const gpuMemoryGb of [24, 32, 48]) {
      const choice = chooseModel({ ...baseMachine, gpuVendor: GpuVendor.Nvidia, gpuName: "RTX", gpuMemoryGb: gpuMemoryGb });

      expect(choice).toMatchObject({ model: "qwen3.8:27b", measurement: ModelMeasurement.Measured, sizeOnDiskGb: 17 });
      expect(choice.reason).toContain("27 of 47 passed against Opus 5.5's 33, 14.1 s a step");
    }
  });

  it("gives Apple Silicon with 64 GB or more the same model, labelled not measured with its estimate", () => {
    const choice = chooseModel({ ...baseMachine, platform: "darwin", gpuVendor: GpuVendor.AppleSilicon, gpuMemoryGb: 64 });

    expect(choice).toMatchObject({ model: "qwen3.8:27b", measurement: ModelMeasurement.NotMeasured });
    expect(choice.reason).toContain("Not measured");
    expect(choice.reason).toContain("about 50 s a step");
  });

  it.each([
    { gpuVendor: GpuVendor.Nvidia, gpuMemoryGb: 16 },
    { gpuVendor: GpuVendor.AppleSilicon, gpuMemoryGb: 36 },
    { gpuVendor: GpuVendor.None, gpuMemoryGb: 0 },
  ])("gives no default to $gpuVendor with $gpuMemoryGb GB, naming --model and --base-url", (machineGpu) => {
    const choice = chooseModel({ ...baseMachine, ...machineGpu });

    expect(choice.model).toBeUndefined();
    expect(choice.reason).toContain("No measured model fits this machine");
    expect(choice.reason).toContain("--model <tag>");
    expect(choice.reason).toContain("--base-url <url>");
  });

  it("runs a named model on any machine, labelled not measured", () => {
    const choice = chooseModel({ ...baseMachine, gpuVendor: GpuVendor.None, gpuMemoryGb: 0 }, " qwen3:8b ");

    expect(choice).toMatchObject({ model: "qwen3:8b", measurement: ModelMeasurement.NotMeasured, sizeOnDiskGb: undefined });
    expect(choice.reason).toContain("not measured by Muggle");
  });

  it("keeps the measured label when the named model is the one this machine's tier gives", () => {
    const choice = chooseModel({ ...baseMachine, gpuVendor: GpuVendor.Nvidia, gpuMemoryGb: 32 }, "qwen3.8:27b");

    expect(choice.measurement).toBe(ModelMeasurement.Measured);
  });

  it("labels the measured model not measured on a machine below its tier", () => {
    const choice = chooseModel({ ...baseMachine, gpuVendor: GpuVendor.Nvidia, gpuMemoryGb: 12 }, "qwen3.8:27b");

    expect(choice.measurement).toBe(ModelMeasurement.NotMeasured);
  });

  it("leaves Qwen 4 out of the table", () => {
    expect(MODEL_TIERS.map((tier) => tier.model).join(" ")).not.toMatch(/qwen4/i);
  });

  it("derives the tag Muggle creates from the model name", () => {
    expect(buildDerivedModelTag("qwen3.8:27b")).toBe("muggle-qwen3.8-27b");
    expect(buildDerivedModelTag("llava")).toBe("muggle-llava");
  });
});
