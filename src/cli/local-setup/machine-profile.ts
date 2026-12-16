/**
 * Read what the machine offers a local model: its GPU and that GPU's memory, system memory, and the
 * disk available where Ollama keeps models.
 */

import path from "node:path";

import {
  BYTES_PER_GB,
  MIB_PER_GB,
  NVIDIA_SMI_EXECUTABLE,
  NVIDIA_SMI_QUERY_ARGS,
  OLLAMA_MODELS_ENV_VAR,
  OLLAMA_MODEL_STORE_SEGMENTS,
  OLLAMA_QUICK_CALL_TIMEOUT_MS,
} from "./local-setup-constants.js";
import {
  GpuVendor,
  type ILocalSetupDependencies,
  type ILocalSetupHostFacts,
  type IMachineProfile,
  type INvidiaGpu,
} from "./local-setup-types.js";

/**
 * Read nvidia-smi's CSV, keeping the GPU with the most memory.
 * @param nvidiaSmiOutput - `name, memory MiB` lines.
 * @returns The largest GPU, or undefined when no line parses.
 *
 * Output shape: `{ name: "NVIDIA GeForce RTX 5090", memoryGb: 32 }`
 */
export function parseNvidiaSmiOutput(nvidiaSmiOutput: string): INvidiaGpu | undefined {
  const gpus = nvidiaSmiOutput
    .split(/\r?\n/)
    .map((csvLine) => csvLine.split(","))
    .filter((csvFields) => csvFields.length >= 2)
    .map((csvFields) => ({
      name: csvFields.slice(0, -1).join(",").trim(),
      memoryMib: Number(csvFields[csvFields.length - 1].trim()),
    }))
    .filter((gpu) => gpu.name.length > 0 && Number.isFinite(gpu.memoryMib) && gpu.memoryMib > 0);
  if (gpus.length === 0) {
    return undefined;
  }
  const largestGpu = gpus.reduce((largest, gpu) => (gpu.memoryMib > largest.memoryMib ? gpu : largest));
  // A 24 GB card reports 24564 MiB, just under 24 GiB, so round instead of flooring.
  return { name: largestGpu.name, memoryGb: Math.round(largestGpu.memoryMib / MIB_PER_GB) };
}

/**
 * Where Ollama keeps pulled models on this machine.
 * @param hostFacts - Home directory and environment.
 */
export function resolveModelStoreDirectory(hostFacts: ILocalSetupHostFacts): string {
  const movedStore = hostFacts.env[OLLAMA_MODELS_ENV_VAR]?.trim();
  return movedStore || path.join(hostFacts.homeDirectory, ...OLLAMA_MODEL_STORE_SEGMENTS);
}

/**
 * Whether the machine is Apple Silicon, whose GPU shares the system's unified memory.
 * @param hostFacts - Platform and architecture.
 */
export function isAppleSilicon(hostFacts: ILocalSetupHostFacts): boolean {
  return hostFacts.platform === "darwin" && hostFacts.architecture === "arm64";
}

async function readNvidiaGpu(dependencies: ILocalSetupDependencies): Promise<INvidiaGpu | undefined> {
  const nvidiaSmi = await dependencies.runCommand({
    command: NVIDIA_SMI_EXECUTABLE,
    args: NVIDIA_SMI_QUERY_ARGS,
    timeoutMs: OLLAMA_QUICK_CALL_TIMEOUT_MS,
  });
  return nvidiaSmi.exitCode === 0 ? parseNvidiaSmiOutput(nvidiaSmi.stdout) : undefined;
}

/**
 * Read the machine. Apple Silicon is judged from the platform alone; any other machine asks nvidia-smi.
 * @param dependencies - Process runner, host facts and disk reader.
 */
export async function readMachineProfile(dependencies: ILocalSetupDependencies): Promise<IMachineProfile> {
  const hostFacts = dependencies.hostFacts;
  const systemMemoryGb = Math.round(hostFacts.totalMemoryBytes / BYTES_PER_GB);
  const modelStoreDirectory = resolveModelStoreDirectory(hostFacts);
  const freeDiskBytes = await dependencies.readFreeDiskBytes(modelStoreDirectory);
  const machineBasics = {
    platform: hostFacts.platform,
    architecture: hostFacts.architecture,
    systemMemoryGb: systemMemoryGb,
    freeDiskGb: freeDiskBytes === undefined ? undefined : Math.floor(freeDiskBytes / BYTES_PER_GB),
    modelStoreDirectory: modelStoreDirectory,
  };

  if (isAppleSilicon(hostFacts)) {
    return { ...machineBasics, gpuVendor: GpuVendor.AppleSilicon, gpuName: "Apple Silicon", gpuMemoryGb: systemMemoryGb };
  }

  const nvidiaGpu = await readNvidiaGpu(dependencies);
  if (nvidiaGpu) {
    return { ...machineBasics, gpuVendor: GpuVendor.Nvidia, gpuName: nvidiaGpu.name, gpuMemoryGb: nvidiaGpu.memoryGb };
  }
  return { ...machineBasics, gpuVendor: GpuVendor.None, gpuMemoryGb: 0 };
}

/**
 * The machine in one line.
 * @param machine - What was read.
 *
 * Output shape: `NVIDIA GeForce RTX 5090 (32 GB); 64 GB memory; 812 GB available for models`
 */
export function describeMachine(machine: IMachineProfile): string {
  const gpuPart = machine.gpuVendor === GpuVendor.None
    ? "no NVIDIA GPU or Apple Silicon found"
    : machine.gpuVendor === GpuVendor.AppleSilicon
      ? `Apple Silicon (${machine.gpuMemoryGb} GB unified memory)`
      : `${machine.gpuName} (${machine.gpuMemoryGb} GB)`;
  const diskPart = machine.freeDiskGb === undefined ? "available disk unknown" : `${machine.freeDiskGb} GB available for models`;
  return `${gpuPart}; ${machine.systemMemoryGb} GB memory; ${diskPart}`;
}
