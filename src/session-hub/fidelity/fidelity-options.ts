import { CarryOverItem, FidelityLevel, OmittedKind, type FidelityInput, type FidelityOption, type HarnessKind } from "../types.js";

// Losses that make a rebuilt conversation misleading rather than merely plainer, so Briefed is recommended instead.
const REBUILD_BLOCKING_KINDS: OmittedKind[] = [OmittedKind.SubAgentRun, OmittedKind.Attachment, OmittedKind.Image];

const OMITTED_ITEM_BY_KIND: Partial<Record<OmittedKind, CarryOverItem>> = {
  [OmittedKind.Reasoning]: CarryOverItem.Reasoning,
  [OmittedKind.SubAgentRun]: CarryOverItem.SubAgentRuns,
  [OmittedKind.Attachment]: CarryOverItem.Attachments,
  [OmittedKind.Image]: CarryOverItem.Images,
  [OmittedKind.AbandonedBranch]: CarryOverItem.AbandonedBranches,
};

function omittedItems(input: FidelityInput): CarryOverItem[] {
  return Object.values(OmittedKind)
    .filter((kind) => input.omitted[kind] > 0)
    .map((kind) => OMITTED_ITEM_BY_KIND[kind])
    .filter((item): item is CarryOverItem => item !== undefined);
}

function convertedOption(level: FidelityLevel, input: FidelityInput, isRecommended: boolean): FidelityOption {
  const carried = level === FidelityLevel.Briefed ? [CarryOverItem.TranscriptReference] : [CarryOverItem.Turns];
  const lost = level === FidelityLevel.Briefed ? [CarryOverItem.Turns] : [];
  if (input.toolCallCount > 0) {
    carried.push(CarryOverItem.ToolCallsAsText);
    lost.push(CarryOverItem.NativeToolCalls);
  }
  return { level: level, isRecommended: isRecommended, carried: carried, lost: [...lost, ...omittedItems(input), CarryOverItem.WorkingFiles] };
}

/**
 * The fidelity levels a session can be reactivated at on a destination harness, best first. Same harness: Full, when
 * the native lines are in the archive. Another harness: Rebuilt, recommended unless the session ran sub-agents or held
 * attachments or images. Briefed is always offered. Working files are never carried.
 */
export function fidelityOptionsFor(input: FidelityInput, destinationHarness: HarnessKind): FidelityOption[] {
  const options: FidelityOption[] = [];
  if (destinationHarness === input.harness) {
    if (input.hasNativeLines) {
      // The native lines hold every record the source file held, so what other levels lose rides along.
      const carried = [CarryOverItem.Turns, CarryOverItem.NativeToolCalls, ...omittedItems(input)];
      options.push({ level: FidelityLevel.Full, isRecommended: true, carried: carried, lost: [CarryOverItem.WorkingFiles] });
    }
  } else {
    const isRebuildFaithful = REBUILD_BLOCKING_KINDS.every((kind) => input.omitted[kind] === 0);
    options.push(convertedOption(FidelityLevel.Rebuilt, input, isRebuildFaithful));
  }
  const hasRecommendation = options.some((option) => option.isRecommended);
  options.push(convertedOption(FidelityLevel.Briefed, input, !hasRecommendation));
  return options;
}
