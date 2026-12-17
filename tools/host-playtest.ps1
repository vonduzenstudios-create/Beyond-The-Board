# Launch from the repository root. No inbound firewall rule or account-wide installation.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$game = Split-Path -Parent $PSScriptRoot
$bundle = Join-Path $PSScriptRoot 'host-playtest.cjs'
# A packaged local launcher explicitly names its installation. Source installs use this checkout.
if ($env:BTB_PLAYTEST_ROOT -and (Test-Path -LiteralPath $bundle)) {
    $game = (Resolve-Path -LiteralPath $env:BTB_PLAYTEST_ROOT).ProviderPath
}
Write-Host ('Using game and spending record in ' + $game)
if (!(Test-Path -LiteralPath "$game\content-private\worlds\copper-hen\pack\delivery.json")) {
    throw 'The complete Beyond the Board installation with the Ratcatcher world pack is required.'
}
$node = (Get-Command node.exe).Source
if (!(Test-Path -LiteralPath $bundle) -and !(Test-Path -LiteralPath "$game\node_modules\tsx")) {
    throw 'Install the project dependencies before starting this host.'
}

# Report an active owner without touching the shared lock or starting a second host.
$ledgerLock = Join-Path $game '.data\server\spend\ledger.lock'
$ownerId = 0
if ((Test-Path -LiteralPath $ledgerLock) -and
    [int]::TryParse([string](Get-Content -LiteralPath $ledgerLock -Raw -ErrorAction SilentlyContinue), [ref]$ownerId) -and
    (Get-Process -Id $ownerId -ErrorAction SilentlyContinue)) {
    $message = "A game server is already running (process $ownerId). For private invites, use the existing Playtest host window. If you started the solo server, press Ctrl+C in its terminal and then reopen this launcher. Your saves and spending history are preserved."
    [void][Windows.Forms.MessageBox]::Show($message, 'Beyond the Board | Server already running')
    exit 0
}

