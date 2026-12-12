'use client';

import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { useI18n } from '@/app/i18n-provider';
import { useTestAi, useUpdateAiSettings, useAiSettings } from '@/features/system/hooks';
import { ApiError } from '@/lib/api/client';
import type { AiSettingsView } from '@/lib/api-types';

function AiSettingsFields({ initial }: { initial: AiSettingsView }) {
  const { t } = useI18n();
  const router = useRouter();
  const update = useUpdateAiSettings();
  const test = useTestAi();

  const [baseUrl, setBaseUrl] = useState(initial.baseUrl);
  const [apiKey, setApiKey] = useState('');
  const [clearApiKey, setClearApiKey] = useState(false);
  const [visionModel, setVisionModel] = useState(initial.visionModel);
  const [textModel, setTextModel] = useState(initial.textModel);
  const [timeoutSeconds, setTimeoutSeconds] = useState(initial.timeoutSeconds);
  const [maxConcurrency, setMaxConcurrency] = useState(initial.maxConcurrency);
  const [maxRetries, setMaxRetries] = useState(initial.maxRetries);
  const [supportsStructuredOutputs, setSupportsStructuredOutputs] = useState(
    initial.supportsStructuredOutputs,
  );
  const [imageMaxDimension, setImageMaxDimension] = useState(initial.imageMaxDimension);
  const [videoRanking, setVideoRanking] = useState(initial.videoRanking);
  const [videoMaxFrames, setVideoMaxFrames] = useState(initial.videoMaxFrames);
  const [notice, setNotice] = useState<string | null>(null);

  function save(): void {
    setNotice(null);
    update.mutate(
      {
        baseUrl,
        visionModel,
        textModel,
        timeoutSeconds,
        maxConcurrency,
        maxRetries,
        supportsStructuredOutputs,
        imageMaxDimension,
        videoRanking,
        videoMaxFrames,
        ...(clearApiKey ? { clearApiKey: true } : {}),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      },
      {
        onSuccess: () => {
          setApiKey('');
          setClearApiKey(false);
          setNotice(t('settings.ai.form.saved'));
          router.refresh();
        },
      },
    );
  }

  const saveError = update.error;
  const testError = test.error;

  return (
    <VStack gap={4}>
      <VStack gap={1}>
        <Text weight="semibold">{t('settings.ai.form.title')}</Text>
        <Text type="supporting" color="secondary">
          {t('settings.ai.form.description')}
        </Text>
      </VStack>

      <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
        <TextInput
          label={t('settings.ai.form.baseUrl')}
          value={baseUrl}
          onChange={setBaseUrl}
          placeholder={t('settings.ai.form.baseUrlPlaceholder')}
          type="url"
        />
        <TextInput
          label={t('settings.ai.form.visionModel')}
          value={visionModel}
          onChange={setVisionModel}
        />
        <TextInput
          label={t('settings.ai.form.textModel')}
          value={textModel}
          onChange={setTextModel}
        />
        <VStack gap={1}>
          <TextInput
            label={t('settings.ai.form.apiKey')}
            value={apiKey}
            onChange={(value) => {
              setApiKey(value);
              if (value) setClearApiKey(false);
            }}
            placeholder={t('settings.ai.form.apiKeyPlaceholder')}
            type="password"
            description={
              clearApiKey
                ? t('settings.ai.form.apiKeyMissing')
                : initial.hasApiKey
                  ? t('settings.ai.form.apiKeyConfigured')
                  : t('settings.ai.form.apiKeyMissing')
            }
          />
          {initial.hasApiKey && (
            <Button
              label={t('settings.ai.form.clearApiKey')}
              variant="ghost"
              size="sm"
              width="fit-content"
              onClick={() => {
                setApiKey('');
                setClearApiKey(true);
              }}
            />
          )}
        </VStack>
      </Grid>

      <Grid columns={{ minWidth: 160, max: 3 }} gap={3}>
        <NumberInput
          label={t('settings.ai.form.timeout')}
          value={timeoutSeconds}
          min={1}
          max={600}
          step={5}
          onChange={setTimeoutSeconds}
        />
        <NumberInput
          label={t('settings.ai.form.concurrency')}
          value={maxConcurrency}
          min={1}
          max={100}
          step={1}
          onChange={setMaxConcurrency}
        />
        <NumberInput
          label={t('settings.ai.form.retries')}
          value={maxRetries}
          min={0}
          max={10}
          step={1}
          onChange={setMaxRetries}
        />
        <NumberInput
          label={t('settings.ai.form.imageMaxDimension')}
          value={imageMaxDimension}
          min={256}
          max={4096}
          step={16}
          onChange={setImageMaxDimension}
        />
        <NumberInput
          label={t('settings.ai.form.videoMaxFrames')}
          value={videoMaxFrames}
          min={2}
          max={16}
          step={1}
          onChange={setVideoMaxFrames}
        />
      </Grid>

      <HStack gap={4} wrap="wrap">
        <CheckboxInput
          label={t('settings.ai.structuredOutputs')}
          value={supportsStructuredOutputs}
          onChange={setSupportsStructuredOutputs}
        />
        <CheckboxInput
          label={t('settings.ai.form.videoRanking')}
          value={videoRanking}
          onChange={setVideoRanking}
        />
      </HStack>

      <HStack justify="between" gap={3} wrap="wrap" vAlign="center">
        <HStack gap={2} wrap="wrap" vAlign="center">
          <Badge
            variant={initial.configured ? 'success' : 'neutral'}
            label={initial.configured ? t('settings.configured') : t('settings.notConfigured')}
          />
          <Badge
            variant="neutral"
            label={`${t('settings.ai.form.source')}: ${
              initial.source === 'database'
                ? t('settings.ai.form.sourceDatabase')
                : t('settings.ai.form.sourceEnvironment')
            }`}
          />
        </HStack>
        <HStack gap={2} wrap="wrap">
          <Button
            label={test.isPending ? t('settings.ai.form.testing') : t('settings.ai.form.test')}
            variant="secondary"
            isLoading={test.isPending}
            onClick={() => test.mutate()}
          />
          <Button
            label={update.isPending ? t('settings.ai.form.saving') : t('settings.ai.form.save')}
            variant="primary"
            isLoading={update.isPending}
            onClick={save}
          />
        </HStack>
      </HStack>

      {saveError && (
        <Banner
          status="error"
          title={t('settings.ai.form.saveError')}
          description={
            saveError instanceof ApiError ? saveError.message : t('settings.ai.form.saveError')
          }
        />
      )}
      {testError && (
        <Banner
          status="error"
          title={t('settings.ai.form.testError')}
          description={
            testError instanceof ApiError ? testError.message : t('settings.ai.form.testError')
          }
        />
      )}
      {test.data && (
        <Banner
          status="success"
          title={t('settings.ai.form.testOk', {
            text: test.data.text,
            model: test.data.model,
          })}
        />
      )}
      {notice && <Banner status="success" title={notice} />}
    </VStack>
  );
}

export function AiSettingsForm() {
  const { t } = useI18n();
  const query = useAiSettings();

  if (query.isPending) {
    return <Skeleton height={260} />;
  }
  if (query.isError || !query.data) {
    return (
      <Banner
        status="error"
        title={t('settings.ai.form.saveError')}
        description={
          query.error instanceof ApiError ? query.error.message : t('settings.ai.form.saveError')
        }
        endContent={
          <Button
            label={t('common.retry')}
            variant="ghost"
            size="sm"
            onClick={() => void query.refetch()}
          />
        }
      />
    );
  }

  return (
    <AiSettingsFields
      key={[
        query.data.settings.baseUrl,
        query.data.settings.visionModel,
        query.data.settings.textModel,
        query.data.settings.source,
        query.data.settings.hasApiKey,
      ].join('|')}
      initial={query.data.settings}
    />
  );
}
