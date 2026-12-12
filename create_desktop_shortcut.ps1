$ErrorActionPreference = "Stop"

$shortcutPath = Join-Path ([Environment]::GetFolderPath("Desktop")) "Manga Translator Backend.lnk"
$targetPath = Join-Path $PSScriptRoot "start_backend.bat"

if (-not (Test-Path $targetPath)) {
  Write-Host "Cannot find $targetPath"
  exit 1
}

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $targetPath
$shortcut.WorkingDirectory = $PSScriptRoot
$shortcut.Description = "Start local backend for AI Manga Translator"
$shortcut.Save()

Write-Host "Created desktop shortcut: $shortcutPath"
