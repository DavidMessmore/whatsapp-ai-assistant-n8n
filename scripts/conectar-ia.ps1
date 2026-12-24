# Liga o bot a uma IA: Ollama (no PC, de graça), OpenRouter, Gemini, OpenAI,
# Claude ou outro serviço compatível com a API da OpenAI.
# Testa com um pedido de mentira e só então guarda no .env.
#
# Uso: scripts\conectar-ia.ps1                                  (pergunta tudo)
#      scripts\conectar-ia.ps1 -Servico ollama -Modelo qwen3.5:9b
#      scripts\conectar-ia.ps1 -Desligar                        (volta para só o menu)
param([string]$Servico, [string]$Modelo, [switch]$Desligar)
. (Join-Path $PSScriptRoot '_comum.ps1')

if ($Desligar) {
    Set-ValorEnv 'AI_ENABLED' 'false'
    Invoke-Compose up -d --wait
    Write-Host 'IA desligada. O bot continua atendendo pelo menu.'
    return
}

# Endereço de cada serviço, visto pelo n8n. host.docker.internal é este PC.
$servicos = [ordered]@{
    ollama     = 'http://host.docker.internal:11434/v1'
    openrouter = 'https://openrouter.ai/api/v1'
    gemini     = 'https://generativelanguage.googleapis.com/v1beta/openai'
    openai     = 'https://api.openai.com/v1'
    claude     = 'https://api.anthropic.com/v1'
    outro      = ''
}
if (-not $Servico) {
    Write-Host "Serviços: $($servicos.Keys -join ', ')"
    $Servico = (Read-Host 'Qual').Trim().ToLower()
}
if (-not $servicos.Contains($Servico)) { throw "Não conheço '$Servico'. Use: $($servicos.Keys -join ', ')." }
$url = $servicos[$Servico]
if (-not $url) { $url = (Read-Host 'Endereço da API (termina em /v1, em geral)').Trim() }
if (-not $Modelo) { $Modelo = (Read-Host 'Nome do modelo, como aparece no serviço').Trim() }

$chave = 'ollama'
if ($Servico -ne 'ollama') {
    $seguro = Read-Host 'Chave da API (não aparece na tela)' -AsSecureString
    $chave = (New-Object System.Net.NetworkCredential('', $seguro)).Password.Trim()
}
if ($url -notmatch '^https?://\S+$' -or $chave -notmatch '^\S+$' -or $Modelo -notmatch '^\S+$') { throw 'Faltou um dado, ou veio com espaço no meio. Rode de novo.' }

Write-Host 'Testando com um pedido de mentira (no Ollama, a primeira vez demora)...'
$resposta = (@{ url = $url; chave = $chave; modelo = $Modelo } | ConvertTo-Json) |
    & docker compose --env-file $ArquivoEnv -f $ArquivoCompose exec -T n8n node /projeto/n8n/ferramentas/testar-ia.js
if ($LASTEXITCODE -ne 0) {
    Write-Host 'Nada foi mudado.'
    exit 1
}
$teste = $resposta | ConvertFrom-Json

if ($Servico -eq 'ollama') {
    # Sem isto, ele descarrega o modelo após 5 minutos parado e a próxima resposta demora
    $teste.parametros | Add-Member -NotePropertyName 'keep_alive' -NotePropertyValue '30m' -Force
}
Set-ValorEnv 'LLM_BASE_URL' $url
Set-ValorEnv 'LLM_API_KEY' $chave
Set-ValorEnv 'LLM_MODEL' $Modelo
Set-ValorEnv 'LLM_PARAMETROS' ($teste.parametros | ConvertTo-Json -Compress)
Set-ValorEnv 'LLM_ESPERA_SEGUNDOS' $(if ($Servico -eq 'ollama') { '45' } else { '20' })
Set-ValorEnv 'AI_ENABLED' 'true'
Invoke-Compose up -d --wait
Write-Host "IA ligada: $Modelo. O teste levou $([math]::Round($teste.ms / 1000, 1)) s e usou $($teste.entrada + $teste.saida) tokens."
if ($Servico -ne 'ollama') {
    Write-Host 'Falta uma coisa: ponha um limite de gasto na sua conta desse serviço, e o preço do modelo no .env (AI_PRECO_...) para o resumo do dia.'
}
