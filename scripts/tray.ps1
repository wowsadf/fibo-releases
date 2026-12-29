# 알림 영역(시계 옆)의 Fibo 아이콘. 서버가 켜고, 서버가 꺼지면 스스로 끝난다.
param([int]$Port, [int]$Server, [string]$Icon)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
function Send-Fibo([string]$What) {
  try {
    Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:$Port/api/app" -Headers @{ 'x-fibo' = '1' } `
      -ContentType 'application/json' -Body (@{ do = $What } | ConvertTo-Json) -TimeoutSec 5 | Out-Null
  } catch { }
}
$n = New-Object System.Windows.Forms.NotifyIcon
$n.Icon = New-Object System.Drawing.Icon $Icon, 32, 32
$n.Text = 'Fibo - 알림을 확인하고 있습니다'
$m = New-Object System.Windows.Forms.ContextMenuStrip
$open = $m.Items.Add('Fibo 열기')
$open.Font = New-Object System.Drawing.Font $open.Font, ([System.Drawing.FontStyle]::Bold)
$open.add_Click({ Send-Fibo 'open' })
$m.Items.Add('다시 켜기').add_Click({ Send-Fibo 'restart' })
[void]$m.Items.Add('-')
$m.Items.Add('끄기 (알림도 멈춥니다)').add_Click({ Send-Fibo 'quit' })
$n.ContextMenuStrip = $m
$n.add_MouseClick({ if ($_.Button -eq 'Left') { Send-Fibo 'open' } })
$n.Visible = $true
try { . (Join-Path $PSScriptRoot 'window-icon.ps1') } catch { }
$t = New-Object System.Windows.Forms.Timer
$t.Interval = 2000
$t.add_Tick({
    if ($small -and $large) { [FiboIcon]::Refresh($small.Handle,$large.Handle) }
    if (-not (Get-Process -Id $Server -ErrorAction SilentlyContinue)) {
      $n.Visible = $false
      $n.Dispose()
      [System.Windows.Forms.Application]::Exit()
    }
  })
$t.Start()
[System.Windows.Forms.Application]::Run()
