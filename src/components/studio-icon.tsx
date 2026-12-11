'use client';

import { Icon } from '@astryxdesign/core/Icon';
import {
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignHorizontalJustifyStart,
  AlignHorizontalSpaceAround,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  AlignVerticalSpaceAround,
  ArrowRight,
  BookImage,
  Check,
  ChevronLeft,
  Clapperboard,
  ChevronRight,
  Crop,
  Database,
  Eye,
  Frame,
  FolderOpen,
  Grid3x3,
  HardDrive,
  Images,
  Languages,
  Layers3,
  LayoutDashboard,
  Lock,
  LockOpen,
  LayoutTemplate,
  Monitor,
  Moon,
  Plus,
  Printer,
  Redo2,
  Search,
  Server,
  Settings2,
  Sparkles,
  Sun,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { ComponentProps } from 'react';

const ICONS = {
  alignBottom: AlignVerticalJustifyEnd,
  alignCenterX: AlignHorizontalJustifyCenter,
  alignCenterY: AlignVerticalJustifyCenter,
  alignLeft: AlignHorizontalJustifyStart,
  alignRight: AlignHorizontalJustifyEnd,
  alignTop: AlignVerticalJustifyStart,
  arrowRight: ArrowRight,
  album: BookImage,
  check: Check,
  chevronLeft: ChevronLeft,
  video: Clapperboard,
  chevronRight: ChevronRight,
  crop: Crop,
  database: Database,
  distributeX: AlignHorizontalSpaceAround,
  distributeY: AlignVerticalSpaceAround,
  dashboard: LayoutDashboard,
  eye: Eye,
  folder: FolderOpen,
  frame: Frame,
  grid: Grid3x3,
  images: Images,
  languages: Languages,
  layers: Layers3,
  lock: Lock,
  monitor: Monitor,
  moon: Moon,
  plus: Plus,
  printer: Printer,
  redo: Redo2,
  search: Search,
  server: Server,
  settings: Settings2,
  sparkles: Sparkles,
  storage: HardDrive,
  trash: Trash2,
  sun: Sun,
  template: LayoutTemplate,
  undo: Undo2,
  unlock: LockOpen,
} as const;

export type StudioIconName = keyof typeof ICONS;

type StudioIconProps = Omit<ComponentProps<typeof Icon>, 'icon'> & {
  name: StudioIconName;
};

/**
 * Client-side icon registry. Server Components pass a serializable name instead
 * of a component function, which React cannot serialize across the boundary.
 */
export function StudioIcon({ name, ...props }: StudioIconProps) {
  return <Icon icon={ICONS[name]} {...props} />;
}
