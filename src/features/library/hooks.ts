import { keepPreviousData, useQuery } from '@tanstack/react-query';

import type { AssetListQuery } from '@/lib/assets/types';

import { libraryApi } from './api';

export function useAssets(query: AssetListQuery) {
  return useQuery({
    queryKey: ['assets', query],
    queryFn: ({ signal }) => libraryApi.list(query, signal),
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  });
}

export function useAssetDetail(id: string | null) {
  return useQuery({
    queryKey: ['asset', id],
    queryFn: ({ signal }) => libraryApi.detail(id ?? '', signal),
    enabled: Boolean(id),
  });
}
