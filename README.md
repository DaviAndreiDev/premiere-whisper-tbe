# Premiere Whisper TBE (Text-Based Editing)

Extensão CEP para o Adobe Premiere Pro que substitui o painel nativo de Texto por uma edição baseada em texto que realmente funciona, não trava o Premiere e executa o ripple delete com precisão.

Utiliza o OpenAI Whisper rodando localmente no computador para transcrever áudio com precisão, sincronizar timestamps palavra por palavra e permitir a edição de vídeo apagando o texto transcrito.

---

## Por que essa extensão existe?

O painel de Text-Based Editing nativo do Premiere Pro possui problemas recorrentes:
- Transcrição lenta que frequentemente trava em porcentagens finais;
- Playhead direcionado a posições incorretas ao selecionar palavras;
- Cortes imprecisos que cortam o início de palavras adjacentes;
- Dependência desnecessária de conexões de nuvem e servidores instáveis.

Esta extensão resolve estes problemas operando de forma totalmente local, rápida e determinística.

---

## Funcionalidades

### 1. Transcrição Local com Whisper
- Processamento local via Python e OpenAI Whisper (suporte aos modelos `tiny`, `base`, `small` e `medium`).
- Operação offline, sem limites de minutos ou upload de arquivos para servidores externos.

### 2. Edição Baseada em Texto (Ripple Delete)
- O clique em qualquer palavra posiciona o playhead exatamente no timestamp correspondente na timeline.
- A seleção de trechos com `Del` executa o Ripple Delete instantâneo na timeline do Premiere.
- Opção configurável para seleção de trilhas vinculadas (A1 + V1 / B-roll), garantindo que vídeo e áudio sejam cortados em conjunto.

### 3. Detecção e Remoção de Hesitações em Lote (Fillers)
- Identificação automática de vícios de linguagem (*"éé"*, *"tipo"*, *"né"*, *"hum"*, *"ah"*).
- Remoção em lote de todos os vícios detectados em uma única ação na timeline.

### 4. Remoção de Silêncios por VU / RMS
- Análise de áudio para identificação de pausas silenciosas abaixo de um limiar de dB configurável.
- Remoção individual ou em lote das pausas detectadas.

### 5. Histórico de Desfazer/Refazer (Undo / Redo)
- Suporte a `Ctrl+Z` e `Ctrl+Y` diretamente no painel da extensão para restaurar o estado do texto e dos timestamps sincronizados.

### 6. Destaque Visual de Baixa Confiança (Low Confidence)
- Sinalização visual de palavras com pontuação de confiança da IA abaixo de um limiar ajustável (ex: < 0.7).

### 7. Transcrição Incremental
- Capacidade de transcrever apenas trechos novos ou lacunas da timeline sem reprocessar a sequência inteira.

### 8. Persistência Isolada por Projeto
- Armazenamento automático da transcrição estruturado por projeto e sequência (`NomeDoProjeto_NomeDaSequencia.json`).
- Troca automática de contexto e transcrição ao alternar entre diferentes projetos no Premiere Pro.

---

## Instalação

### Pré-requisitos
1. Adobe Premiere Pro (versão 2021 ou superior).
2. Python 3.8+ instalado com o pacote `openai-whisper` e `ffmpeg`:
   ```bash
   pip install openai-whisper
   ```
3. Modo de depuração de extensões CEP ativo no Windows (`PlayerDebugMode = 1`).

### Procedimento de Instalação
Abra o PowerShell no diretório do projeto e execute:
```powershell
.\install.ps1
```
O script copiará os arquivos para o diretório de extensões CEP do Premiere (`%APPDATA%\Adobe\CEP\extensions\com.whisper.captions`).

Reinicie o Premiere Pro e acesse a extensão em:
`Janela > Extensões > Whisper Captions`.

---

## Contribuição

> Nota aos contribuidores:
> Usa software Adobe da maneira mais moral possível (você sabe qual) e também sabe escrever código? Contribua com o projeto!

Pull requests, correções de bugs e melhorias são bem-vindos.

1. Faça o fork do repositório
2. Crie uma branch para sua alteração (`git checkout -b feature/minha-alteracao`)
3. Faça o commit das alterações (`git commit -m '[vX.Y.Z] Descrição da mudança'`)
4. Envie para o repositório remoto (`git push origin feature/minha-alteracao`)
5. Abra um Pull Request

---

## Licença

MIT License.
