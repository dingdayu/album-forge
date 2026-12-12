import 'server-only';

import { Mastra } from '@mastra/core/mastra';

import { PHOTO_ANALYST_ID, createPhotoAnalystAgent } from '@/mastra/agents/photo-analyst';

let mastra: Mastra | undefined;

/**
 * Lazily-created Mastra runtime. Keeping creation lazy means the app boots and
 * builds without AI credentials; the first AI action pays the initialization
 * cost. Agents use AI SDK models through the OpenAI-compatible provider.
 */
export function getMastra(): Mastra {
  if (!mastra) {
    mastra = new Mastra({
      agents: {
        [PHOTO_ANALYST_ID]: createPhotoAnalystAgent(),
      },
    });
  }
  return mastra;
}

export function resetMastra(): void {
  mastra = undefined;
}

export const MASTRA_AGENT_IDS = [PHOTO_ANALYST_ID] as const;
