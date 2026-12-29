import { Worker, parentPort, workerData, isMainThread } from 'node:worker_threads';
import { zstdDecompressSync } from 'node:zlib';
import { parquetMetadata, parquetRead } from 'hyparquet';
import { calendars } from '../shared/calendar.ts';
import { emptyBars, sanitize, type Bars } from '../shared/bars.ts';
import type { Split } from '../shared/yahoo.ts';
import { HttpError, Source } from './net.ts';

const archive = new Source('Syncster', 1, 1000);
const revision = 'eff0dac55d843b3b83caec819efa213021a3e3e5';
// 한 번에 대용량 파일 하나만 풀어 다중 차트의 메모리 사용량을 제한한다.
let queue = Promise.resolve();
export function usHours(code: string, before: number, daily: Bars, splits: Split[]) {
  const job = queue.then(() => fetchHours(code, before, daily, splits));
  queue = job.then(
    () => {},
    () => {},
  );
  return job;
}
async function fetchHours(code: string, before: number, daily: Bars, splits: Split[]) {
  if (!/^[A-Z][A-Z0-9.-]{0,14}$/.test(code)) throw Error('과거 자료가 없는 종목입니다');
  const url =
    'https://huggingface.co/datasets/syncster-data/historical-market-data/resolve/' +
    revision +
    '/data/stocks/1m/' +
    code[0] +
    '/' +
    code +
    '.parquet';
  const r = await archive.get(url, { timeout: 120000, retry: 0 }).catch((e) => {
    if (e instanceof HttpError && e.status === 404) throw Error('Syncster에 이 종목의 이전 시간봉이 없습니다');
    throw e;
  });
  if (!r.body) throw Error('과거 분봉 파일이 비어 있습니다');
  let size = 0;
  const chunks: Uint8Array[] = [];
  for await (const chunk of r.body) {
    size += chunk.length;
    if (size > 64 * 1024 * 1024) throw Error('과거 자료 크기 초과');
    chunks.push(chunk);
  }
  const file = new ArrayBuffer(size),
    data = new Uint8Array(file);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.length;
  }
  chunks.length = 0;
  return new Promise<Bars>((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), {
      workerData: { file, before, daily, splits },
      transferList: [file],
    });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', () => reject(Error('과거 자료 처리 중단')));
  });
}

// 원본에 이미 반영된 분할을 이중 적용하지 않는다. 일봉은 단위 대조에만 쓴다.
export function adjustHours(b: Bars, daily: Bars, splits: Split[]) {
  const cal = calendars.us,
    close = new Map(daily.t.map((t, i) => [cal.dayOf(t), daily.c[i]]));
  const events = splits.map((x) => ({ day: cal.dayOf(x.t), ratio: x.ratio })).sort((a, b) => a.day - b.day);
  const out = emptyBars();
  for (let i = 0, j; i < b.t.length; i = j) {
    const day = cal.dayOf(b.t[i]),
      [reg] = cal.segments(day, false),
      ref = close.get(day);
    let last = 0;
    for (j = i; j < b.t.length && cal.dayOf(b.t[j]) === day; j++)
      if (b.t[j] >= reg.start && b.t[j] < reg.end) last = b.c[j];
    if (!ref || !last) continue;
    const ratio = last / ref;
    let f = 1,
      combined = 1;
    for (const e of events)
      if (e.day > day) {
        combined *= e.ratio;
        if (Math.abs(ratio / combined - 1) < Math.abs(ratio / f - 1)) f = combined;
      }
    if (Math.abs(ratio / f - 1) > 0.04) continue;
    for (let p = i; p < j; p++) {
      out.t.push(b.t[p]);
      out.k.push(b.t[p]);
      for (const key of ['o', 'h', 'l', 'c'] as const) out[key].push(b[key][p] / f);
      out.v.push(b.v[p] * f);
    }
  }
  return out;
}

/** 정규장과 프리·애프터를 따로 집계한다. 행 그룹 경계에 걸친 시간도 한 봉이다. */
export async function decodeHours(file: ArrayBuffer, before: number, daily: Bars, splits: Split[]) {
  const metadata = parquetMetadata(file),
    cal = calendars.us,
    b = emptyBars();
  if (metadata.num_rows > 5000000n) throw Error('분봉 개수 초과');
  let rowStart = 0,
    j = -1,
    day = -1,
    segments: ReturnType<typeof cal.segments> = [],
    prev = 0;
  for (const group of metadata.row_groups) {
    const rowEnd = rowStart + Number(group.num_rows),
      cols: Record<string, Float64Array> = {};
    await parquetRead({
      file,
      metadata,
      rowStart,
      rowEnd,
      columns: ['ts', 'open', 'high', 'low', 'close', 'volume'],
      compressors: { ZSTD: (x, n) => zstdDecompressSync(x, { maxOutputLength: Math.min(n, 32 * 1024 * 1024) }) },
      parsers: { timestampFromMicroseconds: (x) => Number(x) / 1000 },
      onChunk: ({ columnName, columnData, rowStart: start }) => {
        const values = (cols[columnName] ??= new Float64Array(rowEnd - rowStart));
        for (let i = 0; i < columnData.length; i++) values[start - rowStart + i] = Number(columnData[i]);
      },
    });
    const { ts, open, high, low, close, volume } = cols;
    for (let i = 0; i < ts.length; i++) {
      const t = Number(ts[i]) / 1000;
      if (t >= before) break;
      if (t <= prev || !Number.isSafeInteger(t)) continue;
      prev = t;
      if (!segments.length || t >= segments.at(-1)!.end) {
        const d = cal.dayOf(t);
        if (d !== day) {
          day = d;
          segments = cal.isOpen(day) ? cal.segments(day, true) : [];
        }
      }
      const seg = segments.find((s) => s.start <= t && t < s.end);
      if (!seg) continue;
      const k = seg.start + Math.floor((t - seg.start) / 3600) * 3600;
      const o = Number(open[i]),
        h = Number(high[i]),
        l = Number(low[i]),
        c = Number(close[i]),
        v = Number(volume[i]);
      if (!(o > 0 && h > 0 && l > 0 && c > 0 && v >= 0 && Number.isFinite(o + h + l + c + v))) continue;
      if (b.t[j] !== k) {
        j++;
        b.t.push(k);
        b.o.push(o);
        b.h.push(h);
        b.l.push(l);
        b.c.push(c);
        b.v.push(v);
      } else {
        b.h[j] = Math.max(h, b.h[j]);
        b.l[j] = Math.min(l, b.l[j]);
        b.c[j] = c;
        b.v[j] += v;
      }
    }
    rowStart = rowEnd;
    if (Number(ts[ts.length - 1]) / 1000 >= before) break;
  }
  return adjustHours(sanitize(b).bars, daily, splits);
}
if (!isMainThread && workerData?.file instanceof ArrayBuffer) {
  const { file, before, daily, splits } = workerData;
  parentPort!.postMessage(await decodeHours(file, before, daily, splits));
}
