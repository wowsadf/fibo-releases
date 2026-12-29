/**
 * Fibo 알림 지킴이 — 컴퓨터가 꺼져 있을 때 대신 가격을 보고 휴대폰으로 알린다.
 *
 * 내 구글 계정의 Apps Script에서 돈다. Fibo가 켜져 있으면 2분마다 "켜져 있음" 신호가 와서 쉬고,
 * 신호가 5분 넘게 끊기면 1분마다 시세를 받아 알림선을 지났는지 본다. 선의 앞날 가격은 Fibo가 미리
 * 계산해 보내 두므로 여기서는 그림을 다시 계산하지 않는다.
 *
 * 설치: script.google.com에서 새 프로젝트를 만들고 이 글을 모두 붙여넣은 뒤, 배포 > 새 배포 > 웹 앱,
 * 액세스 권한 "모든 사용자"로 배포한다. 나온 주소를 Fibo의 설정 > 알림에 넣는다.
 */
var VERSION = 1;
/** 신호가 이만큼 끊기면 컴퓨터가 꺼진 것으로 본다 (초) */
var HOLD = 300;
var MIN = 60;

// ── 저장 ── 한 칸에 9KB까지라 나눠 담는다
function props() {
  return PropertiesService.getScriptProperties();
}
function save(name, v) {
  var s = JSON.stringify(v).replace(/[\u0080-\uffff]/g, function (c) {
      return '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4);
    }),
    p = props(),
    was = +(p.getProperty(name + '#') || 0),
    n = Math.ceil(s.length / 8000),
    o = {};
  for (var i = 0; i < n; i++) o[name + i] = s.slice(i * 8000, (i + 1) * 8000);
  o[name + '#'] = String(n);
  p.setProperties(o);
  for (; i < was; i++) p.deleteProperty(name + i);
}
function load(name, all) {
  var n = +(all[name + '#'] || 0),
    s = '';
  for (var i = 0; i < n; i++) s += all[name + i];
  return s ? JSON.parse(s) : null;
}
var fresh = function () {
  return { alerts: {}, events: [], seq: 0, queue: [], src: {}, bad: {}, last: 0, day: 0, ms: 0 };
};

// ── Fibo와 주고받기 ──
function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function doGet() {
  return out({ fibo: VERSION, paired: !!props().getProperty('key') });
}
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    if (!lock.tryLock(20000)) return out({ error: '다른 일을 하는 중입니다', again: true });
    return out(handle(JSON.parse(e.postData.contents)));
  } catch (x) {
    return out({ error: String((x && x.message) || x).slice(0, 300) });
  } finally {
    lock.releaseLock();
  }
}
function handle(m) {
  var p = props(),
    key = p.getProperty('key'),
    now = Date.now() / 1000;
  if (!key) {
    if (m.op !== 'pair' || String(m.key || '').length < 32)
      return { error: '아직 연결되지 않았습니다', unpaired: true };
    p.setProperty('key', (key = String(m.key)));
  }
  if (m.key !== key) return { error: '다른 Fibo와 연결돼 있습니다', badKey: true };
  if (m.op === 'off') {
    triggers(false);
    p.deleteAllProperties();
    return { ok: true };
  }
  if (m.op === 'pair') {
    triggers(true);
    return { ok: true, version: VERSION };
  }
  if (m.op === 'test') return test(m);
  var all = p.getProperties(),
    S = load('state', all) || fresh();
  if (m.ack)
    S.events = S.events.filter(function (x) {
      return x.id > m.ack;
    });
  var ran = p.getProperty('ran') === '1';
  if (m.op === 'pull') {
    // Fibo가 돌아왔다. 그동안의 일을 넘겨주고 쉰다
    p.setProperties({ beat: String(now), ran: '0' });
    save('state', S);
    return {
      ok: true,
      events: S.events,
      alerts: ran ? S.alerts : {},
      last: S.last,
      bad: S.bad,
      hash: p.getProperty('hash'),
    };
  }
  if (m.op === 'bye' || m.op === 'beat') {
    if (ran) return { ok: true, need: 'pull' };
    if (m.hash !== p.getProperty('hash')) return { ok: true, need: 'put' };
  }
  if (m.op === 'put') {
    save('plan', m.plan);
    p.setProperties({ hash: String(m.hash), ran: '0' });
    S.bad = {};
    S.warned = false;
  } else if (m.op !== 'beat' && m.op !== 'bye') return { error: '모르는 요청입니다' };
  S.alerts = m.alerts || {};
  save('state', S);
  p.setProperty('beat', m.op === 'bye' ? '0' : String(now));
  if (m.op === 'put') triggers(true);
  return { ok: true, last: S.last };
}
/** 다른 Fibo와 새로 연결하고 싶을 때 편집기에서 한 번 실행한다 */
function reset() {
  triggers(false);
  props().deleteAllProperties();
}
function triggers(on) {
  var L = ScriptApp.getProjectTriggers().filter(function (t) {
    return t.getHandlerFunction() === 'tick';
  });
  if (on && !L.length) ScriptApp.newTrigger('tick').timeBased().everyMinutes(1).create();
  if (!on)
    L.forEach(function (t) {
      ScriptApp.deleteTrigger(t);
    });
}

