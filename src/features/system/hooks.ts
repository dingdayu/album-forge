import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { systemApi, type UpdateAiSettingsInput } from './api';

export function useSystemInfo() {
  return useQuery({
    queryKey: ['system', 'info'],
    queryFn: ({ signal }) => systemApi.getInfo(signal),
    staleTime: 60_000,
  });
}

export function useReadiness() {
  return useQuery({
    queryKey: ['system', 'readiness'],
    queryFn: ({ signal }) => systemApi.getReadiness(signal),
    refetchInterval: 30_000,
    retry: false,
  });
}

export function useAiSettings() {
  return useQuery({
    queryKey: ['system', 'ai-settings'],
    queryFn: ({ signal }) => systemApi.getAiSettings(signal),
    staleTime: 0,
  });
}

export function useUpdateAiSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateAiSettingsInput) => systemApi.updateAiSettings(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['system', 'ai-settings'] });
      void queryClient.invalidateQueries({ queryKey: ['system', 'info'] });
    },
  });
}

export function useTestAi() {
  return useMutation({ mutationFn: () => systemApi.testAi() });
}

export function useSystemStatus() {
  const info = useSystemInfo();
  const readiness = useReadiness();

  return {
    info,
    readiness,
    isChecking: info.isPending || readiness.isPending,
    isOffline: info.isError && readiness.isError,
    isReady: readiness.data?.status === 'ready',
  };
}
