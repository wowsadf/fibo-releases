# 배포와 업데이트

## 어떻게 나가나

`npm run share`가 `share/`에 넷을 만든다.

| 파일 | 쓰임 |
|---|---|
| `Fibo.zip`, `Fibo.zip.sha256` | 처음 받는 사람. Windows와 Mac의 실행기, 빌드한 화면, 서버, 순수 JS 부품이 들어 있다 |
| `fibo.json`, `fibo.gz` | 켜져 있는 Fibo가 보는 새 버전의 이름·해시·서명과 내용 |
| `Fibo-update.fibo` | 인터넷 없이 옮길 업데이트 파일. 설정 → 열고 닫기에서 넣는다 |

공식 릴리즈는 관리자의 컴퓨터에서 시험을 모두 통과한 뒤 서명해 올린다. **서명 열쇠는 GitHub에도 저장소에도 없다.** 그래서 저장소나 계정이 뚫려도 이미 설치된 Fibo에 다른 프로그램을 밀어 넣을 수 없다.

## 갈라 쓰기 (fork)

자기 열쇠와 자기 저장소로 배포해야 한다.

```sh
export FIBO_SIGNING_KEY=../my-key.pem FIBO_PUBLIC_KEY=my-public.pem
node scripts/release.mjs init
```

`scripts/release.mjs`의 `repo`를 자기 저장소로 바꾼다. 열쇠를 잃어버리면 이미 나눠 준 Fibo를 업데이트할 수 없으니 따로 보관한다.

## 업데이트가 적용되는 순서

1. 켤 때, 켠 지 5분 뒤, 그 뒤로 3시간마다 최신 릴리즈의 `fibo.json`을 본다(`server/updater.ts`). `FIBO_UPDATES=0`이면 보지 않는다.
2. 더 높은 버전이면 `fibo.gz`를 받아 서명과 해시를 확인하고 `data/pending.fibo`에 둔다. 망가졌거나 서명이 다르면 버린다.
3. 열린 창이 2분 동안 없으면 다시 켠다. 창이 열려 있으면 "지금 바꾸기"를 보여 준다.
4. 실행기가 `user.db`를 백업하고 새 버전을 켠다. 켜진 것을 확인한 뒤에만 새 버전으로 정한다. 켜지지 않으면 이전 버전으로 돌아오고, 더 새로운 버전이 나올 때까지 다시 시도하지 않는다.

그림과 설정(`data`)은 건드리지 않는다. 쓰던 버전과 바로 앞 버전만 남긴다.

`scripts/start.mjs`와 `scripts/update.mjs`는 처음 받은 ZIP의 것이 끝까지 쓰인다. 업데이트로 바뀌는 것은 `scripts/run.mjs`부터다.

## 문제가 생기면

Fibo를 완전히 끄고 `data` 폴더와 `.env`를 따로 복사해 둔다. 데이터베이스의 버전은 낮추지 않는다. `data/backups`의 `user-before-*.db`가 업데이트 직전의 사본이다.

## 확인하는 시험

```sh
npm run share
node tests/release-smoke.mjs   # 풀기, 켜기, 업데이트, 되돌리기, 자료 지키기
node tests/auto-update.mjs     # 켜져 있는 동안의 자동 업데이트
```

GitHub Actions가 Windows와 Mac에서 같은 시험을 시험용 열쇠로 돌린다.
