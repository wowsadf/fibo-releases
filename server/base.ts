import type { Bars } from '../shared/bars.ts';
import type { Split } from '../shared/yahoo.ts';

/** 저장하는 기본 봉. 나머지 간격은 모두 여기서 합성한다. */
export type Base = '1m' | '5m' | '15m' | '30m' | '60m' | '1d';
export const BASE_SEC: Record<Base, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '60m': 3600,
  '1d': 86400,
};
export const baseFor = (kind: string, n: number): Base =>
  kind !== 'min'
    ? '1d'
    : n % 60 === 0
      ? '60m'
      : n % 30 === 0
        ? '30m'
        : n % 15 === 0
          ? '15m'
          : n % 5 === 0
            ? '5m'
            : '1m';
export interface Fetched {
  bars: Bars;
  splits?: Split[];
  dividends?: { t: number; amount: number }[];
  name?: string;
  currency?: string;
  exchange?: string;
  source: string;
  /** 이웃과 동떨어진 값을 바로잡은 봉의 시각 */
  spikes?: number[];
  /** 다른 공급원과 견줘 틀린 것을 바로잡은 봉의 시각 */
  mended?: number[];
  /** 공급원에 없어 다른 자료로 계산한 봉의 시각. 진짜 봉이 있으면 덮지 않는다 */
  est?: number[];
  /** 이 자료를 볼 때 알아야 할 점 (화면에 그대로 보여 준다) */
  note?: string;
  depth?: string;
}