// ── 1분마다 ──
function tick() {
  var p = props(),
    now = Date.now() / 1000;
  if (now < +(p.getProperty('beat') || 0) + HOLD || !p.getProperty('hash')) return;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    var all = p.getProperties();
    if (now < +(all.beat || 0) + HOLD) return;
    var S = load('state', all) || fresh(),
      P = load('plan', all);
    if (!P) return;
    var day = Math.floor(now / 86400);
    if (S.day !== day) {
      S.day = day;
      S.ms = 0;
    }
    // 구글이 하루에 주는 시간(90분)을 넘길 것 같으면 한 번씩 건너뛴다. 봉으로 보므로 놓치지는 않고 늦어질 뿐이다
    if (S.ms > 70 * 60e3 && Math.floor(now / 60) % 3) return;
    run(P, S, now);
    S.last = now;
    S.ms += Date.now() - now * 1000 + 700;
    p.setProperty('ran', '1');
    save('state', S);
  } finally {
    lock.releaseLock();
  }
}
/** 그 시장이 a와 b 사이에 열린 적이 있는가. 시간표가 없으면 늘 열려 있다 */
function opened(ses, a, b) {
  if (!ses) return true;
  for (var i = 0; i < ses.length; i++) if (ses[i][0] < b && ses[i][1] > a) return true;
  return false;
}
/** 그 시각의 선 가격. 조각은 [시작, 끝, 한 봉의 길이, 가격, 봉마다 더할 값, 봉마다 곱할 값, 마지막 봉 번호] */
function priceAt(segs, t) {
  for (var i = 0; i < segs.length; i++) {
    var s = segs[i];
    if (t < s[0] || t >= s[1]) continue;
    var n = s[2] ? Math.min(Math.floor((t - s[0]) / s[2]), s[6]) : 0;
    return s[5] ? s[3] * Math.pow(s[5], n) : s[3] + (s[4] || 0) * n;
  }
  return NaN;
}
/** 봉 하나가 선을 지났는지. 한 봉 안에서 넘어갔다가 돌아온 것도 본다 */
function sweep(side, b, price, op) {
  if (side < 0 ? b.h < price : b.l > price) return { dir: 0, side: side };
  var end = Math.sign(b.c - price) || side,
    fits = function (d) {
      return op === 'cross' || (op === 'up') === d > 0;
    },
    past = side < 0 ? b.h > price : b.l < price;
  return { dir: fits(-side) ? -side : past && end === side && fits(side) ? side : 0, side: end };
}
function run(P, S, now) {
  var by = {},
    L = P.alerts.filter(function (a) {
      var s = S.alerts[a.id];
      return s && !s.off && !(a.exp && now * 1000 > a.exp) && opened(a.ses && P.ses[a.ses], s.c, now);
    });
  L.forEach(function (a) {
    (by[a.sym] = by[a.sym] || []).push(a);
  });
  var got = quotes(P, S, by, now),
    say = [];
  Object.keys(got).forEach(function (sym) {
    by[sym].forEach(function (a) {
      check(P, S, a, got[sym], now, say);
    });
  });
  // 오래 못 받으면 조용히 있지 않고 알린다
  var lost = Object.keys(S.bad).filter(function (k) {
    return !S.bad[k].told && now - S.bad[k].at > 20 * MIN;
  });
  if (lost.length) {
    lost.forEach(function (k) {
      S.bad[k].told = true;
    });
    say.push({
      t: 'Fibo: 시세를 받지 못하고 있습니다',
      b: lost.join(', ') + ' (' + S.bad[lost[0]].why + '). 받게 되면 그동안을 되짚어 알립니다.',
    });
  }
  if (P.until && !S.warned && now > P.until - 2 * 86400) {
    S.warned = true;
    say.push({
      t: 'Fibo: 컴퓨터를 한 번 켜 주세요',
      b: '그림 알림의 앞날 가격이 이틀 안에 끝납니다. 켜면 저절로 새로 보냅니다.',
    });
  }
  S.queue = send(P.ch, S.queue.concat(say)).slice(-40);
}
function check(P, S, a, r, now, say) {
  var s = S.alerts[a.id],
    ses = a.ses && P.ses[a.ses],
    B = r.bars,
    c = s.c,
    ref = NaN,
    side = s.s || {};
  for (var i = 0; i < B.length; i++) {
    var b = B[i];
    if (ses && !opened(ses, b.t, b.t + 1)) continue;
    if (b.t + r.step <= c) {
      ref = b.c;
      continue;
    }
    if (a.exp && b.t * 1000 > a.exp) break;
    // 컴퓨터가 보던 때와 겹치는 봉은 끝난 자리만 쓴다
    var part = b.t < c,
      bar = part ? { h: b.c, l: b.c, c: b.c } : b,
      live = b.t + r.step > now,
      next = {},
      hit = null;
    for (var k in side) next[k] = side[k];
    for (var j = 0; j < a.lines.length; j++) {
      var l = a.lines[j],
        price = priceAt(l.g, b.t),
        was = side[l.k] || (part ? 0 : Math.sign(ref - price) || 0);
      if (!(price === price)) continue;
      if (!was) {
        next[l.k] = Math.sign(bar.c - price);
        continue;
      }
      var q = sweep(was, bar, price, a.op);
      next[l.k] = q.side;
      if (q.dir && !hit) hit = { l: l, price: price, dir: q.dir };
    }
    ref = b.c;
    if (hit) {
      var bk = Math.floor((b.t + (a.offset || 0)) / a.per);
      if (a.once || s.k !== bk) {
        s.k = bk;
        var fmt = function (x) {
            return x.toFixed(a.dg).replace(/\B(?=(\d{3})+(?!\d))/g, function (m, o, all) {
              return o > all.indexOf('.') && all.indexOf('.') >= 0 ? '' : ',';
            });
          },
          what = (hit.l.n || '') + fmt(hit.price) + (hit.dir > 0 ? ' 위로' : ' 아래로'),
          more = '그때 고가 ' + fmt(bar.h) + ', 저가 ' + fmt(bar.l) + (r.alt ? '. ' + r.alt : '');
        S.events.push({ id: ++S.seq, a: a.id, t: b.t, w: what, x: more });
        S.events = S.events.slice(-200);
        if (a.push)
          say.push({ t: a.code + ' ' + (a.name || what), b: what + '. ' + more + (a.note ? '\n' + a.note : '') });
      }
      if (a.once) {
        s.off = true;
        break;
      }
    }
    if (live) break; // 만들어지는 중인 봉은 다음에 처음부터 다시 본다
    side = next;
    c = b.t + r.step;
  }
  s.s = side;
  // 거래가 뜸하면 봉이 없다. 늦게 오는 시세도 있으므로 30분은 남겨 둔다
  s.c = Math.max(c, now - 30 * MIN);
}
function each(o, f) {
  Object.keys(o).forEach(function (k) {
    f(o[k], k);
  });
}
/** 종목마다 마지막으로 본 때부터의 1분봉(오래됐으면 더 긴 봉). 막힌 곳이면 다음 곳에 묻는다 */
function quotes(P, S, by, now) {
  var got = {},
    want = Object.keys(by);
  for (var round = 0; round < 5 && want.length; round++) {
    var reqs = [],
      who = [];
    want.forEach(function (sym) {
      // 지난번에 되던 곳부터, 막히면 나머지를 차례로
      var F = P.feeds[sym],
        first = F[S.src[sym]] ? S.src[sym] : 0,
        i = round === 0 ? first : round <= first ? round - 1 : round;
      if (!F[i]) return;
      var from = Math.min.apply(
          null,
          by[sym].map(function (a) {
            return S.alerts[a.id].c;
          }),
        ),
        gap = now - from,
        w = gap < 14 * 3600 ? 0 : gap < 3 * 86400 ? 1 : 2;
      reqs.push(ask(F[i], w, from, now));
      who.push([sym, i, w]);
    });
    if (!reqs.length) break;
    var R;
    try {
      R = UrlFetchApp.fetchAll(reqs);
    } catch (x) {
      // 하나라도 이름을 찾지 못하면 모두 실패한다. 하나씩 다시 묻는다
      R = reqs.map(function (q) {
        try {
          return UrlFetchApp.fetchAll([q])[0];
        } catch (y) {
          return null;
        }
      });
    }
    want = [];
    who.forEach(function (x, n) {
      var sym = x[0],
        f = P.feeds[sym][x[1]],
        why = '';
      try {
        if (!R[n]) throw new Error('연결할 수 없음');
        if (R[n].getResponseCode() !== 200) throw new Error('응답 ' + R[n].getResponseCode());
        got[sym] = { bars: read(f, R[n].getContentText()), step: [60, 300, 3600][x[2]], alt: f.alt };
        S.src[sym] = x[1];
        delete S.bad[sym];
      } catch (e) {
        why = f.n + ' ' + String(e.message).slice(0, 80);
        S.bad[sym] = { at: (S.bad[sym] && S.bad[sym].at) || now, why: why, told: S.bad[sym] && S.bad[sym].told };
        want.push(sym);
      }
    });
  }
  return got;
}
function ask(f, w, from, now) {
  var a = from - 15 * MIN,
    z = now + MIN,
    iso = function (t) {
      return new Date(t * 1000).toISOString().slice(0, 19);
    },
    kst = function (t) {
      return iso(t + 32400)
        .replace(/\D/g, '')
        .slice(0, 12);
    },
    u = f.u
      .replace('{iv}', f.iv[w])
      .replace('{s0}', Math.floor(a))
      .replace('{s1}', Math.floor(z))
      .replace('{m0}', Math.floor(a) * 1000)
      .replace('{m1}', Math.floor(z) * 1000)
      .replace('{i0}', iso(a))
      .replace('{i1}', iso(z))
      .replace('{k0}', kst(a))
      .replace('{k1}', kst(z))
      .replace('{n}', Math.min(200, Math.ceil((z - a) / [60, 300, 3600][w]) + 2));
  return { url: u, muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' } };
}
/** 응답 → 시각 순서의 봉. 자리(f.at)는 [시각, 시가, 고가, 저가, 종가] */
function read(f, text) {
  var j = JSON.parse(text),
    r = [];
  if (f.yahoo) {
    var x = j.chart.result[0],
      q = x.indicators.quote[0];
    (x.timestamp || []).forEach(function (t, i) {
      if (q.close[i] != null) r.push({ t: t, h: q.high[i], l: q.low[i], c: q.close[i] });
    });
    // 맨 끝에 덧붙는 현재가 줄은 봉이 아니다
    if (r.length && r[r.length - 1].t % 60) r.pop();
    return r;
  }
  (f.path || '')
    .split('.')
    .filter(String)
    .forEach(function (k) {
      j =
        k === '*'
          ? j[
              Object.keys(j).filter(function (n) {
                return Array.isArray(j[n]);
              })[0]
            ]
          : j[k];
    });
  if (!Array.isArray(j)) throw new Error('응답의 모양이 다름');
  j.forEach(function (o) {
    var t = o[f.at[0]];
    t =
      f.unit === 'ms'
        ? t / 1000
        : f.unit === 'utc'
          ? Date.parse(t + 'Z') / 1000
          : f.unit === 'kst'
            ? Date.parse(String(t).replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d).*/, '$1-$2-$3T$4:$5:00+09:00')) / 1000
            : +t;
    var b = { t: t, h: +o[f.at[2]], l: +o[f.at[3]], c: +o[f.at[4]] };
    if (b.t > 0 && b.h >= b.l && b.c > 0) r.push(b);
  });
  return r.sort(function (a, b) {
    return a.t - b.t;
  });
}

