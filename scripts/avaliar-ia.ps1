# Prova da IA: conversas de teste com o modelo que está no .env, e o placar no fim.
# Não grava pedido nem manda mensagem. Com IA paga, gasta uns 100 mil tokens.
#
# Uso: scripts\avaliar-ia.ps1 [padaria | restaurante | salao]
param([string]$Perfil = '')
. (Join-Path $PSScriptRoot '_comum.ps1')
if ($Perfil -notmatch '^[\w-]*$') { throw 'Nome de perfil inválido.' }
$pastas = @('dados\exemplos', 'tests') | ForEach-Object { '-v'; (Join-Path $Raiz $_) + ':/projeto/' + ($_ -replace '\\', '/') + ':ro' }
Invoke-Compose run --rm --no-deps -T @pastas --entrypoint sh n8n -c "node /projeto/n8n/ferramentas/avaliar-ia.js $Perfil"
