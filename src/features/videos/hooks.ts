import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';

import type { VideoBatchStartInput } from '@/lib/video/batch-types';

import { videosApi } from './api';

function invalidateBatchQueries(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: ['video-batches'] });
  void queryClient.invalidateQueries({ queryKey: ['videos'] });
}

export function useVideos() {
  return useQuery({
    queryKey: ['videos'],
    queryFn: ({ signal }) => videosApi.list({ limit: 100 }, signal),
    staleTime: 5_000,
  });
}

export function useVideo(id: string | null) {
  return useQuery({
    queryKey: ['video', id],
    queryFn: ({ signal }) => videosApi.detail(id ?? '', signal),
    enabled: Boolean(id),
    refetchInterval: (query) => {
      const status = query.state.data?.video.analysisStatus;
      return status === 'queued' || status === 'running' ? 1500 : false;
    },
  });
}

export function useAnalyzeVideo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => videosApi.analyze(id),
    onSuccess: (_result, id) => {
      void queryClient.invalidateQueries({ queryKey: ['video', id] });
      void queryClient.invalidateQueries({ queryKey: ['videos'] });
    },
  });
}

export function useCancelVideo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => videosApi.cancel(id),
    onSuccess: (_result, id) => {
      void queryClient.invalidateQueries({ queryKey: ['video', id] });
      void queryClient.invalidateQueries({ queryKey: ['videos'] });
    },
  });
}

export function useExtractFrames() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, timestampsMs }: { id: string; timestampsMs: number[] }) =>
      videosApi.frames(id, timestampsMs),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['assets'] });
      void queryClient.invalidateQueries({ queryKey: ['library'] });
    },
  });
}

export function useUploadVideo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => videosApi.upload(file),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['videos'] });
    },
  });
}

export function useFilesystemRoots() {
  return useQuery({
    queryKey: ['filesystem', 'roots'],
    queryFn: ({ signal }) => videosApi.roots(signal),
    staleTime: 60_000,
  });
}

export function useVideoBatches() {
  return useQuery({
    queryKey: ['video-batches'],
    queryFn: ({ signal }) => videosApi.listBatches(signal),
    refetchInterval: (query) => {
      const items = query.state.data?.items ?? [];
      return items.some((batch) => batch.status === 'running') ? 2_000 : false;
    },
  });
}

export function useVideoBatch(id: string | null) {
  return useQuery({
    queryKey: ['video-batch', id],
    queryFn: ({ signal }) => videosApi.getBatch(id ?? '', signal),
    enabled: Boolean(id),
    refetchInterval: (query) => (query.state.data?.batch.status === 'running' ? 1_500 : false),
  });
}

export function useStartVideoBatch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: VideoBatchStartInput) => videosApi.startBatch(input),
    onSuccess: (result) => {
      queryClient.setQueryData(['video-batch', result.batch.id], result);
      invalidateBatchQueries(queryClient);
    },
  });
}

function useBatchAction(action: (id: string) => ReturnType<typeof videosApi.pauseBatch>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => action(id),
    onSuccess: (result) => {
      queryClient.setQueryData(['video-batch', result.batch.id], result);
      invalidateBatchQueries(queryClient);
    },
  });
}

export function usePauseVideoBatch() {
  return useBatchAction((id) => videosApi.pauseBatch(id));
}

export function useResumeVideoBatch() {
  return useBatchAction((id) => videosApi.resumeBatch(id));
}

export function useCancelVideoBatch() {
  return useBatchAction((id) => videosApi.cancelBatch(id));
}

export function useRetryVideoBatch() {
  return useBatchAction((id) => videosApi.retryBatch(id));
}
