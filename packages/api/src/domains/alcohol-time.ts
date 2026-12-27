import { queryOptions, useQuery } from '@tanstack/react-query';
import { ALCOHOL_TIME_QUERY_ID } from '../session-queries';

export const DEFAULT_ALCOHOL_TIME = '16:30';
export const ALCOHOL_TIME_REFRESH_MS = 60 * 60_000;

const INFOSCHERM_URL = 'https://infoscherm.gewis.nl/backoffice/api.php?query=alcoholtijd';
const INFOSCHERM_TIMEOUT_MS = 10_000;
const LONGEST_KEPT_BODY = 200;
const TIME_OF_DAY = /^(?:[01]?\d|2[0-3]):[0-5]\d$/;

export interface InfoschermAnswer {
  askedAt: number;
  status: number | null;
  body: string | null;
  error: string | null;
  time: string | null;
}

export interface AlcoholTime {
  startsAt: string;
  answer: InfoschermAnswer | null;
}

export async function askInfoscherm(): Promise<InfoschermAnswer> {
  const askedAt = Date.now();
  let status: number | null = null;
  try {
    const response = await fetch(
      new Request(INFOSCHERM_URL, { signal: AbortSignal.timeout(INFOSCHERM_TIMEOUT_MS) }),
    );
    status = response.status;
    const body = (await response.text()).trim();
    return {
      askedAt,
      status,
      body: body.slice(0, LONGEST_KEPT_BODY),
      error: null,
      time: response.ok && TIME_OF_DAY.test(body) ? body : null,
    };
  } catch (error) {
    return {
      askedAt,
      status,
      body: null,
      error: error instanceof Error ? error.message : String(error),
      time: null,
    };
  }
}

export function alcoholTimeOptions() {
  return queryOptions({
    queryKey: [{ _id: ALCOHOL_TIME_QUERY_ID }],
    queryFn: askInfoscherm,
    staleTime: ALCOHOL_TIME_REFRESH_MS,
    refetchInterval: ALCOHOL_TIME_REFRESH_MS,
    refetchIntervalInBackground: true,
    refetchOnReconnect: 'always',
    refetchOnWindowFocus: false,
  });
}

export function useAlcoholTime(): AlcoholTime {
  const { data: answer = null } = useQuery(alcoholTimeOptions());
  return { startsAt: answer?.time ?? DEFAULT_ALCOHOL_TIME, answer };
}
