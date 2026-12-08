# Empacota a cidade 3D e copia para powerbi/recursos, de onde o gerar_pbip.py desempacota no relatorio.
# A cena e a do painel web: cena.js e geo.js sao copiados de painel/cidade antes do pacote (a fonte e la;
# tests/test_powerbi.py acusa copia diferente).
# Uso (na raiz do repositorio): powershell -File powerbi/cidade/empacotar.ps1
$ErrorActionPreference = "Stop"
$aqui = Split-Path -Parent $MyInvocation.MyCommand.Path
Push-Location $aqui
try {
    foreach ($arq in "cena.js", "geo.js") {
        Copy-Item (Join-Path $aqui "..\..\painel\cidade\$arq") (Join-Path $aqui "src\$arq") -Force
    }
    if (-not (Test-Path node_modules)) { npm ci --no-audit --no-fund }
    npx pbiviz package
    $guid = (Get-Content pbiviz.json -Raw | ConvertFrom-Json).visual.guid
    $pacote = Get-ChildItem dist -Filter "$guid.*.pbiviz" | Sort-Object LastWriteTime | Select-Object -Last 1
    Copy-Item $pacote.FullName (Join-Path $aqui "..\recursos\$guid.pbiviz") -Force
    Write-Output "copiado: recursos\$guid.pbiviz"
} finally { Pop-Location }
