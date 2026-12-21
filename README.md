# Compras

Lista de compras pessoal, instalável no iPhone pelo Chrome. A lista fica numa planilha do Google Drive ("Compras"), de modo que o Claude também pode incluir itens.

- Lista única; cada item leva a cor do destino (BH azul, 7L laranja), com legenda fixa e filtro.
- Toque no item para marcar: ele fica riscado e desce para o fim. "Limpar comprados" tira da tela; na planilha a linha continua, marcada como Arquivado.
- Entrada por texto ou pelo ditado do teclado: "arroz, feijão e leite para BH" vira três itens de BH.
- Recorrentes: itens que já passaram pela planilha voltam com um toque.
- Preço opcional por item e loja (aba Preços), com histórico e preço por kg, L ou unidade.
- Aba Comparar: preço por unidade entre dois ou mais produtos.
- Recarrega a planilha ao abrir, ao puxar a tela para baixo e no botão ⟳. Sem sinal, mostra a última cópia e envia as alterações quando a conexão volta.

## Planilha

Aba Lista: Item | Quantidade | Local | Comprado | Incluído em | Origem | Seção | Comprado em | Arquivado | ID.
Para incluir um item por fora, basta preencher Item e Local ("Sete Lagoas" ou "BH"); o app completa o ID, a data e a Origem ("Claude") na próxima leitura.

## Ponte com a planilha

`Codigo.gs` é o script colado na planilha (Extensões > Apps Script) e implantado como App da Web. A senha real fica só no script da planilha e no telefone; neste repositório ela aparece como `TROQUE_PELA_SENHA`.
