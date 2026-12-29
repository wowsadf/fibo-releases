import { dateOf, ymd, type Calendar } from './calendar.ts';
import { keyOf, type Interval } from './bars.ts';

/**
 * 시각 ↔ 봉 번호 변환기.
 * 자료 범위 안에서는 실제 봉을, 밖(더 과거·미래)에서는 거래 달력으로 센 가상 봉을 쓴다.
 * 그래서 4시간봉 자료가 2년치뿐이어도 2021년에 찍은 점의 봉 번호가 정확하다.
 */
export class TimeAxis {
  readonly k: number[];
  readonly t: number[];
  readonly iv: Interval;
  readonly cal: Calendar;
  readonly ext: boolean;
  private open: (d: number) => boolean;
  // 달력으로 센 바깥쪽 봉의 열쇠 (가까운 것부터)
  private fut: number[] = [];
  private futDay = 0;
  private pastDays: { day: number; cum: number; n: number }[] = [];
  private pastEnd = 0;

  constructor(k: number[], t: number[], iv: Interval, cal: Calendar, ext: boolean, tradingDays?: number[]) {
    this.k = k;
    this.t = t;
    this.iv = iv;
    this.cal = cal;
    this.ext = ext;
    if (tradingDays?.length) {
      // 실제 일봉이 있는 기간은 규칙보다 실제 거래일을 믿는다
      const s = new Set(tradingDays),
        a = tradingDays[0],
        z = tradingDays[tradingDays.length - 1];
      this.open = (d) => (d >= a && d <= z ? s.has(d) : cal.isOpen(d));
    } else this.open = cal.isOpen;
  }
  get last() {
    return this.k.length - 1;
  }

  private dayBars(day: number): number[] {
    const out: number[] = [],
      step = this.iv.n * 60;
    for (const s of this.cal.segments(day, this.ext))
      for (let x = s.start; x < s.end; x += step) if (!this.cal.silent?.(day, x, step)) out.push(x);
    return out;
  }
  private dayCount(day: number): number {
    if (this.cal.silent) return this.dayBars(day).length;
    let n = 0;
    for (const s of this.cal.segments(day, this.ext)) n += Math.ceil((s.end - s.start) / (this.iv.n * 60));
    return n;
  }
  private nextOpen(d: number) {
    do d++;
    while (!this.open(d));
    return d;
  }
  private prevOpen(d: number) {
    do d--;
    while (!this.open(d));
    return d;
  }
  private months(a: number, b: number) {
    const x = dateOf(a),
      y = dateOf(b);
    return ((y.y - x.y) * 12 + y.m - x.m) / this.iv.n;
  }
  private growFuture(until: (last: number, n: number) => boolean) {
    const base = this.k[this.last];
    if (!this.fut.length) this.futDay = this.cal.dayOf(base);
    let guard = 0;
    while (!until(this.fut.at(-1) ?? base, this.fut.length) && guard++ < 60000) {
      if (this.iv.kind === 'day') this.fut.push(this.nextOpen(this.fut.at(-1) ?? base));
      else {
        const add = !this.fut.length
          ? this.dayBars(this.futDay).filter((x) => x > base)
          : this.dayBars((this.futDay = this.nextOpen(this.futDay)));
        if (!add.length) add.push(...this.dayBars((this.futDay = this.nextOpen(this.futDay))));
        this.fut.push(...add);
      }
    }
  }
  private growPast(until: () => boolean) {
    const first = this.k[0];
    if (!this.pastDays.length) {
      const d = this.iv.kind === 'day' ? first : this.cal.dayOf(first);
      const n = this.iv.kind === 'day' ? 0 : this.dayBars(d).filter((x) => x < first).length;
      this.pastDays.push({ day: d, cum: n, n });
      this.pastEnd = n;
    }
    let guard = 0;
    while (!until() && guard++ < 40000) {
      const day = this.prevOpen(this.pastDays.at(-1)!.day);
      const n = this.iv.kind === 'day' ? 1 : this.dayCount(day);
      this.pastEnd += n;
      this.pastDays.push({ day, cum: this.pastEnd, n });
    }
  }

  /** 시각이 속한 봉 번호. 범위 밖이면 음수 또는 last보다 큰 수. */
  indexOf(t: number): number {
    return this.indexOfKey(keyOf(t, this.iv, this.cal, this.ext));
  }

