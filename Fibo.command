#!/bin/bash
# 배포본은 사용자 응용 프로그램을 등록하고 서버를 뒤에서 실행한다.
cd "$(dirname "$0")" || exit 1
# Node.js가 깔린 곳이 PATH에 없을 때도 찾는다 (Homebrew, 공식 설치 파일)
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
pause() { read -r -n 1 -s; }
if ! command -v node >/dev/null 2>&1; then
  printf '\n  이 맥에 Node.js가 없습니다.\n\n  아무 키나 누르면 내려받는 페이지가 열립니다.\n  LTS 버전을 설치한 뒤 Fibo.command를 다시 두 번 눌러 주세요.\n\n'
  pause
  open "https://nodejs.org/ko/download"
  exit 1
fi
if ! node scripts/start.mjs "$@"; then
  printf '\n  아무 키나 누르면 끝납니다.\n'
  pause
fi
