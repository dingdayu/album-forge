import { Divider } from '@astryxdesign/core/Divider';
import { Layout, LayoutContent } from '@astryxdesign/core/Layout';
import { VStack } from '@astryxdesign/core/VStack';

import { StudioContextBar } from '@/components/studio-context-bar';
import type { ReactNode } from 'react';

/** Centered, width-limited page body inside AppShell. */
export function PageFrame({ children }: { children: ReactNode }) {
  return (
    <Layout
      height="auto"
      contentWidth={1320}
      padding={6}
      content={
        <LayoutContent>
          <VStack gap={5}>
            <StudioContextBar />
            <Divider variant="subtle" />
            <VStack gap={6}>{children}</VStack>
          </VStack>
        </LayoutContent>
      }
    />
  );
}