// ── 보내기 ──
/** 못 보낸 것을 돌려준다. 다음 1분에 다시 보낸다 */
function send(ch, L) {
  if (L.length > 6)
    L = [
      {
        t: 'Fibo 알림 ' + L.length + '개',
        b: L.map(function (m) {
          return m.t;
        })
          .join('\n')
          .slice(0, 1500),
        n: L[0].n,
      },
    ];
  return L.filter(function (m) {
    m.n = (m.n || 0) + 1;
    var ok = false,
      post = function (u, b) {
        try {
          var c = UrlFetchApp.fetch(u, {
            method: 'post',
            contentType: 'application/json',
            payload: JSON.stringify(b),
            muteHttpExceptions: true,
          }).getResponseCode();
          if (c < 300) ok = true;
          else m.why = '응답 ' + c;
        } catch (x) {
          m.why = '연결할 수 없음';
        }
      };
    if (ch.ntfy) post('https://ntfy.sh/', { topic: ch.ntfy, title: m.t, message: m.b, priority: 4 });
    if (ch.tg)
      post('https://api.telegram.org/bot' + ch.tg + '/sendMessage', { chat_id: ch.chat, text: m.t + '\n' + m.b });
    // 메일은 켜 두었거나, 다른 길이 막혔을 때. ntfy는 보내는 곳(구글)의 주소마다 한도가 있어 막힐 수 있다
    if (ch.mail || !ok)
      try {
        var tail = !ok && m.why ? '\n\n휴대폰 앱으로는 보내지 못해 메일로 보냅니다 (' + m.why + ').' : '';
        MailApp.sendEmail(Session.getEffectiveUser().getEmail(), m.t, m.b + tail);
        ok = m.mailed = true;
      } catch (x) {
        m.why = '메일도 보내지 못함';
      }
    return !ok && m.n < 30;
  });
}
function test(m) {
  var now = Date.now() / 1000,
    msg = { t: 'Fibo 알림 시험', b: '컴퓨터가 꺼져 있을 때는 이렇게 알림이 옵니다.' },
    left = m.quiet ? [] : send(m.ch, [msg]);
  return {
    ok: true,
    sent: !left.length,
    why: msg.why,
    mailed: !!msg.mailed,
    feeds: (m.feeds || []).map(function (f) {
      try {
        var r = UrlFetchApp.fetchAll([ask(f, 0, now - (f.back || 1800), now)])[0],
          c = r.getResponseCode();
        if (c !== 200) return { n: f.n, ok: false, why: '응답 ' + c };
        var B = read(f, r.getContentText());
        return { n: f.n, ok: true, bars: B.length, last: B.length ? B[B.length - 1].t : 0 };
      } catch (x) {
        return { n: f.n, ok: false, why: String(x.message || x).slice(0, 100) };
      }
    }),
  };
}