# Pin the official Windows x64 release. Verify both existing and fresh downloads.
$dir = Join-Path $env:LOCALAPPDATA 'BeyondTheBoard\host'
[void][IO.Directory]::CreateDirectory($dir)
$exe = Join-Path $dir 'cloudflared-2026.12.1.exe'
$sha = 'a2d069c637a199e208a83fc38247ae7cccd128d90d2335ed74f31224cb83db3b'
if (!(Test-Path -LiteralPath $exe)) {
    Write-Host 'First launch: downloading the official Cloudflare tunnel helper (56 MB)...'
    $temp = Join-Path $dir ([guid]::NewGuid().ToString() + '.download')
    try {
        $ProgressPreference = 'SilentlyContinue'
        Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/cloudflare/cloudflared/releases/download/2026.12.1/cloudflared-windows-amd64.exe' -OutFile $temp
        if ((Get-FileHash -LiteralPath $temp -Algorithm SHA256).Hash -ne $sha) {throw 'Tunnel download failed verification.'}
        Move-Item -LiteralPath $temp -Destination $exe
    } finally {
        if (Test-Path -LiteralPath $temp) {Remove-Item -LiteralPath $temp}
    }
}
if ((Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash -ne $sha) {throw 'Tunnel helper failed verification.'}

$proc = New-Object Diagnostics.Process
$info = $proc.StartInfo
$info.WorkingDirectory = $game
$info.FileName = $node
$info.UseShellExecute = $false
$info.RedirectStandardInput = $true
$info.RedirectStandardOutput = $true
$info.CreateNoWindow = $true
$info.Arguments = '--import tsx apps/server/src/host-playtest.ts "' + $exe + '"'
if (Test-Path -LiteralPath $bundle) { $info.Arguments = '"' + $bundle + '" "' + $exe + '"' }
$window = New-Object Windows.Forms.Form
$window.Text = 'Beyond the Board  |  Playtest host'
$window.ClientSize = New-Object Drawing.Size(598,455)
$window.StartPosition = 'CenterScreen'
$window.FormBorderStyle = 'FixedDialog'
$window.MaximizeBox = $false
$window.Font = New-Object Drawing.Font('Segoe UI',10)
$window.BackColor = [Drawing.Color]::FromArgb(29,30,37)
$window.ForeColor = [Drawing.Color]::FromArgb(250,238,214)
function Add-HostControl($kind,$caption,$x,$y,$w,$h) {
    $item = New-Object ('Windows.Forms.' + $kind)
    $item.SetBounds($x,$y,$w,$h)
    $item.Text = $caption
    if($kind -eq 'Button'){
        $item.FlatStyle = 'Flat'
        $item.BackColor = [Drawing.Color]::FromArgb(48,61,64)
    }
    $window.Controls.Add($item)
    return $item
}
$heading=Add-HostControl Label 'Beyond the Board' 24 16 545 46
$heading.Font=New-Object Drawing.Font('Georgia',22)
$status=Add-HostControl Label 'Preparing The Ratcatcher...' 26 68 550 47
$budget=Add-HostControl Label '' 26 108 550 26
$buttons=@()
for($i=0;$i -lt 5;$i++){
    $label=if ($i -eq 0) {'Your game'} else {'Tester ' + $i}
    $action=if ($i -eq 0) {'Play on this PC'} else {'Copy private link'}
    $null=Add-HostControl Label $label 26 (147+42*$i) 220 28
    $button=Add-HostControl Button $action 326 (140+42*$i) 244 35
    $button.Enabled=$false
    $button.Add_Click({
        param($sender,$eventArgs)
        if($sender -eq $buttons[0]) { Start-Process -FilePath $sender.Tag }
        else {
            [Windows.Forms.Clipboard]::SetText($sender.Tag)
            $status.Text='Copied. Send this private link to one tester only.'
        }
    })
    $buttons += $button
}
$null=Add-HostControl Label 'Keep the same tester number for returning players. Restarting replaces the links and keeps each save.' 26 363 352 81
$quit=Add-HostControl Button 'Stop hosting' 398 378 172 42
$quit.Add_Click({$window.Close()})
$timer=New-Object Windows.Forms.Timer
$timer.Interval=250
$script:problem=$false
$timer.Add_Tick({
    if (!$script:line.IsCompleted) {return}
    $value=$script:line.GetAwaiter().GetResult()
    if ($null -eq $value) {
        $timer.Stop()
        foreach($b in $buttons){$b.Enabled=$false;$b.Tag=$null}
        if (!$script:problem) {$status.Text='The host stopped. Check the console for details.'}
        return
    }
    $script:line=$proc.StandardOutput.ReadLineAsync()
    if (!$value.StartsWith('{')) {return}
    $msg=ConvertFrom-Json -InputObject $value
    if($msg.error) {$status.Text=$msg.error; $script:problem=$true}
    if($msg.status) {$status.Text=$msg.status}
    if($msg.links) {
        $status.Text='The Ratcatcher   /   ' + $msg.model + '   /   Ready for players'
        for($i=0;$i -lt $buttons.Count;$i++){
            $buttons[$i].Tag=$msg.links[$i]
            $buttons[$i].Enabled=$true
        }
    }
    if($null -ne $msg.remaining) {
        $budget.Text=('Shared round budget    USD {0:F3} remaining of {1:F2}' -f $msg.remaining,$msg.cap)
    }
})
Write-Host 'Leave this window open. Use Stop hosting in the playtest window to finish.'
[void]$proc.Start()
try {
    $script:line=$proc.StandardOutput.ReadLineAsync()
    $timer.Start()
    [void]$window.ShowDialog()
} finally {
    $timer.Stop()
    if (!$proc.HasExited) {
        $proc.StandardInput.Close()
        if (!$proc.WaitForExit(6000)) { Write-Warning 'Host shutdown is still in progress.' }
    }
    $proc.Dispose()
    $window.Dispose()
}
