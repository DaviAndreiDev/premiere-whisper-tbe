# 🎬 Premiere Whisper TBE (Text-Based Editing que Funciona)

> **Porque se dependesse da Adobe, a gente ainda estaria cortando vídeo no machado.**

Uma extensão CEP para o **Adobe Premiere Pro** que substitui o doloroso painel nativo de Texto por uma edição baseada em texto que **realmente funciona, não trava o Premiere e faz o ripple delete no lugar certo**.

Usamos o **OpenAI Whisper** rodando localmente no seu computador para transcrever o áudio com precisão cirúrgica, sincronizar timestamps palavra por palavra e permitir que você edite seu vídeo simplesmente apagando texto.

---

## 🚀 Por que essa extensão existe?

Se você já tentou usar o *Text-Based Editing* nativo do Premiere Pro, sabe a experiência:
- ⏳ Transcrição que demora uma eternidade ou simplesmente congela em 99%;
- 🎯 Playhead caindo no lugar errado na hora de selecionar a palavra;
- 💥 Cortes que comem o começo da palavra seguinte ou deixam restos indesejados;
- 🔒 Dependência de nuvem, servidor caindo ou limites arbitrários.

Essa extensão resolve tudo isso de forma **local, rápida e determinística**.

---

## ✨ Funcionalidades (Fase 2 Complete)

### 🎙️ 1. Transcrição Local com Whisper
- Transcreve direto no seu PC via script Python + Whisper (suporta modelos `tiny`, `base`, `small`, `medium`).
- Totalmente offline, sem custos por minuto e sem enviar seu projeto pra servidores da Adobe.

### ✂️ 2. Edição Baseada em Texto (Ripple Delete)
- Clique na palavra → o playhead vai **exatamente** para o tempo da palavra na timeline.
- Selecione um trecho e aperte `Del` (ou clique em Apagar) → **Ripple Delete instantâneo** na timeline do Premiere.
- Suporte a **Trilhas Vinculadas (A1 + V1 / B-roll)** para cortar vídeo e áudio juntos sem desincronizar.

### 🧠 3. Detecção e Remoção em Lote de Hesitações ("Fillers")
- Identifica automaticamente vícios de linguagem (*"éé"*, *"tipo"*, *"né"*, *"hum"*, *"ah"*).
- Permite apagar **todos os vícios em 1 clique** via corte ordenado na timeline.

### 🔇 4. Remoção de Silêncios por VU / RMS
- Escaneia o áudio real e encontra pausas quietas abaixo de um limiar de dB configurável.
- Apague silêncios individualmente ou todos de uma vez.

### ↩️ 5. Undo / Redo Integrado
- Pilha de Desfazer (`Ctrl+Z`) e Refazer (`Ctrl+Y`) diretamente no painel para restaurar texto e timestamps sincronizados com o estado da timeline.

### 🔍 6. Destaque de Baixa Confiança (Low Confidence)
- Sinaliza visualmente palavras com score de confiança da IA abaixo do limiar (ex: `< 0.7`) para rápida revisão humana.

### 🔄 7. Transcrição Incremental
- Transcreve apenas trechos novos ou lacunas da timeline sem precisar reprocessar a sequência inteira do zero.

### 📁 8. Persistência Inteligente por Projeto
- Salva o JSON de transcrição isolado por projeto e sequência (`NomeDoProjeto_NomeDaSequencia.json`).
- Ao alternar entre projetos no Premiere, o painel troca automaticamente a transcrição ou limpa a UI se for um projeto novo.

---

## 🛠️ Como Instalar

### Pré-requisitos
1. **Adobe Premiere Pro** (versão 2021+ recomendada)
2. **Python 3.8+** instalado no sistema com o pacote `openai-whisper` e `ffmpeg`:
   ```bash
   pip install openai-whisper
   ```
3. Ativar o modo de depuração de extensões CEP no Windows (PlayerDebugMode = 1).

### Instalação Rápida via PowerShell
Abra o PowerShell na pasta da extensão e execute:
```powershell
.\install.ps1
```
Isso copiará a extensão para o diretório de CEP da Adobe (`%APPDATA%\Adobe\CEP\extensions\com.whisper.captions`).

Depois, feche e reabra o Premiere Pro. A extensão estará disponível em:
`Janela > Extensões > Whisper Captions`.

---

## 🤝 Contribuição

> 💡 **Nota aos Contribuidores:**
> Usa software Adobe da maneira mais moral possível (você sabe qual 😉) e também sabe escrever código? Contribua com o projeto!

Pull requests, correções de bugs, melhorias de UI e novos recursos são super bem-vindos.

1. Faça um Fork do projeto
2. Crie sua branch (`git checkout -b feature/minha-feature`)
3. Commit suas mudanças (`git commit -m '[vX.Y.Z] Adiciona minha feature'`)
4. Push para a branch (`git push origin feature/minha-feature`)
5. Abra um Pull Request!

---

## 📜 Licença

MIT License. Livre para usar, modificar e distribuir. F*** Adobe! 🚀
