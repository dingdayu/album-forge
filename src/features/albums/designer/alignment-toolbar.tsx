'use client';

import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';

import { useI18n } from '@/app/i18n-provider';
import { StudioIcon, type StudioIconName } from '@/components/studio-icon';
import type { AlbumPageDetail, FrameDetail } from '@/lib/albums/types';

export interface AlignmentToolbarProps {
  page: AlbumPageDetail;
  frame: FrameDetail | null;
  onAlignFrame: (axis: 'x' | 'y', mode: 'start' | 'center' | 'end') => void;
  onDistribute: (axis: 'x' | 'y') => void;
}

interface AlignButton {
  key: string;
  icon: StudioIconName;
  label: string;
  disabled: boolean;
  onClick: () => void;
}

export function AlignmentToolbar({
  page,
  frame,
  onAlignFrame,
  onDistribute,
}: AlignmentToolbarProps) {
  const { t } = useI18n();
  const hasFrame = frame !== null && !frame.locked;
  const canDistribute =
    page.frames.length >= 3 && page.frames.every((candidate) => !candidate.locked);

  const alignButtons: AlignButton[] = [
    {
      key: 'left',
      icon: 'alignLeft',
      label: t('designer.align.left'),
      disabled: !hasFrame,
      onClick: () => onAlignFrame('x', 'start'),
    },
    {
      key: 'centerX',
      icon: 'alignCenterX',
      label: t('designer.align.centerX'),
      disabled: !hasFrame,
      onClick: () => onAlignFrame('x', 'center'),
    },
    {
      key: 'right',
      icon: 'alignRight',
      label: t('designer.align.right'),
      disabled: !hasFrame,
      onClick: () => onAlignFrame('x', 'end'),
    },
    {
      key: 'top',
      icon: 'alignTop',
      label: t('designer.align.top'),
      disabled: !hasFrame,
      onClick: () => onAlignFrame('y', 'start'),
    },
    {
      key: 'centerY',
      icon: 'alignCenterY',
      label: t('designer.align.centerY'),
      disabled: !hasFrame,
      onClick: () => onAlignFrame('y', 'center'),
    },
    {
      key: 'bottom',
      icon: 'alignBottom',
      label: t('designer.align.bottom'),
      disabled: !hasFrame,
      onClick: () => onAlignFrame('y', 'end'),
    },
  ];

  return (
    <Card variant="muted" padding={1}>
      <HStack gap={1} vAlign="center" wrap="wrap">
        <Text type="label" color="accent">
          {t('designer.align.align')}
        </Text>
        {alignButtons.map((button) => (
          <Button
            key={button.key}
            label={button.label}
            variant="ghost"
            size="sm"
            isIconOnly
            tooltip={button.label}
            icon={<StudioIcon name={button.icon} />}
            isDisabled={button.disabled}
            onClick={button.onClick}
          />
        ))}
        <Text type="label" color="accent">
          {t('designer.align.distribute')}
        </Text>
        <Button
          label={t('designer.align.distributeX')}
          variant="ghost"
          size="sm"
          isIconOnly
          tooltip={t('designer.align.distributeX')}
          icon={<StudioIcon name="distributeX" />}
          isDisabled={!canDistribute}
          onClick={() => onDistribute('x')}
        />
        <Button
          label={t('designer.align.distributeY')}
          variant="ghost"
          size="sm"
          isIconOnly
          tooltip={t('designer.align.distributeY')}
          icon={<StudioIcon name="distributeY" />}
          isDisabled={!canDistribute}
          onClick={() => onDistribute('y')}
        />
      </HStack>
    </Card>
  );
}
