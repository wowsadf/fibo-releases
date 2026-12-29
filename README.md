<p align="center"><img src="web/public/icon.svg" width="72" alt=""></p>
<h1 align="center">Fibo</h1>
<p align="center">
  내 컴퓨터에서 도는 무료 차트. 추세선과 피보나치 채널을 정확하게 그리고, TradingView에서 그린 그림을 그대로 가져옵니다.<br>
  <a href="README.en.md">English</a> · <a href="docs/guide.md">사용 설명서</a> · <a href="https://github.com/wowsadf/fibo-releases/releases/latest">내려받기</a>
</p>
<p align="center">
  <a href="https://github.com/wowsadf/fibo-releases/actions/workflows/ci.yml"><img src="https://github.com/wowsadf/fibo-releases/actions/workflows/ci.yml/badge.svg" alt="시험"></a>
  <a href="https://github.com/wowsadf/fibo-releases/releases/latest"><img src="https://img.shields.io/github/v/release/wowsadf/fibo-releases?label=%EB%A6%B4%EB%A6%AC%EC%A6%88" alt="릴리즈"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT"></a>
</p>

![Fibo의 차트 화면](docs/images/chart-light.png)

## 왜 만들었나

- **그림이 어긋나지 않습니다.** 점은 화면 위치가 아니라 봉의 번호로 셉니다. 봉 간격을 바꾸거나, 주식이 분할되거나, 과거 자료가 늘어나도 제자리에 있습니다.
- **모르는 것은 그리지 않습니다.** 과거 봉이 모자라 자리를 정할 수 없는 그림은 틀리게 그리는 대신 보관하고 이유를 알려 줍니다. 시세가 늦으면 몇 분 늦는지 보여 줍니다.
- **내 것은 내 컴퓨터에만 있습니다.** 가입, 계정, 서버, 광고, 추적이 없습니다. 돈이 드는 기능도 없습니다.

## 할 수 있는 일

| | |
|---|---|
| **시장** | 미국·한국·일본 등 해외 거래소 40곳의 주식, 코인 거래소 13곳, 지수, 환율, 원자재, 선물, 금리, 경제지표. [전체 목록과 한계](docs/markets.md) |
| **그리기** | 추세선, 피보나치 채널·되돌림, 평행 채널, 도형, 글. 휴대폰에서는 확대경을 보며 찍습니다 |
| **가져오기** | TradingView에서 `Ctrl+C`, Fibo에서 `Ctrl+V`. 같은 그림을 두 번 넣어도 하나만 남습니다. [규칙](docs/tradingview-import.md) |
| **지표** | 독립 구현(TA-Lib 등)과 값을 맞춘 지표들, 더 긴 봉의 지표 겹치기, 지표로 알림 만들기 |
| **알림** | 가격, 그림, 지표. 컴퓨터가 꺼져 있을 때는 내 구글 계정의 무료 스크립트가 대신 지켜봅니다 |
| **비율** | `AAPL/QQQ`, `금/은`, 김치 프리미엄처럼 두 종목을 엮은 차트 |
| **연구** | 과거로 돌아가 다시 보기, Pine과 비슷한 문법의 조건식과 백테스트, 종목 거르기 |
| **휴대폰** | 같은 와이파이나 Tailscale로 접속. 그림이 실시간으로 이어집니다 |

| 어두운 화면 | 휴대폰 |
|---|---|
| ![어두운 화면](docs/images/chart-dark.png) | ![휴대폰 화면](docs/images/phone.png) |

그림 속의 선은 보기로 그린 것이며 투자 의견이 아닙니다.

## 켜기

[Node.js](https://nodejs.org/ko/download) 24 이상이 필요합니다.

1. [최신 릴리즈](https://github.com/wowsadf/fibo-releases/releases/latest)에서 **Fibo.zip**을 받아 풉니다.
2. Windows는 `Fibo.cmd`, Mac은 `Fibo.command`를 두 번 누릅니다.

새 버전은 저절로 받아 바뀝니다. 서명이 맞지 않는 파일은 받지 않고, 새 버전이 켜지지 않으면 이전 버전으로 돌아옵니다. 자세한 것은 [사용 설명서](docs/guide.md)에 있습니다.

소스로 켜려면:

```sh
git clone https://github.com/wowsadf/fibo-releases.git fibo
cd fibo
npm ci
npm start
```

## 고치기

```sh
npm run server      # 서버 (http://localhost:8790)
npm run dev         # 화면 개발 (http://localhost:5190, 서버가 켜져 있어야 합니다)
npm run typecheck
npm test
```

| 폴더 | 하는 일 |
|---|---|
| `shared/` | 서버와 화면이 함께 쓰는 계산: 시간축, 거래 달력, 그림, 지표, TradingView 자료 읽기 |
| `server/` | 시세 받기와 바로잡기, 저장, 알림, 업데이트. Node.js가 TypeScript를 그대로 실행합니다 |
| `web/` | 화면. Preact와 직접 만든 캔버스 차트 |
| `cloud/` | 컴퓨터 대신 알림을 지켜보는 구글 스크립트 |

[기여하기](CONTRIBUTING.md) · [바뀐 것](CHANGELOG.md) · [디자인 규칙](docs/design.md) · [배포](docs/release.md) · [보안 문제 알리기](SECURITY.md)

## 알아 둘 것

- 실제 주문 기능은 없고, 넣지 않습니다. 투자 조언이 아닙니다.
- 시세는 Yahoo, 네이버, 각 거래소 등이 공개한 자료를 사용자의 컴퓨터가 직접 받습니다. 늦거나 틀릴 수 있고, 각 제공처의 이용 조건은 사용자가 지켜야 합니다. 이 저장소에는 시세를 싣지 않습니다.
- TradingView, Inc.와 관계가 없습니다. TradingView에 접속하거나 자동으로 조작하지 않으며, 사용자가 직접 복사한 자료만 읽습니다. TradingView는 해당 회사의 상표입니다.

## 라이선스

[MIT](LICENSE). 함께 쓰는 부품의 라이선스는 [THIRD-PARTY.md](THIRD-PARTY.md)에 있습니다.
