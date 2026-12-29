import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { config, log } from './config.ts';

export interface Address {
  ip: string;
  url: string;
  /** 집 밖에서도 되는 Tailscale 주소인가 */
  far: boolean;
}
/** 가상 컴퓨터나 도커가 만든 연결. 휴대폰에서는 닿지 않으므로 열지 않는다 */
const VIRTUAL = /vEthernet|WSL|VirtualBox|VMware|Docker|Hyper-V|^br-|^veth|^virbr|^utun|^awdl|^llw/i;
export function addresses(nets = os.networkInterfaces(), port = config.port, only = config.lanAddress): Address[] {
  if (only) return [{ ip: only, url: `http://${only}:${port}`, far: false }];
  return Object.entries(nets)
    .flatMap(([name, L]) => (L ?? []).map((i) => ({ name, ...i })))
    .filter((i) => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.') && !VIRTUAL.test(i.name))
    .map((i) => {
      const [a, b] = i.address.split('.').map(Number);
      return {
        ip: i.address,
        url: `http://${i.address}:${port}`,
        far: a === 100 && b >= 64 && b < 128,
        private: a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b < 32),
      };
    })
    .filter((x) => x.far || x.private) // 공인 주소에는 스스로 문을 열지 않는다
    .sort((x, y) => +x.far - +y.far)
    .map(({ ip, url, far }) => ({ ip, url, far }));
}

/**
 * 같은 와이파이의 기기가 들어오는 문. 설정 화면에서 켜고 끈다.
 * 이 컴퓨터의 문(127.0.0.1)은 그대로 두고 와이파이 주소마다 따로 열어, 켜고 끌 때 앱을 다시 켤 필요가 없다.
 * 열려 있어도 기기마다 연결 코드를 한 번 넣어야 한다.
 */
export class Lan {
  private open = new Map<string, http.Server>();
  private make: () => http.Server;
  private file = path.join(config.data, 'lan.json');
  private wanted = false;
  /** 문을 열지 못한 이유 */
  error = '';
  constructor(make: () => http.Server) {
    this.make = make;
    try {
      this.wanted = JSON.parse(fs.readFileSync(this.file, 'utf8')).on === true;
    } catch {
      /* 처음에는 꺼져 있다 */
    }
  }
  /** .env의 FIBO_HOST로 이미 바깥에 열려 있는가 */
  get fixed() {
    return config.host !== '127.0.0.1';
  }
  get on() {
    return this.fixed || this.wanted;
  }
  start() {
    void this.sync();
    // 다른 와이파이로 옮기면 주소가 바뀐다
    setInterval(() => void this.sync(), 20000).unref();
  }
  async set(on: boolean) {
    this.wanted = on;
    fs.writeFileSync(this.file, JSON.stringify({ on }));
    await this.sync();
  }
  private async sync() {
    if (this.fixed) return;
    const want = new Set(this.wanted ? addresses().map((a) => a.ip) : []);
    for (const [ip, s] of this.open)
      if (!want.has(ip)) {
        this.open.delete(ip);
        s.close();
        s.closeAllConnections();
      }
    this.error = '';
    await Promise.all(
      [...want]
        .filter((ip) => !this.open.has(ip))
        .map(
          (ip) =>
            new Promise<void>((done) => {
              const s = this.make();
              this.open.set(ip, s);
              s.once('error', (e: NodeJS.ErrnoException) => {
                this.open.delete(ip);
                this.error =
                  e.code === 'EADDRINUSE'
                    ? `${ip}의 포트 ${config.port}를 다른 프로그램이 쓰고 있습니다`
                    : `${ip}에 문을 열지 못했습니다 (${e.code ?? '알 수 없음'})`;
                log(this.error);
                done();
              });
              s.listen(config.port, ip, () => {
                log(`휴대폰에서 접속: http://${ip}:${config.port}`);
                done();
              });
            }),
        ),
    );
  }
  stop() {
    for (const s of this.open.values()) s.close();
  }
}
