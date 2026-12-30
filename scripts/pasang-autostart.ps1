# Mendaftarkan dashboard ke Task Scheduler supaya hidup sendiri.
#   (tanpa opsi)  jalan setiap kali Anda login ke Windows
#   -SaatBoot     jalan saat Windows menyala walau belum login (buka PowerShell sebagai Administrator; diminta password Windows)
#   -Hapus        lepaskan pendaftaran
param([switch]$SaatBoot, [switch]$Hapus)
$ErrorActionPreference = "Stop"
$name = "DashboardReels"
if ($Hapus) { Unregister-ScheduledTask -TaskName $name -Confirm:$false; Write-Host "Dilepas."; return }

$script = Join-Path $PSScriptRoot "jalankan-terus.cmd"
$action = New-ScheduledTaskAction -Execute $script
# Batas waktu 0: bawaan Windows mematikan tugas sesudah 3 hari.
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew
$user = "$env:USERDOMAIN\$env:USERNAME"
if ($SaatBoot) {
  $cred = Get-Credential -UserName $user -Message "Password Windows (disimpan oleh Task Scheduler)"
  Register-ScheduledTask -TaskName $name -Action $action -Settings $settings -Trigger (New-ScheduledTaskTrigger -AtStartup) -User $user -Password $cred.GetNetworkCredential().Password -Force | Out-Null
} else {
  Register-ScheduledTask -TaskName $name -Action $action -Settings $settings -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $user) -Force | Out-Null
}
Write-Host "Terpasang. Mulai sekarang juga dengan: Start-ScheduledTask -TaskName $name"
