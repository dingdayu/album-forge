import { Badge } from '@astryxdesign/core/Badge';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import type { ReactNode } from 'react';

interface PageHeaderProps {
  title: string;
  description?: string;
  eyebrow?: string;
  phase?: string;
  actions?: ReactNode;
  type?: 'display-1' | 'display-2' | 'display-3';
}

export function PageHeader({
  title,
  description,
  eyebrow,
  phase,
  actions,
  type = 'display-3',
}: PageHeaderProps) {
  return (
    <VStack gap={3}>
      {(eyebrow || phase) && (
        <HStack gap={2} vAlign="center" wrap="wrap">
          {eyebrow && (
            <Text type="label" color="accent">
              {eyebrow}
            </Text>
          )}
          {phase && <Badge variant="warning" label={phase} />}
        </HStack>
      )}
      <Heading level={1} type={type} textWrap="balance">
        {title}
      </Heading>
      {description && (
        <Text type="large" color="secondary" as="p" textWrap="pretty" maxLines={4}>
          {description}
        </Text>
      )}
      {actions && (
        <HStack gap={2} wrap="wrap" paddingBlockStart={1}>
          {actions}
        </HStack>
      )}
    </VStack>
  );
}
