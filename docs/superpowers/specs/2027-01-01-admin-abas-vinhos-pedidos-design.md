# Administração: abas, cadastro de vinhos e pedido manual

Aprovado pela dona da loja em 01/01/2027.

## Abas
Pedidos (abre primeiro) · Vinhos · Clube · Promoção · Configurações.
A aba fica no endereço (`admin.html#vinhos`). O aviso de assinaturas novas aparece na aba Clube.

## Vinhos
- `js/catalog.js` continua sendo a base (123 vinhos).
- O que for editado ou cadastrado no painel vai para a tabela `wines` e vale por
  cima da base (`Catalog.applyOverrides`), no servidor e no navegador.
- Fotos novas vão para a tabela `wine_images` (JPEG de até 900 px, reduzido no navegador).
- Não se exclui vinho: marca-se **Ocultar da loja** (pedidos e clube apontam para ele).
- Botão para baixar todos os vinhos em CSV.
- A planilha deixa de ser a origem dos preços.

Endpoints (sem função nova: o limite da Vercel é 12):
- `GET /api/stock?resource=wines` (público)
- `GET /api/stock?resource=image&slug=` (público)
- `POST /api/stock?action=wine` (admin)

## Preço
O pedido da loja é sempre cobrado pelo preço do servidor. Se ele estiver maior
que o que o cliente viu, o pedido volta com `409 price_changed` para ele conferir
(mesma regra já usada no frete).

## Pedido manual
`POST /api/orders?action=manual` (admin). Só o nome é obrigatório. Preço editável.
Entrega: cliente busca, eu entrego ou envio; endereço opcional (texto livre).
Frete zero por padrão, com "Cobrar frete". Pagamento: PIX, cartão ou dinheiro.
Data da venda (hoje por padrão, nunca futura). Baixa o estoque; cancelar devolve.
`orders` ganha a coluna `source` e `birth_date` passa a aceitar vazio.
