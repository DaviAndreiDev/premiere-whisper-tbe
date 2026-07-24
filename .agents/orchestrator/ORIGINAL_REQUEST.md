# Original User Request

## 2026-07-23T20:14:14Z

Implement Phase 2 (Fase v2) features for the Adobe Premiere Pro Text-Based Editing extension (`extensao_premiere_whisper`).

Working directory: c:\Users\PC TRABALHO\Documents\Projetos\youtube\extensao_premiere_whisper
Integrity mode: development

## Requirements

### R1. Detecção e Remoção em Lote de Hesitações ("Fillers")
Detectar vícios de linguagem ("éé", "tipo", "né", "hum", "ah", etc.) no texto transcrito. Destacar no painel e permitir remoção em lote em 1 clique via Ripple Delete na timeline do Premiere.

### R2. Histórico de Desfazer/Refazer no Painel (Undo / Redo Stack)
Implementar pilha de desfazer (Ctrl+Z) e refazer (Ctrl+Y / Ctrl+Shift+Z) no painel de transcrição, restaurando o texto e a posição dos timestamps sincronizados com o estado da timeline.

### R3. Seleção de Trilhas Vinculadas (Linked Selection A1 + V1)
Permitir opção configurável na UI para escolher se o Ripple Delete afeta apenas a trilha de áudio A1 ou se inclui trilhas de vídeo (V1 / B-roll) linkadas.

### R4. Destaque Visual de Baixa Confiança ("Low Confidence")
Destacar visualmente palavras com score de confiança de IA abaixo de um limiar configurável (ex: < 0.7) para rápida revisão humana.

### R5. Transcrição "Apenas Trechos Novos" (Incremental)
Detectar trechos ou lacunas da timeline sem palavras no snapshot atual e permitir transcrever apenas os trechos faltantes sem reprocessar a sequência inteira.

## 2026-07-23T20:34:10Z

Project Orchestrator Successor (gen1) prompt:
Resume Phase 2 completion: Milestone 5 E2E Integration, Tier 5 Adversarial Coverage Hardening, and Forensic Audit.
Parent conversation ID: a5ed6b8d-426b-4c51-a4ad-90996efa58c0
