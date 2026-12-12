'use client';

import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutFooter, LayoutPanel } from '@astryxdesign/core/Layout';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { Theme } from '@astryxdesign/core/theme';
import { Toolbar } from '@astryxdesign/core/Toolbar';
import { useToast } from '@astryxdesign/core/Toast';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { VStack } from '@astryxdesign/core/VStack';
import { useEffect, useMemo, useRef, useState } from 'react';

import { useI18n } from '@/app/i18n-provider';
import { useThemeMode } from '@/app/theme-mode';
import { StudioIcon } from '@/components/studio-icon';
import { useAddPage, useAlbum, useDeletePage, useUpdatePage } from '@/features/albums/hooks';
import { useAssetDetail, useAssets } from '@/features/library/hooks';
import type { AlbumPageDetail, FrameDetail, TextDetail } from '@/lib/albums/types';
import { defaultEditRecipe, type EditRecipeV1 } from '@/lib/edit/recipe';
import { ApiError } from '@/lib/api/client';

import { designerCanvasTheme } from './canvas-theme';
import { alignRect, distributePositions } from './alignment';
import { AlignmentToolbar } from './alignment-toolbar';
import { clampFrameToPage, frameRect, type NormalizedRect } from './geometry';
import { reorderArray, zOrderTargetIndex, type ZOrderMode } from './z-order';
import { readFrameRecipe } from './recipe-utils';
import { DEFAULT_TEXT_TYPOGRAPHY, Inspector } from './inspector';
import { readTextTypography, sortTextsByZ } from '@/lib/text/typography';
import { PageCanvas } from './page-canvas';
import { PageThumbnail } from './page-thumbnail';
import { ExportDialog } from './export-dialog';
import { PhotoEditorDialog } from './photo-editor-dialog';
import { ProofDialog } from './proof-dialog';
import { SmartEnhanceDialog } from './smart-enhance-dialog';
import { AssetsPanel, PagesPanel, TemplatesPanel } from './rail-panels';

type Rail = 'assets' | 'pages' | 'templates';
type SaveState = 'saved' | 'dirty' | 'saving' | 'error';

interface TemplateTarget {
  slug: string;
}

function clonePage(page: AlbumPageDetail): AlbumPageDetail {
  return {
    ...page,
    frames: page.frames.map((frame) => ({ ...frame })),
    texts: page.texts.map((text) => ({ ...text })),
  };
}

