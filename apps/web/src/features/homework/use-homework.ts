import { useQuery } from '@tanstack/react-query';
import {
  HomeworkResponseSchema,
  RealHomeworkResponseSchema,
} from '@xueersi/contracts';
import { getJson } from '@/lib/api';
import { businessToday, visibleHomework } from './model';

export function useHomework({
  date,
  endDate = date,
  child,
  sessionId,
  demo,
  enabled = true,
}: {
  date: string;
  endDate?: string;
  child: string;
  sessionId?: string;
  demo: boolean;
  enabled?: boolean;
}) {
  // 演示接口只提供当天合成数据，由各视图在缓存之外筛选日期与孩子。
  return useQuery({
    queryKey: demo
      ? ['demo-homework', businessToday()]
      : ['real-homework', sessionId, child, date, endDate],
    queryFn: async () => {
      if (demo) return getJson('/api/v1/demo/homework', HomeworkResponseSchema);
      const params = new URLSearchParams({ childId: child, date });
      if (endDate !== date) params.set('endDate', endDate);
      return getJson(
        `/api/v1/homework?${params}`,
        RealHomeworkResponseSchema,
        65000,
      );
    },
    select: (response) =>
      response.mode === 'demo'
        ? visibleHomework(response.items, date, child, endDate)
        : response.items.filter(
            (item) => item.date >= date && item.date <= endDate,
          ),
    enabled: enabled && (demo || !!sessionId),
    retry: false,
    gcTime: demo ? undefined : 0,
  });
}
