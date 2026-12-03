import { useQuery } from '@tanstack/react-query';

import { systemApi } from './api';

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
