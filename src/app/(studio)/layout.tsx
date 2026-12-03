import { AppShell } from '@astryxdesign/core/AppShell';
import type { ReactNode } from 'react';

import { SidebarNav } from '@/components/sidebar-nav';

export default function StudioLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell sideNav={<SidebarNav />} height="fill" contentPadding={0} variant="surface">
      {children}
    </AppShell>
  );
}