  indexOfKey(key: number): number {
    const { k, iv } = this,
      n = k.length;
    if (!n) return 0;
    if (key >= k[0] && key <= k[n - 1]) {
      let a = 0,
        b = n - 1;
      while (a < b) {
        const m = (a + b + 1) >> 1;
        if (k[m] <= key) a = m;
        else b = m - 1;
      }
      return a;
    }
    const future = key > k[n - 1],
      ref = future ? k[n - 1] : k[0],
      at = future ? n - 1 : 0;
    if (iv.kind === 'week') return at + (key - ref) / (iv.n * 7);
    if (iv.kind === 'month') return at + this.months(ref, key);
    if (future) {
      this.growFuture((last) => last >= key);
      let a = -1,
        b = this.fut.length - 1;
      while (a < b) {
        const m = (a + b + 1) >> 1;
        if (this.fut[m] <= key) a = m;
        else b = m - 1;
      }
      return n + a;
    }
    const day = iv.kind === 'day' ? key : this.cal.dayOf(key);
    this.growPast(() => this.pastDays.at(-1)!.day <= day);
    let a = 0,
      b = this.pastDays.length - 1;
    while (a < b) {
      const m = (a + b) >> 1;
      if (this.pastDays[m].day <= day) b = m;
      else a = m + 1;
    }
    const p = this.pastDays[a];
    if (iv.kind === 'day') return -p.cum; // 휴장일이면 직전 거래일
    if (p.day !== day) return -(p.cum - p.n) - 1;
    const bars = this.dayBars(day);
    let j = 0;
    while (j + 1 < bars.length && bars[j + 1] <= key) j++;
    return -p.cum + j;
  }

  /** 봉 번호 → 열쇠 */
  keyAt(i: number): number {
    i = Math.round(i);
    const n = this.k.length;
    if (!n) return 0;
    if (i >= 0 && i < n) return this.k[i];
    const { iv } = this,
      future = i >= n,
      d = future ? i - n + 1 : i,
      ref = future ? this.k[n - 1] : this.k[0];
    if (iv.kind === 'week') return ref + d * 7 * iv.n;
    if (iv.kind === 'month') {
      const x = dateOf(ref);
      return ymd(x.y, x.m + d * iv.n, 1);
    }
    if (future) {
      this.growFuture((_, len) => len >= d);
      return this.fut[Math.min(d, this.fut.length) - 1];
    }
    const need = -d;
    this.growPast(() => this.pastEnd >= need);
    let a = 0,
      b = this.pastDays.length - 1;
    while (a < b) {
      const m = (a + b) >> 1;
      if (this.pastDays[m].cum >= need) b = m;
      else a = m + 1;
    }
    const p = this.pastDays[a];
    return iv.kind === 'day' ? p.day : this.dayBars(p.day)[p.cum - need];
  }
  /** 봉 번호 → 시작 시각(UTC 초). 그림의 점은 항상 이 값으로 저장한다. */
  timeAt(i: number): number {
    i = Math.round(i);
    if (i >= 0 && i < this.t.length) return this.t[i];
    let d = this.keyAt(i);
    if (this.iv.kind === 'min') return d;
    while (!this.open(d)) d++;
    return this.cal.segments(d, false)[0].start;
  }
  /** 화면 표시에 쓰는 날짜 번호 */
  dayAt(i: number): number {
    const k = this.keyAt(i);
    return this.iv.kind === 'min' ? this.cal.dayOf(k) : k;
  }
}

/** 봉이 끝나는 시각 (남은 시간 표시, 확정된 봉 판정) */
/** 봉 i가 들어 있는 거래일(주봉이면 그 주의 첫 거래일)이 시작하는 시각 */
export function dayStart(ax: TimeAxis, i: number): number {
  const { iv, cal } = ax,
    k = ax.keyAt(i);
  let d = iv.kind === 'min' ? cal.dayOf(k) : k;
  if (iv.kind !== 'min') while (!cal.isOpen(d)) d++;
  return cal.segments(d, true)[0]?.start ?? (iv.kind === 'min' ? k : barEnd(ax, i));
}
export function barEnd(ax: TimeAxis, i: number): number {
  const { iv, cal } = ax,
    k = ax.keyAt(i);
  if (iv.kind === 'min') {
    const s = cal.segments(cal.dayOf(k), ax.ext).find((q) => k >= q.start && k < q.end);
    return Math.min(k + iv.n * 60, s?.end ?? Infinity);
  }
  let d = iv.kind === 'day' ? k : ax.keyAt(i + 1) - 1;
  while (!cal.isOpen(d)) d--;
  return cal.segments(d, false)[0].end;
}
