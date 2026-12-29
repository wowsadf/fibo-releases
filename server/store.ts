import { DatabaseSync, backup } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { log } from './config.ts';

/**
 * 사용자 자료 저장소 (그림·관심종목·배치·알림·스크립트·설정).
 *  - 모든 변경은 이력에 남는다. 지운 그림도 이력에서 되살릴 수 있다.
 *  - 디스크에 기록이 끝난 뒤에만 "저장됨"을 알린다 (synchronous=FULL).
 *  - 시작할 때 파일을 검사하고, 손상됐으면 원본을 따로 보관한 채 가장 최근 백업으로 복구한다.
 */
export const KINDS = [
  'drawing',
  'watchlist',
  'layout',
  'alert',
  'script',
  'setting',
  'preset',
  'event',
  'chart',
  /** TradingView에서 붙여넣은 묶음 원본 */
  'import',
] as const;
export type Kind = (typeof KINDS)[number];
export interface Doc {
  kind: Kind;
  id: string;
  rev: number;
  seq: number;
  at: number;
  deleted: boolean;
  body: any;
}
export interface Op {
  op: string;
  kind: Kind;
  id: string;
  base: number;
  deleted?: boolean;
  body?: any;
}
export interface OpResult {
  op: string;
  status: 'ok' | 'dup' | 'conflict' | 'rejected';
  rev?: number;
  seq?: number;
  reason?: string;
}
export interface BackupFile {
  format: 'fibo-backup';
  version: 1;
  createdAt: string;
  docs: { kind: Kind; id: string; rev: number; at: number; deleted: boolean; body: any }[];
  sha256: string;
}
const SCHEMA = 1,
  MAX_BODY = 2_000_000;
const digest = (docs: unknown) => createHash('sha256').update(JSON.stringify(docs)).digest('hex');

export class Store {
  readonly file: string;
  readonly backups: string;
  readonly mirror: string;
  db!: DatabaseSync;
  /** 시작할 때 일어난 복구 내용. 화면에 숨기지 않고 보여 준다. */
  recovery: string | null = null;
  lastBackup = 0;
  private dirty = false;
  private listeners = new Set<(d: Doc[], device: string) => void>();

