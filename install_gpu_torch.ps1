$ErrorActionPreference = "Stop"

$backendDir = Join-Path $PSScriptRoot "backend"
$python = Join-Path $backendDir "venv\Scripts\python.exe"

if (-not (Test-Path $python)) {
  Write-Host "Backend virtual environment was not found: $python"
  exit 1
}

Write-Host "Installing CUDA-enabled PyTorch for NVIDIA GPU..."
& $python -m pip install --upgrade --force-reinstall torch torchvision --index-url https://download.pytorch.org/whl/cu128

Write-Host "Checking CUDA..."
& $python -c "import torch; print('torch', torch.__version__); print('cuda_available', torch.cuda.is_available()); print('cuda_version', torch.version.cuda); print(torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'no cuda')"
