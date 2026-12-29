on run
  set res to (POSIX path of (path to me)) & "Contents/Resources/"
  set appRoot to do shell script "/bin/cat " & quoted form of (res & "fibo-root")
  set nodePath to do shell script "/bin/cat " & quoted form of (res & "fibo-node")
  try
    do shell script "cd " & quoted form of appRoot & " && " & quoted form of nodePath & " scripts/start.mjs"
  on error detail
    display alert "Fibo" message detail as warning
  end try
end run
