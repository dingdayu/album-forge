import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import type { ReactNode } from 'react';

import { getServerI18n } from '@/lib/i18n/server';

interface PhasePlaceholderProps {
  phase: number;
  title: string;
  description: string;
  icon: ReactNode;
  capabilities: string[];
  children?: ReactNode;
}

export async function PhasePlaceholder({
  phase,
  title,
  description,
  icon,
  capabilities,
  children,
}: PhasePlaceholderProps) {
  const { t } = await getServerI18n();

  return (
    <VStack gap={5}>
      <Card variant="muted" padding={8}>
        <EmptyState
          title={title}
          description={description}
          icon={icon}
          headingLevel={2}
          actions={
            <Button
              label={t('phase.back')}
              href="/"
              variant="secondary"
              endContent={<Icon icon="chevronRight" />}
            />
          }
        />
      </Card>

      {children}

      <Card padding={6}>
        <VStack gap={4}>
          <VStack gap={1}>
            <Text type="label" color="accent">
              {t('common.phase', { phase })}
            </Text>
            <Heading level={2}>{t('phase.planned')}</Heading>
            <Text type="supporting" color="secondary">
              {t('phase.description')}
            </Text>
          </VStack>
          <List hasDividers density="compact">
            {capabilities.map((capability) => (
              <ListItem
                key={capability}
                label={capability}
                startContent={<Icon icon="chevronRight" color="accent" />}
              />
            ))}
          </List>
        </VStack>
      </Card>
    </VStack>
  );
}