function createTextId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `text_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function saveLabelKey(state: SaveState) {
  switch (state) {
    case 'saving':
      return 'designer.saving' as const;
    case 'dirty':
      return 'designer.dirty' as const;
    case 'error':
      return 'designer.saveError' as const;
    default:
      return 'designer.saved' as const;
  }
}

function saveVariant(state: SaveState) {
  switch (state) {
    case 'saving':
      return 'info' as const;
    case 'dirty':
      return 'warning' as const;
    case 'error':
      return 'error' as const;
    default:
      return 'success' as const;
  }
}

export function AlbumDesigner({ albumId }: { albumId: string }) {
  const { t } = useI18n();
  const { resolvedMode } = useThemeMode();
  const albumQuery = useAlbum(albumId);
  const album = albumQuery.data?.album ?? null;

  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [draft, setDraft] = useState<AlbumPageDetail | null>(null);
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(null);
  const [selectedFrameIds, setSelectedFrameIds] = useState<string[]>([]);
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);
  const [history, setHistory] = useState<AlbumPageDetail[]>([]);
  const [future, setFuture] = useState<AlbumPageDetail[]>([]);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [rail, setRail] = useState<Rail>('assets');
  const [pendingTemplate, setPendingTemplate] = useState<TemplateTarget | null>(null);
  const [isDeleteOpen, setDeleteOpen] = useState(false);
  const [isProofOpen, setProofOpen] = useState(false);
  const [isEditorOpen, setEditorOpen] = useState(false);
  const [isEnhanceOpen, setEnhanceOpen] = useState(false);
  const [isExportOpen, setExportOpen] = useState(false);
  const [showPrintMarks, setShowPrintMarks] = useState(false);
  const [proofRecipe, setProofRecipe] = useState<EditRecipeV1>(() => defaultEditRecipe());

  const showToast = useToast();
  const initialized = useRef(false);
  const draftRef = useRef<AlbumPageDetail | null>(null);

  const addPage = useAddPage(albumId);
  const updatePage = useUpdatePage(albumId, draft?.id ?? '');
  const deletePage = useDeletePage(albumId);

  const selectedFrame = draft?.frames.find((frame) => frame.id === selectedFrameId) ?? null;
  const assetQuery = useAssetDetail(selectedFrame?.assetId ?? null);
  const selectedAsset = assetQuery.data ?? null;
  const assetListQuery = useAssets({ limit: 60, sort: 'importedAt', order: 'desc' });
  const assetAspects = useMemo(() => {
    const map = new Map<string, number>();
    for (const asset of assetListQuery.data?.items ?? []) {
      if (asset.widthPx && asset.heightPx) {
        map.set(asset.id, asset.widthPx / asset.heightPx);
      }
    }
    if (selectedAsset?.widthPx && selectedAsset.heightPx) {
      map.set(selectedAsset.id, selectedAsset.widthPx / selectedAsset.heightPx);
    }
    return map;
  }, [assetListQuery.data, selectedAsset]);

  const pages = useMemo(() => {
    if (!album) return [];
    const next = album.pages.map((page) => (page.id === draft?.id ? draft : page));
    if (draft && !album.pages.some((page) => page.id === draft.id)) {
      next.push(draft);
    }
    return next;
  }, [album, draft]);

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  useEffect(() => {
    if (!album || initialized.current) {
      return;
    }
    initialized.current = true;
    const firstPage = album.pages[0] ?? null;
    setActivePageId(firstPage?.id ?? null);
    setDraft(firstPage);
    setSelectedFrameId(firstPage?.frames[0]?.id ?? null);
    setSelectedFrameIds(firstPage?.frames[0]?.id ? [firstPage.frames[0].id] : []);
    setSaveState('saved');
  }, [album]);

  async function selectPage(pageId: string): Promise<void> {
    if (pageId === draft?.id) return;
    const page = album?.pages.find((candidate) => candidate.id === pageId) ?? null;
    if (!page) return;
    if (saveState === 'dirty') {
      const saved = await saveDraft();
      if (!saved) return;
    }
    setActivePageId(pageId);
    setDraft(clonePage(page));
    setFrameSelection(page.frames[0]?.id ?? null);
    setSelectedTextId(null);
    setHistory([]);
    setFuture([]);
    setSaveState('saved');
  }

  function commitFrames(nextFrames: FrameDetail[]): void {
    if (!draft) return;
    setHistory((current) => [...current.slice(-49), draft]);
    setFuture([]);
    setDraft({ ...draft, frames: nextFrames });
    setSaveState('dirty');
  }

  function commitRect(frameId: string, rect: NormalizedRect): void {
    if (!draft) return;
    const next = draft.frames.map((frame) =>
      frame.id === frameId ? { ...frame, ...clampFrameToPage(rect) } : frame,
    );
    commitFrames(next);
  }

  function patchFrame(frameId: string, patch: Partial<FrameDetail>): void {
    if (!draft) return;
    commitFrames(
      draft.frames.map((frame) => (frame.id === frameId ? { ...frame, ...patch } : frame)),
    );
  }

  function alignFrames(axis: 'x' | 'y', mode: 'start' | 'center' | 'end'): void {
    if (!draft) return;
    const selected = new Set(selectedFrameIds);
    if (selected.size === 0) return;
    commitFrames(
      draft.frames.map((frame) =>
        selected.has(frame.id) && !frame.locked
          ? { ...frame, ...alignRect(frameRect(frame), axis, mode) }
          : frame,
      ),
    );
  }

  function distributeFrames(axis: 'x' | 'y'): void {
    if (!draft) return;
    const selected = draft.frames.filter(
      (frame) => selectedFrameIds.includes(frame.id) && !frame.locked,
    );
    const targets = selected.length >= 3 ? selected : draft.frames.filter((frame) => !frame.locked);
    if (targets.length < 3) return;
    const positions = distributePositions(targets, axis);
    if (positions.size === 0) return;
    commitFrames(
      draft.frames.map((frame) => {
        const position = positions.get(frame.id);
        if (position === undefined) return frame;
        return axis === 'x' ? { ...frame, x: position } : { ...frame, y: position };
      }),
    );
  }

  function commitTexts(nextTexts: TextDetail[]): void {
    if (!draft) return;
    setHistory((current) => [...current.slice(-49), draft]);
    setFuture([]);
    setDraft({ ...draft, texts: nextTexts });
    setSaveState('dirty');
  }

  function patchText(textId: string, patch: Partial<TextDetail>): void {
    if (!draft) return;
    commitTexts(draft.texts.map((text) => (text.id === textId ? { ...text, ...patch } : text)));
  }

  function setFrameSelection(frameId: string | null): void {
    setSelectedFrameId(frameId);
    setSelectedFrameIds(frameId ? [frameId] : []);
  }

  function selectFrame(frameId: string | null, additive = false): void {
    if (!frameId) {
      setFrameSelection(null);
      setSelectedTextId(null);
      return;
    }
    if (additive) {
      setSelectedFrameIds((current) => {
        const next = current.includes(frameId)
          ? current.filter((id) => id !== frameId)
          : [...current, frameId];
        setSelectedFrameId(next.includes(frameId) ? frameId : (next[next.length - 1] ?? null));
        return next;
      });
    } else {
      setFrameSelection(frameId);
    }
    setSelectedTextId(null);
  }

  function selectText(textId: string | null): void {
    setSelectedTextId(textId);
    if (textId) setFrameSelection(null);
  }

  function selectMarquee(frameIds: string[], additive: boolean): void {
    setSelectedTextId(null);
    if (additive) {
      setSelectedFrameIds((current) => {
        const next = [...new Set([...current, ...frameIds])];
        setSelectedFrameId(frameIds[0] ?? current[current.length - 1] ?? null);
        return next;
      });
    } else {
      setSelectedFrameIds(frameIds);
      setSelectedFrameId(frameIds[0] ?? null);
    }
  }

  function commitTextPosition(
    textId: string,
    patch: { positionX?: number; positionY?: number; width?: number; height?: number },
  ): void {
    patchText(textId, patch);
  }

  function reorderFrame(frameId: string, mode: ZOrderMode): void {
    if (!draft) return;
    const ordered = draft.frames.toSorted(
      (left, right) => (left.zIndex ?? 0) - (right.zIndex ?? 0) || left.position - right.position,
    );
    const index = ordered.findIndex((frame) => frame.id === frameId);
    if (index === -1) return;
    const target = zOrderTargetIndex(index, mode, ordered.length);
    if (target === index) return;
    const next = reorderArray(ordered, index, target).map((frame, order) => ({
      ...frame,
      zIndex: order,
    }));
    commitFrames(next);
  }

  function reorderText(textId: string, mode: ZOrderMode): void {
    if (!draft) return;
    const ordered = sortTextsByZ(draft.texts);
    const index = ordered.findIndex((text) => text.id === textId);
    if (index === -1) return;
    const target = zOrderTargetIndex(index, mode, ordered.length);
    if (target === index) return;
    commitTexts(
      reorderArray(ordered, index, target).map((text, order) => ({
        ...text,
        typography: { ...readTextTypography(text.typography), zIndex: order },
      })),
    );
  }

  function removeText(textId: string): void {
    if (!draft) return;
    if (selectedTextId === textId) setSelectedTextId(null);
    commitTexts(draft.texts.filter((text) => text.id !== textId));
  }

  function addText(): void {
    if (!draft) return;
    const text: TextDetail = {
      id: createTextId(),
      pageId: draft.id,
      frameId: null,
      kind: 'caption',
      content: t('designer.text.defaultContent'),
      positionX: 0.1,
      positionY: 0.1,
      width: 0.8,
      height: 0.08,
      alignment: 'center',
      typography: { ...DEFAULT_TEXT_TYPOGRAPHY },
    };
    commitTexts([...draft.texts, text]);
    setSelectedTextId(text.id);
    setFrameSelection(null);
  }

  async function saveDraft(): Promise<boolean> {
    if (!draft) return true;
    setSaveState('saving');
    try {
      const savingDraft = draft;
      const result = await updatePage.mutateAsync({
        frames: savingDraft.frames,
        texts: savingDraft.texts,
      });
      if (draftRef.current !== savingDraft) {
        // The user kept editing while the request was in flight. Keep the
        // newer local draft; the next debounce will persist it.
        setSaveState('dirty');
        return true;
      }
      const previousIndex = savingDraft.frames.findIndex((frame) => frame.id === selectedFrameId);
      const previousIds = new Set(selectedFrameIds);
      const nextSelectedIds = savingDraft.frames
        .map((frame, index) =>
          previousIds.has(frame.id) ? result.page.frames[index]?.id : undefined,
        )
        .filter((id): id is string => Boolean(id));
      setDraft(result.page);
      setSelectedFrameIds(nextSelectedIds);
      setSelectedFrameId(
        selectedTextId
          ? null
          : (result.page.frames[previousIndex]?.id ?? result.page.frames[0]?.id ?? null),
      );
      setSaveState('saved');
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        const refreshed = await albumQuery.refetch();
        const latest = refreshed.data?.album.pages.find((page) => page.id === draft.id);
        if (latest) {
          setDraft(latest);
          setFrameSelection(selectedTextId ? null : (latest.frames[0]?.id ?? null));
        }
        setSaveState('saved');
        showToast({
          body: t('designer.conflict'),
          type: 'info',
          uniqueID: 'designer-conflict',
        });
        return false;
      }
      setSaveState('error');
      return false;
    }
  }

  useEffect(() => {
    if (!draft || saveState !== 'dirty') {
      return;
    }
    const timer = setTimeout(() => {
      void saveDraft();
    }, 900);
    return () => clearTimeout(timer);
    // saveDraft intentionally follows the current draft; the timer is reset on
    // every edit, so a stable identity is not required here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, saveState]);

  function undo(): void {
    const previous = history[history.length - 1];
    if (!draft || !previous) return;
    setHistory((current) => current.slice(0, -1));
    setFuture((current) => [draft, ...current].slice(0, 50));
    setDraft(previous);
    setFrameSelection(previous.frames[0]?.id ?? null);
    setSaveState('dirty');
  }

  function redo(): void {
    const next = future[0];
    if (!draft || !next) return;
    setFuture((current) => current.slice(1));
    setHistory((current) => [...current.slice(-49), draft]);
    setDraft(next);
    setFrameSelection(next.frames[0]?.id ?? null);
    setSaveState('dirty');
  }

  async function handleAddPage(): Promise<void> {
    if (saveState === 'dirty') {
      const saved = await saveDraft();
      if (!saved) return;
    }
    const result = await addPage.mutateAsync({});
    setActivePageId(result.page.id);
    setDraft(result.page);
    setFrameSelection(result.page.frames[0]?.id ?? null);
    setSelectedTextId(null);
    setHistory([]);
    setFuture([]);
    setSaveState('saved');
  }

  async function handleDeletePage(): Promise<void> {
    if (!draft || !album) return;
    const remaining = album.pages.filter((page) => page.id !== draft.id);
    await deletePage.mutateAsync(draft.id);
    const next = remaining[0] ?? null;
    setActivePageId(next?.id ?? null);
    setDraft(next);
    setFrameSelection(next?.frames[0]?.id ?? null);
    setSelectedTextId(null);
    setHistory([]);
    setFuture([]);
    setSaveState('saved');
    setDeleteOpen(false);
  }

  async function handleApplyTemplate(slug: string): Promise<void> {
    if (!draft) return;
    try {
      const result = await updatePage.mutateAsync({ templateSlug: slug });
      setHistory((current) => [...current.slice(-49), draft]);
      setFuture([]);
      setDraft(result.page);
      setFrameSelection(result.page.frames[0]?.id ?? null);
      setSelectedTextId(null);
      setSaveState('saved');
      setPendingTemplate(null);
    } catch {
      setSaveState('error');
    }
  }

  function handlePlaceAsset(assetId: string): void {
    if (!draft) return;
    const target = selectedFrame ?? draft.frames.find((frame) => !frame.assetId) ?? draft.frames[0];
    if (!target) return;
    setFrameSelection(target.id);
    setSelectedTextId(null);
    patchFrame(target.id, { assetId });
  }

  if (albumQuery.isPending) {
    return (
      <VStack padding={8} gap={4}>
        <Skeleton height={48} />
        <Skeleton height={360} />
        <Skeleton height={120} />
      </VStack>
    );
  }

  if (albumQuery.isError || !album) {
    return (
      <VStack padding={8} gap={4}>
        <Banner
          status="error"
          title={t('designer.error.title')}
          description={t('designer.error.description')}
          endContent={
            <Button
              label={t('common.retry')}
              variant="secondary"
              onClick={() => void albumQuery.refetch()}
            />
          }
        />
        <Button
          label={t('designer.back')}
          href="/albums"
          variant="secondary"
          icon={<StudioIcon name="chevronLeft" />}
          width="fit-content"
        />
      </VStack>
    );
  }

  const targetPage = draft;
  const selectedFrames = targetPage
    ? targetPage.frames.filter((frame) => selectedFrameIds.includes(frame.id))
    : [];
  const canPlace = Boolean(targetPage && targetPage.frames.length > 0);

  return (
    <>
      <VisuallyHidden>
        <Heading level={1}>{album.name || t('designer.untitled')}</Heading>
      </VisuallyHidden>
      <Layout
        height="fill"
        padding={0}
        header={
          <Toolbar
            label={t('designer.toolbar.label')}
            size="sm"
            dividers={['bottom']}
            startContent={
              <HStack gap={2} vAlign="center">
                <Button
                  label={t('designer.back')}
                  href="/albums"
                  variant="ghost"
                  size="sm"
                  isIconOnly
                  tooltip={t('designer.back')}
                  icon={<StudioIcon name="chevronLeft" />}
                />
                <VStack gap={0.5}>
                  <Text weight="semibold" maxLines={1}>
                    {album.name || t('designer.untitled')}
                  </Text>
                  <Text type="supporting" color="secondary">
                    {album.pages.length === 1
                      ? t('designer.pages.countOne', { count: album.pages.length })
                      : t('designer.pages.count', { count: album.pages.length })}
                  </Text>
                </VStack>
                <Badge variant={saveVariant(saveState)} label={t(saveLabelKey(saveState))} />
              </HStack>
            }
            endContent={
              <HStack gap={1} vAlign="center" wrap="wrap">
                {saveState === 'error' && (
                  <Button
                    label={t('designer.saveRetry')}
                    variant="secondary"
                    size="sm"
                    onClick={() => void saveDraft()}
                  />
                )}
                <Button
                  label={t('designer.undo')}
                  variant="ghost"
                  size="sm"
                  isIconOnly
                  tooltip={t('designer.undo')}
                  icon={<StudioIcon name="undo" />}
                  isDisabled={history.length === 0}
                  onClick={undo}
                />
                <Button
                  label={t('designer.redo')}
                  variant="ghost"
                  size="sm"
                  isIconOnly
                  tooltip={t('designer.redo')}
                  icon={<StudioIcon name="redo" />}
                  isDisabled={future.length === 0}
                  onClick={redo}
                />
                <Button
                  label={t('designer.batch.action')}
                  variant="secondary"
                  size="sm"
                  icon={<StudioIcon name="sparkles" />}
                  isDisabled={!draft?.frames.some((frame) => frame.assetId)}
                  onClick={() => setEnhanceOpen(true)}
                />
                <Button
                  label={t('designer.proof.action')}
                  variant="secondary"
                  size="sm"
                  icon={<StudioIcon name="eye" />}
                  isDisabled={!selectedFrame?.assetId}
                  onClick={() => setProofOpen(true)}
                />
                <Button
                  label={t('designer.marks.toggle')}
                  variant={showPrintMarks ? 'primary' : 'secondary'}
                  size="sm"
                  icon={<StudioIcon name="crop" />}
                  isDisabled={!draft || album.bleedMm <= 0}
                  onClick={() => setShowPrintMarks((current) => !current)}
                />
                <Button
                  label={t('designer.export.action')}
                  variant="secondary"
                  size="sm"
                  icon={<StudioIcon name="printer" />}
                  isDisabled={!draft}
                  onClick={() => setExportOpen(true)}
                />
              </HStack>
            }
          />
        }
        start={
          <LayoutPanel width={280} padding={3} hasDivider label={t('designer.rail.label')}>
            <VStack gap={3}>
              <SegmentedControl
                label={t('designer.rail.label')}
                value={rail}
                onChange={(value) => setRail(value as Rail)}
              >
                <SegmentedControlItem value="assets" label={t('designer.rail.assets')} />
                <SegmentedControlItem value="pages" label={t('designer.rail.pages')} />
                <SegmentedControlItem value="templates" label={t('designer.rail.templates')} />
              </SegmentedControl>
              <Divider variant="subtle" />
              {rail === 'assets' && <AssetsPanel canPlace={canPlace} onPlace={handlePlaceAsset} />}
              {rail === 'pages' && (
                <PagesPanel
                  pages={pages}
                  activePageId={activePageId}
                  onSelect={(pageId) => void selectPage(pageId)}
                  onAdd={() => void handleAddPage()}
                  onRequestDelete={() => setDeleteOpen(true)}
                />
              )}
              {rail === 'templates' && (
                <TemplatesPanel
                  activePage={targetPage}
                  onApply={(slug) => setPendingTemplate({ slug })}
                />
              )}
            </VStack>
          </LayoutPanel>
        }
        content={
          <Theme theme={designerCanvasTheme} mode={resolvedMode}>
            <VStack
              height="100%"
              gap={3}
              align="center"
              padding={4}
              style={{ backgroundColor: 'var(--color-background-muted)' }}
            >
              {targetPage ? (
                <>
                  <AlignmentToolbar
                    page={targetPage}
                    selectedFrames={selectedFrames}
                    onAlignFrames={alignFrames}
                    onDistribute={distributeFrames}
                  />
                  <VStack width="100%" align="center" style={{ flex: 1, minHeight: 0 }}>
                    <PageCanvas
                      page={targetPage}
                      bleedMm={album.bleedMm}
                      safeMarginMm={album.safeMarginMm}
                      selectedFrameId={selectedFrameId}
                      selectedFrameIds={selectedFrameIds}
                      selectedTextId={selectedTextId}
                      showPrintMarks={showPrintMarks}
                      albumName={album.name}
                      assetAspects={assetAspects}
                      onSelectFrame={selectFrame}
                      onSelectText={selectText}
                      onCommitFrame={commitRect}
                      onCommitText={commitTextPosition}
                      onMarqueeSelect={selectMarquee}
                    />
                  </VStack>
                </>
              ) : (
                <VStack width="100%" justify="center" align="center" style={{ flex: 1 }}>
                  <VStack gap={3} padding={8} hAlign="center">
                    <StudioIcon name="album" size="lg" color="secondary" />
                    <Text weight="semibold">{t('designer.pages.empty')}</Text>
                    <Button
                      label={t('designer.pages.addFirst')}
                      variant="primary"
                      onClick={() => void handleAddPage()}
                    />
                  </VStack>
                </VStack>
              )}
            </VStack>
          </Theme>
        }
        end={
          <LayoutPanel width={320} padding={4} hasDivider label={t('designer.inspector.page')}>
            {targetPage ? (
              <Inspector
                album={album}
                page={targetPage}
                frame={selectedFrame}
                asset={selectedAsset}
                onCommitRect={(rect) => {
                  if (selectedFrame) commitRect(selectedFrame.id, rect);
                }}
                onPatchFrame={(patch) => {
                  if (selectedFrame) patchFrame(selectedFrame.id, patch);
                }}
                onRemovePhoto={() => {
                  if (selectedFrame) patchFrame(selectedFrame.id, { assetId: null });
                }}
                onProof={() => {
                  setProofRecipe(
                    (selectedFrame && readFrameRecipe(selectedFrame.recipe)) ?? defaultEditRecipe(),
                  );
                  setProofOpen(true);
                }}
                onEditPhoto={() => setEditorOpen(true)}
                onAddText={addText}
                onPatchText={patchText}
                onRemoveText={removeText}
                onReorderFrame={reorderFrame}
                onReorderText={reorderText}
              />
            ) : (
              <Text type="supporting" color="secondary">
                {t('designer.pages.empty')}
              </Text>
            )}
          </LayoutPanel>
        }
        footer={
          <LayoutFooter hasDivider padding={0} label={t('designer.rail.pages')}>
            <HStack gap={2} padding={2} isScrollable vAlign="center">
              {pages.map((page) => (
                <PageThumbnail
                  key={page.id}
                  page={page}
                  isSelected={page.id === activePageId}
                  onSelect={() => void selectPage(page.id)}
                  width={112}
                />
              ))}
              <Button
                label={t('designer.pages.add')}
                variant="secondary"
                size="sm"
                icon={<StudioIcon name="plus" />}
                width="fit-content"
                onClick={() => void handleAddPage()}
              />
            </HStack>
          </LayoutFooter>
        }
      />

      <Dialog
        isOpen={isDeleteOpen}
        onOpenChange={setDeleteOpen}
        width={520}
        padding={4}
        purpose="form"
      >
        <VStack gap={4}>
          <DialogHeader
            title={t('designer.pages.deleteTitle')}
            subtitle={t('designer.pages.deleteDescription')}
            onOpenChange={setDeleteOpen}
          />
          <HStack justify="end" gap={2} wrap="wrap">
            <Button
              label={t('designer.cancel')}
              variant="secondary"
              onClick={() => setDeleteOpen(false)}
            />
            <Button
              label={t('designer.delete')}
              variant="destructive"
              isLoading={deletePage.isPending}
              onClick={() => void handleDeletePage()}
            />
          </HStack>
        </VStack>
      </Dialog>

      <Dialog
        isOpen={Boolean(pendingTemplate)}
        onOpenChange={(open) => {
          if (!open) setPendingTemplate(null);
        }}
        width={520}
        padding={4}
        purpose="form"
      >
        <VStack gap={4}>
          <DialogHeader
            title={t('designer.templates.replaceTitle')}
            subtitle={t('designer.templates.replaceDescription')}
            onOpenChange={(open) => {
              if (!open) setPendingTemplate(null);
            }}
          />
          <HStack justify="end" gap={2} wrap="wrap">
            <Button
              label={t('designer.cancel')}
              variant="secondary"
              onClick={() => setPendingTemplate(null)}
            />
            <Button
              label={t('designer.apply')}
              variant="primary"
              isLoading={updatePage.isPending}
              onClick={() => {
                if (pendingTemplate) void handleApplyTemplate(pendingTemplate.slug);
              }}
            />
          </HStack>
        </VStack>
      </Dialog>

      {isEditorOpen && selectedFrame && selectedAsset ? (
        <PhotoEditorDialog
          frame={selectedFrame}
          asset={selectedAsset}
          pageWidthMm={targetPage?.pageWidthMm ?? album.pageWidthMm}
          pageHeightMm={targetPage?.pageHeightMm ?? album.pageHeightMm}
          onSave={(recipe) => patchFrame(selectedFrame.id, { recipe })}
          onProof={(recipe) => {
            setProofRecipe(recipe);
            setEditorOpen(false);
            setProofOpen(true);
          }}
          onClose={() => setEditorOpen(false)}
        />
      ) : null}

      {isEnhanceOpen && draft ? (
        <SmartEnhanceDialog
          frames={draft.frames.filter((frame) => frame.assetId)}
          onApply={(recipes) => {
            const next = draft.frames.map((frame) => {
              const recipe = recipes.get(frame.id);
              return recipe ? { ...frame, recipe } : frame;
            });
            commitFrames(next);
            setEnhanceOpen(false);
          }}
          onClose={() => setEnhanceOpen(false)}
        />
      ) : null}

      {isExportOpen ? (
        <ExportDialog
          albumId={albumId}
          currentPageId={draft?.id ?? null}
          onClose={() => setExportOpen(false)}
        />
      ) : null}

      <ProofDialog
        isOpen={isProofOpen}
        onOpenChange={setProofOpen}
        assetId={selectedFrame?.assetId ?? null}
        assetName={selectedAsset?.filename ?? null}
        recipe={proofRecipe}
      />
    </>
  );
}