  constructor(dir: string, mirror = '') {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'user.db');
    this.backups = path.join(dir, 'backups');
    this.mirror = mirror;
    fs.mkdirSync(this.backups, { recursive: true });
    try {
      this.open();
    } catch (e) {
      this.recover(e as Error);
    }
  }
  private open() {
    const db = new DatabaseSync(this.file);
    try {
      db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON');
      const ok = db.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
      if (ok.integrity_check !== 'ok') throw new Error(`파일 검사 실패: ${ok.integrity_check}`);
      const v = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
      if (v > SCHEMA)
        throw Object.assign(new Error('더 새로운 버전의 Fibo로 만든 자료입니다. 앱을 업데이트해 주세요.'), {
          fatal: true,
        });
      db.exec(`BEGIN;
        CREATE TABLE IF NOT EXISTS docs(kind TEXT NOT NULL, id TEXT NOT NULL, rev INTEGER NOT NULL, seq INTEGER NOT NULL, at INTEGER NOT NULL, deleted INTEGER NOT NULL, body TEXT, PRIMARY KEY(kind,id)) STRICT;
        CREATE INDEX IF NOT EXISTS docs_seq ON docs(seq);
        CREATE TABLE IF NOT EXISTS history(seq INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, id TEXT NOT NULL, rev INTEGER NOT NULL, at INTEGER NOT NULL, device TEXT NOT NULL, deleted INTEGER NOT NULL, body TEXT) STRICT;
        CREATE INDEX IF NOT EXISTS history_doc ON history(kind,id,rev);
        CREATE TABLE IF NOT EXISTS ops(op TEXT PRIMARY KEY, seq INTEGER NOT NULL, rev INTEGER NOT NULL, at INTEGER NOT NULL) STRICT;
        CREATE TABLE IF NOT EXISTS devices(token TEXT PRIMARY KEY, name TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER NOT NULL) STRICT;
        CREATE TABLE IF NOT EXISTS fired(id INTEGER PRIMARY KEY AUTOINCREMENT, alert TEXT NOT NULL, at INTEGER NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL, symbol TEXT NOT NULL, seen INTEGER NOT NULL DEFAULT 0) STRICT;
        CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT NOT NULL) STRICT;
        PRAGMA user_version=${SCHEMA}; COMMIT;`);
      this.db = db;
    } catch (e) {
      db.close();
      throw e;
    }
  }
  private recover(err: Error & { fatal?: boolean }) {
    const code = (err as Error & { errcode?: number }).errcode;
    if (err.fatal || (![11, 26].includes(code ?? 0) && !err.message.startsWith('파일 검사 실패:'))) throw err;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-'),
      keep = path.join(path.dirname(this.file), `손상보관-${stamp}`);
    fs.mkdirSync(keep);
    for (const s of ['', '-wal', '-shm'])
      if (fs.existsSync(this.file + s)) fs.renameSync(this.file + s, path.join(keep, path.basename(this.file) + s)); // 지우지 않고 보관한다
    for (const f of this.listBackups().reverse()) {
      try {
        fs.copyFileSync(path.join(this.backups, f.name), this.file);
        this.open();
        this.setKv('home', randomUUID());
        this.recovery = `자료 파일이 손상돼 ${new Date(f.at).toLocaleString('ko-KR')} 백업으로 복구했습니다. 손상된 원본은 ${path.basename(keep)} 폴더에 그대로 보관했습니다.`;
        log(this.recovery);
        return;
      } catch (e) {
        log('백업도 열 수 없음', f.name, e);
        fs.rmSync(this.file, { force: true });
      }
    }
    this.open();
    this.recovery = `자료 파일이 손상됐고 쓸 수 있는 백업이 없어 빈 상태로 시작했습니다. 손상된 원본은 ${path.basename(keep)} 폴더에 있습니다. 백업 파일이 있으면 설정에서 불러와 주세요.`;
    log(this.recovery);
  }

  onChange(f: (d: Doc[], device: string) => void) {
    this.listeners.add(f);
  }
  /** 이 자료 폴더의 이름표. 화면이 다른 자료(또는 백업으로 되돌아간 자료)에 이어졌는지 알아본다 */
  get home(): string {
    let h = this.kv('home');
    if (!h) this.setKv('home', (h = randomUUID()));
    return h;
  }
  private row = (r: any): Doc => ({
    kind: r.kind,
    id: r.id,
    rev: r.rev,
    seq: r.seq,
    at: r.at,
    deleted: !!r.deleted,
    body: r.body ? JSON.parse(r.body) : null,
  });
  get seq() {
    return (this.db.prepare('SELECT COALESCE(MAX(seq),0) s FROM history').get() as { s: number }).s;
  }
  since(seq: number): Doc[] {
    return this.db.prepare('SELECT * FROM docs WHERE seq>? ORDER BY seq').all(seq).map(this.row);
  }
  list(kind: Kind): Doc[] {
    return this.db.prepare('SELECT * FROM docs WHERE kind=? AND deleted=0 ORDER BY seq').all(kind).map(this.row);
  }
  get(kind: Kind, id: string): Doc | null {
    const r = this.db.prepare('SELECT * FROM docs WHERE kind=? AND id=?').get(kind, id);
    return r ? this.row(r) : null;
  }

  apply(ops: Op[], device: string): OpResult[] {
    const out: OpResult[] = [],
      changed: Doc[] = [],
      db = this.db;
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const o of ops) {
        const bad = this.check(o);
        if (bad) {
          out.push({ op: String(o?.op), status: 'rejected', reason: bad });
          continue;
        }
        const dup = db.prepare('SELECT seq,rev FROM ops WHERE op=?').get(o.op) as
          { seq: number; rev: number } | undefined;
        if (dup) {
          out.push({ op: o.op, status: 'dup', ...dup });
          continue;
        }
        const old = this.get(o.kind, o.id),
          at = Date.now(),
          rev = (old?.rev ?? 0) + 1,
          del = o.deleted ? 1 : 0;
        const body = del ? (old?.body ? JSON.stringify(old.body) : null) : JSON.stringify(o.body); // 지워도 내용은 남긴다
        if (old && !!old.deleted === !!del && JSON.stringify(old.body) === body) {
          db.prepare('INSERT INTO ops VALUES(?,?,?,?)').run(o.op, old.seq, old.rev, at);
          out.push({ op: o.op, status: 'ok', rev: old.rev, seq: old.seq });
          continue;
        }
        const seq = Number(
          db
            .prepare('INSERT INTO history(kind,id,rev,at,device,deleted,body) VALUES(?,?,?,?,?,?,?)')
            .run(o.kind, o.id, rev, at, device, del, body).lastInsertRowid,
        );
        db.prepare(
          'INSERT INTO docs VALUES(?,?,?,?,?,?,?) ON CONFLICT(kind,id) DO UPDATE SET rev=excluded.rev,seq=excluded.seq,at=excluded.at,deleted=excluded.deleted,body=excluded.body',
        ).run(o.kind, o.id, rev, seq, at, del, body);
        db.prepare('INSERT INTO ops VALUES(?,?,?,?)').run(o.op, seq, rev, at);
        out.push({ op: o.op, status: old && o.base !== old.rev ? 'conflict' : 'ok', rev, seq }); // 충돌해도 양쪽 모두 이력에 있다
        changed.push({ kind: o.kind, id: o.id, rev, seq, at, deleted: !!del, body: body ? JSON.parse(body) : null });
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    if (changed.length) {
      this.dirty = true;
      for (const f of this.listeners) f(changed, device);
    }
    return out;
  }
  private check(o: Op): string | null {
    if (!o || typeof o !== 'object' || typeof o.op !== 'string' || !o.op || o.op.length > 80)
      return '작업 번호가 없습니다';
    if (!KINDS.includes(o.kind)) return '알 수 없는 자료 종류입니다';
    if (typeof o.id !== 'string' || !/^[\w:.\-]{1,200}$/.test(o.id)) return '자료 이름이 올바르지 않습니다';
    if (o.deleted) return null;
    if (!o.body || typeof o.body !== 'object') return '내용이 없습니다';
    if (JSON.stringify(o.body).length > MAX_BODY) return '내용이 너무 큽니다';
    if (o.kind === 'drawing') {
      const p = o.body.points;
      if (!Array.isArray(p) || !p.length || p.some((q: any) => !Number.isFinite(q?.t) || !Number.isFinite(q?.p)))
        return '그림의 점이 올바르지 않습니다';
      if (typeof o.body.symbol !== 'string') return '그림의 종목이 없습니다';
    }
    return null;
  }
  history(kind: Kind, id: string) {
    return this.db
      .prepare('SELECT seq,rev,at,device,deleted,body FROM history WHERE kind=? AND id=? ORDER BY seq DESC LIMIT 200')
      .all(kind, id)
      .map((r: any) => ({ ...r, deleted: !!r.deleted, body: r.body ? JSON.parse(r.body) : null }));
  }
  trash(symbol?: string) {
    return this.db
      .prepare("SELECT * FROM docs WHERE kind='drawing' AND deleted=1 ORDER BY at DESC LIMIT 1000")
      .all()
      .map(this.row)
      .filter((d) => !symbol || d.body?.symbol === symbol);
  }

  // ── 백업 ──
  exportFile(): BackupFile {
    const docs = this.db
      .prepare('SELECT * FROM docs ORDER BY kind,id')
      .all()
      .map(this.row)
      .map(({ seq: _, ...d }) => d);
    return { format: 'fibo-backup', version: 1, createdAt: new Date().toISOString(), docs, sha256: digest(docs) };
  }
  /** 백업 파일 검사. 문제가 있으면 이유를 던진다. */
  static verify(f: any): BackupFile {
    if (!f || f.format !== 'fibo-backup' || !Array.isArray(f.docs)) throw new Error('Fibo 백업 파일이 아닙니다');
    if (f.version > 1) throw new Error('더 새로운 버전에서 만든 백업입니다. 앱을 업데이트해 주세요.');
    if (digest(f.docs) !== f.sha256) throw new Error('백업 파일의 내용이 바뀌었거나 손상됐습니다 (검사값 불일치)');
    return f;
  }
  /** 합치기: 여기 있는 자료를 지우지 않는다. 같은 자료는 더 최근 것을 남긴다. 바꾸기: 백업에 없는 자료를 지움 처리한다(이력에는 남는다). */
  async restore(f: BackupFile, mode: 'merge' | 'replace', dry: boolean) {
    const plan = { add: 0, update: 0, keep: 0, remove: 0 },
      ops: Op[] = [],
      tag = `복원-${f.sha256.slice(0, 12)}-${Date.now()}`,
      ids = new Set<string>();
    f.docs.forEach((d, i) => {
      ids.add(`${d.kind}/${d.id}`);
      const old = this.get(d.kind, d.id),
        same = old && old.deleted === d.deleted && JSON.stringify(old.body) === JSON.stringify(d.body);
      if (same || (!old && d.deleted) || (old && mode === 'merge' && old.at >= d.at)) {
        plan.keep++;
        return;
      }
      if (d.deleted) plan.remove++;
      else if (old && !old.deleted) plan.update++;
      else plan.add++;
      ops.push({ op: `${tag}-${i}`, kind: d.kind, id: d.id, base: old?.rev ?? 0, deleted: d.deleted, body: d.body });
    });
    if (mode === 'replace')
      for (const d of this.since(0))
        if (!d.deleted && !ids.has(`${d.kind}/${d.id}`)) {
          plan.remove++;
          ops.push({ op: `${tag}-x${d.seq}`, kind: d.kind, id: d.id, base: d.rev, deleted: true });
        }
    if (!dry) {
      await this.backup('복원전');
      const bad = this.apply(ops, '백업 복원').filter((r) => r.status === 'rejected');
      if (bad.length) throw new Error(`${bad.length}개 항목을 복원하지 못했습니다: ${bad[0].reason}`);
    }
    return plan;
  }
  listBackups() {
    return fs
      .readdirSync(this.backups)
      .filter((n) => /^user-.*\.db$/.test(n))
      .map((name) => {
        const s = fs.statSync(path.join(this.backups, name));
        return { name, at: s.mtimeMs, size: s.size };
      })
      .sort((a, b) => a.at - b.at);
  }
  async backup(tag = '') {
    const name = `user-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}${tag ? '-' + tag : ''}.db`,
      tmp = path.join(this.backups, `.${name}.tmp`),
      to = path.join(this.backups, name);
    await backup(this.db, tmp);
    const t = new DatabaseSync(tmp); // 만든 백업을 실제로 열어 검사한 뒤에만 인정한다
    try {
      t.exec('PRAGMA journal_mode=DELETE');
      if ((t.prepare('PRAGMA integrity_check').get() as any).integrity_check !== 'ok')
        throw new Error('백업 검사 실패');
    } finally {
      t.close();
    }
    fs.renameSync(tmp, to);
    this.lastBackup = Date.now();
    this.dirty = false;
    this.prune();
    if (this.mirror)
      try {
        fs.mkdirSync(this.mirror, { recursive: true });
        fs.writeFileSync(path.join(this.mirror, 'fibo-backup.json'), JSON.stringify(this.exportFile()));
      } catch (e) {
        log('두 번째 위치 백업 실패', e as Error);
      }
    return name;
  }
  /** 이틀치는 모두, 60일치는 하루 하나, 그 뒤는 한 달 하나씩 남긴다 */
  private prune() {
    const seen = new Set<string>(),
      now = Date.now();
    for (const f of this.listBackups().reverse()) {
      const age = (now - f.at) / 864e5,
        d = new Date(f.at).toISOString();
      if (age < 2) continue;
      const key = age < 60 ? d.slice(0, 10) : d.slice(0, 7);
      if (seen.has(key)) fs.rmSync(path.join(this.backups, f.name));
      else seen.add(key);
    }
  }
  /** 한 시간마다: 바뀐 것이 있거나 하루가 지났으면 백업한다 */
  async autoBackup() {
    const last = this.listBackups().at(-1)?.at ?? 0;
    this.lastBackup = last;
    if ((this.dirty && Date.now() - last > 36e5) || Date.now() - last > 864e5) await this.backup();
  }
  kv(k: string): any {
    const r = this.db.prepare('SELECT v FROM kv WHERE k=?').get(k) as { v: string } | undefined;
    return r ? JSON.parse(r.v) : undefined;
  }
  setKv(k: string, v: unknown) {
    this.db.prepare('INSERT INTO kv VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, JSON.stringify(v));
  }
  close() {
    this.db.close();
  }
}
