import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';

import type { AlbumDetail, AlbumPageDetail } from '@/lib/albums/types';
import type {
  ExportJobListResponse,
  ExportJobResponse,
  ExportJobStatus,
} from '@/lib/export/job-types';

import {
  albumsApi,
  type AddPageInput,
  type AlbumListQuery,
  type CreateAlbumInput,
  type CreateExportJobInput,
  type UpdateAlbumInput,
  type UpdatePageInput,
} from './api';

export function useAlbums(query: AlbumListQuery) {
  return useQuery({
    queryKey: ['albums', { limit: query.limit, offset: query.offset }],
    queryFn: ({ signal }) => albumsApi.list(query, signal),
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  });
}

export function useTemplates(isEnabled = true) {
  return useQuery({
    queryKey: ['templates'],
    queryFn: ({ signal }) => albumsApi.templates({}, signal),
    staleTime: 5 * 60_000,
    enabled: isEnabled,
  });
}

export function useAlbum(id: string | null) {
  return useQuery({
    queryKey: ['album', id],
    queryFn: ({ signal }) => albumsApi.detail(id ?? '', signal),
    enabled: Boolean(id),
    staleTime: 5_000,
  });
}

export function useTemplate(slug: string | null) {
  return useQuery({
    queryKey: ['template', slug],
    queryFn: ({ signal }) => albumsApi.template(slug ?? '', signal),
    enabled: Boolean(slug),
    staleTime: 5 * 60_000,
  });
}

export function useCreateAlbum() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CreateAlbumInput) => albumsApi.create(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['albums'] }),
  });
}

export function useUpdateAlbum(id: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: UpdateAlbumInput) => albumsApi.update(id, input),
    onSuccess: (result) => {
      queryClient.setQueryData<{ album: AlbumDetail }>(['album', id], result);
      void queryClient.invalidateQueries({ queryKey: ['albums'] });
    },
  });
}

export function useAddPage(id: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: AddPageInput) => albumsApi.addPage(id, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['album', id] });
      void queryClient.invalidateQueries({ queryKey: ['albums'] });
    },
  });
}

export function useUpdatePage(id: string, pageId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: UpdatePageInput) => albumsApi.updatePage(id, pageId, input),
    onSuccess: (result) => {
      queryClient.setQueryData<{ album: AlbumDetail }>(['album', id], (current) => {
        if (!current) {
          return current;
        }
        return {
          album: {
            ...current.album,
            revision: result.albumRevision ?? current.album.revision,
            pages: current.album.pages.map((page) =>
              page.id === result.page.id ? result.page : page,
            ),
          },
        };
      });
      void queryClient.invalidateQueries({ queryKey: ['albums'] });
    },
  });
}

export function useDeletePage(id: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (pageId: string) => albumsApi.deletePage(id, pageId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['album', id] });
      void queryClient.invalidateQueries({ queryKey: ['albums'] });
    },
  });
}

function isActiveExportJob(status: ExportJobStatus): boolean {
  return status === 'queued' || status === 'running';
}

function exportJobsKey(albumId: string | null) {
  return ['export-jobs', albumId] as const;
}

function exportJobKey(jobId: string | null) {
  return ['export-job', jobId] as const;
}

function updateExportJobCaches(
  queryClient: QueryClient,
  albumId: string,
  result: ExportJobResponse,
) {
  const job = result.job;
  queryClient.setQueryData(exportJobKey(job.id), result);
  queryClient.setQueryData<ExportJobListResponse>(exportJobsKey(albumId), (current) => {
    if (!current) {
      return current;
    }
    const hasJob = current.items.some((item) => item.id === job.id);
    return {
      ...current,
      items: hasJob
        ? current.items.map((item) => (item.id === job.id ? job : item))
        : [job, ...current.items],
    };
  });
  void queryClient.invalidateQueries({ queryKey: exportJobsKey(albumId) });
}

export function useExportJobs(albumId: string | null) {
  return useQuery({
    queryKey: exportJobsKey(albumId),
    queryFn: ({ signal }) => albumsApi.listExportJobs(albumId ?? '', signal),
    enabled: Boolean(albumId),
    refetchInterval: (query) =>
      (query.state.data?.items ?? []).some((job) => isActiveExportJob(job.status)) ? 2_000 : false,
  });
}

export function useExportJob(jobId: string | null) {
  return useQuery({
    queryKey: exportJobKey(jobId),
    queryFn: ({ signal }) => albumsApi.getExportJob(jobId ?? '', signal),
    enabled: Boolean(jobId),
    refetchInterval: (query) => {
      const status = query.state.data?.job.status;
      return status && isActiveExportJob(status) ? 1_500 : false;
    },
  });
}

export function useCreateExportJob(albumId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CreateExportJobInput) => albumsApi.createExportJob(albumId, input),
    onSuccess: (result) => updateExportJobCaches(queryClient, albumId, result),
  });
}

function useExportJobAction(
  albumId: string,
  action: (jobId: string) => Promise<ExportJobResponse>,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (jobId: string) => action(jobId),
    onSuccess: (result) => updateExportJobCaches(queryClient, albumId, result),
  });
}

export function useCancelExportJob(albumId: string) {
  return useExportJobAction(albumId, (jobId) => albumsApi.cancelExportJob(jobId));
}

export function useRetryExportJob(albumId: string) {
  return useExportJobAction(albumId, (jobId) => albumsApi.retryExportJob(jobId));
}

export type { AlbumPageDetail };
