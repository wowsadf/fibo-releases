/** 컴퓨터(Windows)에서 열고 닫기: 따로 뜨는 창, 바탕화면 아이콘, 함께 시작, 알림 영역 아이콘 */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { config, log } from './config.ts';

export const WIN = process.platform === 'win32';
const launcher = process.env.FIBO_LAUNCH_ROOT ?? config.root;
const at = (...p: string[]) => path.join(config.root, ...p),
  prefFile = path.join(config.data, 'app.json');
export interface AppPref {
  /** 주소창이 없는 따로 뜨는 창으로 연다 */
  window: boolean;
}
export function appPref(): AppPref {
  try {
    return { window: JSON.parse(fs.readFileSync(prefFile, 'utf8')).window !== false };
  } catch {
    return { window: true };
  }
}
export const setAppPref = (p: AppPref) => fs.writeFileSync(prefFile, JSON.stringify(p));

/** 기본 브라우저가 Chrome이나 Edge면 그것으로, 아니면 깔려 있는 것으로 창을 띄운다 */
function chromium(): string | null {
  const e = process.env,
    dirs = [e.ProgramFiles, e['ProgramFiles(x86)'], e.LOCALAPPDATA].filter((x): x is string => !!x),
    find = (tail: string) => dirs.map((d) => path.join(d, tail)).find((f) => fs.existsSync(f)) ?? null,
    chrome = find('Google\\Chrome\\Application\\chrome.exe'),
    edge = find('Microsoft\\Edge\\Application\\msedge.exe');
  let id = '';
  try {
    id = execFileSync(
      'reg.exe',
      [
        'query',
        'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\http\\UserChoice',
        '/v',
        'ProgId',
      ],
      { windowsHide: true, timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] },
    ).toString();
  } catch {
    /* 정해 둔 기본 브라우저가 없다 */
  }
  return /edge/i.test(id) ? (edge ?? chrome) : (chrome ?? edge);
}
export function openWindow(url: string, inWindow = appPref().window) {
  const mac =
    process.platform === 'darwin' &&
    inWindow &&
    ['Google Chrome', 'Microsoft Edge'].find((x) => fs.existsSync('/Applications/' + x + '.app'));
  const app = WIN && inWindow ? chromium() : null,
    [c, a]: [string, string[]] = app
      ? [app, [`--app=${url}`]]
      : WIN
        ? ['cmd', ['/c', 'start', '', url]]
        : mac
          ? ['open', ['-na', mac, '--args', '--app=' + url]]
          : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(c, a, { stdio: 'ignore', detached: true, windowsHide: !app })
    .on('error', (e) => log('창을 열지 못했습니다', e))
    .unref();
}

type Place = 'Desktop' | 'Startup' | 'Programs';
/** 바로 가기를 만들거나 지우거나 있는지 본다. 한글 경로가 명령에 섞이지 않게 환경 변수로 넘긴다 */
function shortcut(place: Place, act: 'make' | 'drop' | 'has'): Promise<boolean> {
  const ps = `$ErrorActionPreference='Stop'
$d=if($env:F_DIR){Join-Path $env:F_DIR $env:F_PLACE}else{[Environment]::GetFolderPath($env:F_PLACE)}
$f=Join-Path $d 'Fibo.lnk'
if($env:F_ACT -eq 'has'){if(Test-Path -LiteralPath $f){$t=(New-Object -ComObject WScript.Shell).CreateShortcut($f).WorkingDirectory;if($t -eq $env:F_ROOT){exit 0}};exit 3}
if($env:F_ACT -eq 'drop'){if(Test-Path -LiteralPath $f){$old=(New-Object -ComObject WScript.Shell).CreateShortcut($f);if($old.WorkingDirectory -eq $env:F_ROOT){Remove-Item -LiteralPath $f}};exit 0}
if(!(Test-Path -LiteralPath $d)){New-Item -ItemType Directory $d|Out-Null}
$s=(New-Object -ComObject WScript.Shell).CreateShortcut($f)
$s.TargetPath=$env:F_NODE;$s.Arguments=$env:F_ARGS;$s.WorkingDirectory=$env:F_ROOT;$s.IconLocation=$env:F_ICON;$s.WindowStyle=7;$s.Description='Fibo';$s.Save();'yes'`;
  return new Promise((ok, no) =>
    spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], {
      windowsHide: true,
      stdio: 'ignore',
      timeout: 20000,
      env: {
        ...process.env,
        F_PLACE: place,
        F_ACT: act,
        F_ROOT: launcher,
        F_NODE: process.execPath,
        F_ARGS: `"${path.join(launcher, 'scripts', 'start.mjs')}"${place === 'Startup' ? ' --quiet' : ''}`,
        F_ICON: at('web', 'public', 'icon.ico'),
        F_DIR: process.env.FIBO_SHORTCUT_DIR ?? '',
      },
    })
      .on('error', no)
      .on('exit', (code) => (code === 0 || code === 3 ? ok(code === 0) : no(Error('바로 가기를 만들지 못했습니다')))),
  );
}
export const register = () => shortcut('Programs', 'make');
export const icon = (act: 'make' | 'has') => shortcut('Desktop', act);
export const autostart = (act: 'make' | 'drop' | 'has') => shortcut('Startup', act);

/**
 * 알림 영역(시계 옆)에 아이콘을 둔다. 서버가 꺼지면 스스로 아이콘을 치우고 끝난다.
 *
 * PowerShell을 한 번 거쳐 띄운다. 바로 띄우면 둘 중 하나가 된다. 분리해서 띄우면 창이 없다며 곧바로 끝나고,
 * 분리하지 않으면 서버와 함께 갑자기 죽어 빈 아이콘이 남는다.
 */
export function tray() {
  if (!WIN) return;
  const ps = `Start-Process powershell.exe -WindowStyle Hidden -ArgumentList ('-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$env:F_TRAY+'" -Port ${config.port} -Server ${process.pid} -Icon "'+$env:F_ICON+'"')`;
  spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
    stdio: 'ignore',
    windowsHide: true,
    env: { ...process.env, F_TRAY: at('scripts', 'tray.ps1'), F_ICON: at('web', 'public', 'icon.ico') },
  })
    .on('error', (e) => log('알림 영역 아이콘을 만들지 못했습니다', e))
    .unref();
}
/** 지금 프로그램이 끝나기를 기다렸다가 새로 켠다 */
export function relaunch() {
  spawn(process.execPath, [path.join(launcher, 'scripts', 'start.mjs'), '--no-open', '--after', String(process.pid)], {
    cwd: launcher,
    stdio: 'ignore',
    detached: true,
    windowsHide: true,
  }).unref();
}
