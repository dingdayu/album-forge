'use client';

import { Banner } from '@astryxdesign/core/Banner';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack } from '@astryxdesign/core/HStack';
import { List, ListItem } from '@astryxdesign/core/List';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { useEffect, useMemo, useState } from 'react';

import { useI18n } from '@/app/i18n-provider';
import { defaultEditRecipe, type EditRecipeV1 } from '@/lib/edit/recipe';

interface ProofReport {
  geometry: { aspectDelta: number };
  deltaE: { mean: number; p95: number; max: number };
  renderMs: number;
}

interface ProofState {
  url: string | null;
  width: number;
  height: number;
  report: ProofReport | null;
  error: string | null;
  isLoading: boolean;
}

const EMPTY_STATE: ProofState = {
  url: null,
  width: 0,
  height: 0,
  report: null,
  error: null,
  isLoading: false,
};

async function readError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: { message?: string } };
    return body.error?.message ?? `Proof failed with status ${response.status}`;
  } catch {
    return `Proof failed with status ${response.status}`;
  }
}

export function ProofDialog({
  isOpen,
  onOpenChange,
  assetId,
  assetName,
  recipe,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  assetId: string | null;
  assetName: string | null;
  recipe?: EditRecipeV1 | null;
}) {
  const { t } = useI18n();
  const [state, setState] = useState<ProofState>(EMPTY_STATE);
  const effectiveRecipe = useMemo(() => recipe ?? defaultEditRecipe(), [recipe]);

  useEffect(() => {
    if (!isOpen || !assetId) {
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;
    // This effect synchronizes with the proof endpoint; resetting to a loading
    // state is part of starting that external request.
    // oxlint-disable-next-line react/set-state-in-effect
    setState({ ...EMPTY_STATE, isLoading: true });

    async function load() {
      try {
        const params = `/api/v1/assets/${encodeURIComponent(assetId ?? '')}`;
        const [proofResponse, reportResponse] = await Promise.all([
          fetch(`${params}/proof`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ recipe: effectiveRecipe, maxDimension: 1600 }),
          }),
          fetch(`${params}/proof/report`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ recipe: effectiveRecipe, sampleSize: 512 }),
          }),
        ]);

        if (!proofResponse.ok) {
          throw new Error(await readError(proofResponse));
        }

        const blob = await proofResponse.blob();
        const width = Number(proofResponse.headers.get('x-albumforge-width') ?? '0');
        const height = Number(proofResponse.headers.get('x-albumforge-height') ?? '0');
        objectUrl = URL.createObjectURL(blob);
        if (cancelled) {
          URL.revokeObjectURL(objectUrl);
          objectUrl = null;
          return;
        }

        let report: ProofReport | null = null;
        if (reportResponse.ok) {
          report = (await reportResponse.json()) as ProofReport;
        }

        if (!cancelled) {
          setState({
            url: objectUrl,
            width,
            height,
            report,
            error: null,
            isLoading: false,
          });
        }
      } catch (error) {
        if (!cancelled) {
          setState({
            ...EMPTY_STATE,
            error: error instanceof Error ? error.message : t('designer.proof.error'),
          });
        }
      }
    }

    void load();

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [assetId, effectiveRecipe, isOpen, t]);

  return (
    <Dialog isOpen={isOpen} onOpenChange={onOpenChange} width={860} maxHeight="90dvh" padding={4}>
      <VStack gap={4}>
        <DialogHeader
          title={t('designer.proof.title')}
          subtitle={t('designer.proof.description')}
          onOpenChange={onOpenChange}
        />

        {state.error && (
          <Banner status="error" title={t('designer.proof.error')} description={state.error} />
        )}

        {state.isLoading && <Skeleton height={420} />}

        {!state.isLoading && state.url && (
          <VStack gap={3}>
            <Card padding={0}>
              <img
                src={state.url}
                alt={assetName ?? t('designer.proof.title')}
                style={{ display: 'block', width: '100%', height: 'auto' }}
              />
            </Card>
            <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
              <Text type="supporting" color="secondary">
                {state.width} × {state.height} px
              </Text>
              {state.report && <Text type="code">{state.report.renderMs} ms</Text>}
            </HStack>
            {state.report && (
              <List hasDividers density="compact">
                <ListItem
                  label={t('designer.proof.deltaE')}
                  endContent={
                    <Text type="code">
                      {state.report.deltaE.mean.toFixed(2)} / {state.report.deltaE.p95.toFixed(2)} /{' '}
                      {state.report.deltaE.max.toFixed(2)}
                    </Text>
                  }
                />
                <ListItem
                  label={t('designer.proof.geometry')}
                  endContent={
                    <Text type="code">{state.report.geometry.aspectDelta.toFixed(4)}</Text>
                  }
                />
              </List>
            )}
            {state.report && (
              <Text type="supporting" color="secondary">
                {t('designer.proof.target')}
              </Text>
            )}
          </VStack>
        )}
      </VStack>
    </Dialog>
  );
}
