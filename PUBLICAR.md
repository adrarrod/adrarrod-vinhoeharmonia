# Como publicar o Vinho & Harmonia

## 1. Suba o código para o GitHub

    git remote add origin <url-do-seu-repositorio-no-github>
    git push -u origin master

## 2. Importe na Vercel

Em vercel.com → "Add New Project" → selecione este repositório. A Vercel detecta
automaticamente as funções em `/api`. Antes do primeiro deploy, adicione a
integração **Vercel Postgres** ao projeto (aba Storage) — ela cria a variável
`POSTGRES_URL` sozinha.

## 3. Configure as variáveis de ambiente

Em Project Settings → Environment Variables, adicione (veja `.env.example`):

- `ADMIN_PASSWORD` — senha do painel `/admin`.
- `ADMIN_SESSION_SECRET` — qualquer texto longo e aleatório.
- `PIX_KEY` — já vem como `contato@vinhoeharmonia.com.br`, troque se mudar.
- `MP_ACCESS_TOKEN` — token do Mercado Pago (Checkout Pro). Sem ele, o
  pagamento por cartão fica "em configuração" e só PIX funciona — o site
  continua operando normalmente.

> ✅ Os dois pontos que bloqueavam o pagamento por cartão foram corrigidos:
> 1. `lib/handlers/payment.js` agora relê o pedido gravado no banco (só o `orderId`
>    vem do navegador) — o valor cobrado não pode mais ser manipulado pelo cliente.
> 2. O retorno do Mercado Pago (`?pedido=X&pagamento=sucesso|falha|pendente`) é
>    tratado em `js/store.js`: a confirmação aparece e o carrinho é limpo.
>
> ⚠️ **`SITE_URL` precisa ser a URL pública em https.** O Mercado Pago recusa a
> criação da preferência (`400 auto_return invalid. back_url.success must be
> defined`) quando as `back_urls` apontam para `http://localhost`. Em produção,
> com a URL da Vercel, a preferência é criada normalmente.

- `MP_WEBHOOK_SECRET` — chave secreta que confirma que uma notificação de
  pagamento realmente veio do Mercado Pago (sem ela, `/api/mp-webhook` ignora
  toda notificação em vez de processar sem verificar a origem — e sem
  processar as notificações, o `status` do pedido não muda sozinho para
  "pago"/"pagamento_recusado"). Para configurar:
  1. No painel do Mercado Pago, vá em **Suas integrações** → sua aplicação →
     **Webhooks** → **Configurar notificação**.
  2. Em **URL de produção**, informe `https://www.vinhoeharmonia.com.br/api/mp-webhook`
     (troque pelo seu domínio se for diferente).
  3. Marque o evento **Pagamentos**.
  4. Salve e copie a **chave secreta** exibida — esse é o valor de `MP_WEBHOOK_SECRET`.
- `MELHOR_ENVIO_CLIENT_ID`, `MELHOR_ENVIO_CLIENT_SECRET`, `MELHOR_ENVIO_REDIRECT_URI`
  e `MELHOR_ENVIO_CEP_ORIGEM` — integração com o Melhor Envio. Sem elas (ou
  antes de conectar a conta), o frete usa a regra local (grátis a partir de
  R$150, R$15 fixo abaixo). Para configurar:
  1. Crie um app em **melhorenvio.com.br** → **Gerenciar** → **Meus Apps** →
     **Adicionar aplicação**. Anote o **Client ID** e o **Client Secret**.
  2. Em **Redirecionar para**, cadastre `https://www.vinhoeharmonia.com.br/api/melhor-envio-callback`
     (troque pelo seu domínio se for diferente) — esse mesmo valor vai em
     `MELHOR_ENVIO_REDIRECT_URI`.
  3. Defina `MELHOR_ENVIO_CEP_ORIGEM` com o CEP de onde os pacotes saem.
  4. Faça o deploy com essas variáveis configuradas, entre em `/admin.html`
     com a senha do painel e clique em **"Conectar Melhor Envio"** na seção
     "Frete — Melhor Envio". Você será levado à tela de login do Melhor Envio
     — **essa etapa é pessoal e intransferível: só você deve digitar sua senha
     ali**, nunca compartilhe essa senha com ninguém, incluindo o assistente
     que te ajudou a montar o site. Depois de autorizar, o painel volta
     mostrando "Conectado ✅".
  5. O token de acesso dura 30 dias e é renovado automaticamente pelo site
     usando o token de renovação (válido por 45 dias) — nenhuma ação manual é
     necessária depois da primeira conexão, a menos que o token de renovação
     também expire (aí basta clicar em "Conectar Melhor Envio" de novo).
- `SITE_URL` — a URL final do site na Vercel (ex.: `https://www.vinhoeharmonia.com.br`).

Depois de configurar, clique em "Redeploy".

## Antes de divulgar o site

O `index.html` sobe com alguns valores de exemplo que ficam **visíveis para o
público** (e para o Google) até serem trocados. Abra o arquivo e ajuste:

- **Cidade.** Procure por `[sua cidade]` — aparece no `<title>`, na
  `<meta name="description">`, nas descrições de Open Graph/Twitter e no JSON-LD.
  Troque todas as ocorrências pela cidade real de entrega.
- **Telefone e endereço no JSON-LD.** No bloco `<script type="application/ld+json">`
  (o `LiquorStore`), troque `"telephone": "+55 00 00000-0000"` e o `address` de
  exemplo (`"streetAddress": "Rua Exemplo, 000"`) pelos dados reais da loja. Esses
  campos alimentam a ficha do negócio na busca do Google.
- **Telefone e endereço no rodapé.** O mesmo endereço e telefone de exemplo também
  aparecem no rodapé visível da página — procure por `Rua Exemplo, 000` e
  `(00) 00000-0000`.
- **Domínio.** `https://www.vinhoeharmonia.com.br` está escrito direto no HTML em
  cinco lugares: `<link rel="canonical">`, `og:url`, `og:image`, `twitter:image` e,
  no JSON-LD, os campos `url` e `image`. Se o site for para outro domínio, troque
  todos (uma busca-e-substitui por `www.vinhoeharmonia.com.br` resolve), e
  também em `robots.txt` e `sitemap.xml`. URLs canônicas erradas atrapalham a
  indexação e quebram a prévia dos links no WhatsApp e nas redes sociais.
- **Domínio nos painéis (fora do código).** `SITE_URL` e
  `MELHOR_ENVIO_REDIRECT_URI` (variáveis na Vercel) precisam usar o mesmo domínio
  que está cadastrado no painel do Mercado Pago (webhook) e no do Melhor Envio
  (redirecionamento). Troque primeiro no painel e só depois na variável.
- **Pacote da cotação:** cada garrafa conta 1 kg e vai na caixa padrão de 6
  (medidas **provisórias** 27 x 18 x 33 cm, em `BOX` no `lib/freight.js`), mesmo
  que seja uma só. Acima de 6 garrafas são várias caixas, cotadas separadamente e
  somadas, sempre pela mesma transportadora. O valor fixo (quando o Melhor Envio
  falha) não muda com a quantidade.
- **Quem decide o frete cobrado é o servidor:** ao gravar o pedido ele cota de
  novo com o CEP e a quantidade de garrafas. Se der mais do que o cliente viu, o
  pedido volta com o valor novo para ele confirmar; se der menos, cobra o menor.
  Por isso a função de pedidos também usa as variáveis `MELHOR_ENVIO_*`.
- **Frete no valor fixo?** Se o frete mostrar sempre R$ 15, os registros da
  função `/api/freight-quote` na Vercel dizem o motivo (linhas que começam com
  `[frete]`).
- **Chave PIX.** A chave é `contato@vinhoeharmonia.com.br` (com o "e"). Se a chave
  cadastrada no banco mudar, troque em `js/store.js` e em `index.html` (veja a
  seção "Chave PIX" abaixo).

> ⚠️ **Depois de editar qualquer arquivo do app shell, incremente a versão do cache
> em `sw.js`.** O service worker serve esses arquivos do cache primeiro, sem
> revalidar — quem já visitou o site continua vendo a cidade, o telefone, o endereço,
> os preços e o domínio antigos até o nome do cache mudar. Troque
> `CACHE_NAME = 'vinho-harmonia-shell-v1'` para `'...-v2'`, depois `'...-v3'`, e assim
> por diante. Os arquivos cacheados são `index.html`, `css/styles.css`,
> `js/catalog.js`, `js/pricing.js` e `js/store.js` — a lista completa e atual está em
> `SHELL_ASSETS`, no topo do `sw.js`.

## Trocar o catálogo (produtos, preços, fotos)

**No dia a dia use o painel**, aba **Vinhos** (`/admin.html#vinhos`), sem publicar
nada:

- **Novo vinho:** nome, tipo, preço, país, uva, teor, estoque e foto (do
  computador ou do celular; o painel reduz a foto e a deixa quadrada). Descrição e
  até três harmonizações.
- **Editar:** muda qualquer dado, inclusive o preço. Vale na hora para a loja e
  para os próximos pedidos; pedidos antigos guardam o preço da época. Se o preço
  subir enquanto o cliente está comprando, o pedido não é gravado e a loja mostra
  o valor novo para ele conferir.
- **Ocultar da loja:** no lugar de excluir; o vinho continua no painel.
- **Baixar planilha:** todos os vinhos com preço e estoque, em CSV.

Os vinhos criados ou editados ficam no banco (tabelas `wines` e `wine_images`) e
**valem por cima do `js/catalog.js`**. A planilha não atualiza mais a loja: mudar
no código um vinho que já foi editado no painel não tem efeito. As listas
escolhidas à mão (Black Friday, Curadoria de Ano Novo) não ganham vinho novo
sozinhas.

Para mexer no catálogo pelo código: o catálogo base é o array `MENU` no topo de `js/catalog.js`. Cada vinho é um objeto
`{ slug, name, category, price, country, grape, image, description, abv, pairings, initialStock }`. Para
adicionar categorias novas (Branco, Rosé, Espumante), basta usar esses nomes no
campo `category` de novos itens — a navegação por abas já lê `Catalog.CATEGORIES`
automaticamente.

Para trocar fotos: coloque o arquivo novo em `img/`, aponte `image` para ele no
`js/catalog.js`, e rode `python3 scripts/optimize_images.py` de novo se quiser
que o script também otimize as novas fotos (ajuste o `SOURCE_MAP` no script).

Os filtros **País** e **Uva** da home são montados sozinhos a partir dos campos
`country` e `grape` de cada vinho (o número entre parênteses é a quantidade de
vinhos). Por isso o valor desses campos precisa estar padronizado: "Itália" e
"italia" virariam duas opções diferentes, e um erro de digitação na planilha
(como "Aegentina") aparece como um país novo. Corte de uvas escrito com barra,
como `Pinot Grigio / Riesling`, é separado: o vinho aparece ao filtrar por
qualquer uma das duas.

> ⚠️ `js/catalog.js` e `js/pricing.js` fazem parte do app shell cacheado pelo service
> worker: depois de mexer em produtos, preços, fotos ou cupons, **incremente o
> `CACHE_NAME` em `sw.js`** — veja o aviso no fim da seção "Antes de divulgar o site".
> Sem isso, quem já visitou o site continua vendo preços e produtos antigos.

Uma observação sobre nomes de arquivo: a Vercel roda em Linux, que diferencia
maiúsculas de minúsculas. `img/Foto.jpg` e `img/foto.jpg` são arquivos diferentes lá
(no Windows, não) — o valor de `image` no catálogo precisa bater exatamente com o nome
do arquivo. O `npm test` verifica isso.

## Estoque

O cliente nunca consegue comprar mais garrafas do que existem. Como funciona:

- **Onde fica o estoque:** no banco (tabela `stock`). O campo `initialStock` de
  cada vinho em `js/catalog.js` (vindo da coluna *Estoque* da planilha) é só a
  **semente**: na primeira vez que o site roda, cada vinho recebe esse número.
  Depois disso o banco é a fonte de verdade — mudar `initialStock` no
  `catalog.js` **não** altera o estoque de um vinho que já existe. Vinho novo
  no catálogo é semeado automaticamente.
- **Baixa:** no momento em que o cliente envia o pedido, de forma atômica (dois
  clientes pedindo a última garrafa ao mesmo tempo: só um leva; o outro vê "Ops!
  Alguém levou antes de você" e o carrinho é ajustado). Se o pedido falhar ao
  ser gravado, as garrafas voltam sozinhas.
- **Vitrine:** vinho com estoque 0 **fica escondido da loja** (categorias, busca,
  filtros de país/uva, página da Black Friday e link direto do vinho). Quando você
  repõe o estoque no painel, ele volta sozinho: a loja confere o estoque ao abrir
  e sempre que o cliente volta para a aba. Os contadores ("12 rótulos", "Italia
  (9)") contam só o que está à venda. Uma categoria que ficar sem nenhum vinho
  some junto com a aba dela. O carrinho respeita o limite de cada vinho, e quem
  já tinha um vinho esgotado no carrinho recebe o aviso e ele sai de lá.
  O que **não** muda: a lista de estoque do painel e os vinhos do clube já
  entregues ao assinante continuam mostrando todos os vinhos.
- **Ajustar / repor:** em `/admin.html`, aba **Vinhos** (digite a quantidade e
  clique em *Salvar*). É por aí que você atualiza o estoque, não pela planilha.
- **Pedido cancelado:** no card do pedido, botão **Cancelar pedido** — marca como
  "cancelado" e devolve as garrafas ao estoque (só na primeira vez).

**Venda direta** (fora do site): aba **Pedidos**, botão **Novo pedido**. Só o nome
do cliente é obrigatório. O frete começa zerado; marque *Cobrar frete* se houver.
O preço vem preenchido e pode ser alterado (desconto combinado). A venda baixa o
estoque, aparece com o selo **Venda direta** e o cancelamento devolve as garrafas.

Atenção: pedido em PIX que o cliente não pagar continua segurando as garrafas até
você cancelá-lo no painel; o mesmo vale para pedido com cartão recusado.

## Assinantes

Cadastro de assinantes (feito por você no painel) e a **Área do assinante**
(onde eles entram).

**Cadastro (painel `/admin.html`, aba Clube)**

- **Assinatura já ativa:** quem você cadastra aqui já entra com a assinatura do
  clube **Ativa** (aparece em "Assinatura do clube" no cartão e em "Minha
  assinatura" na área dele). Quem foi cadastrado **antes** dessa regra e ainda
  mostra "Você ainda não tem uma assinatura" ganha a assinatura pelo botão
  **Registrar como ativa**, no cartão dele.
- **Campos:** Nome e Telefone são obrigatórios. E-mail, Endereço, Complemento,
  Número, Bairro, Cidade, Estado (sigla, ex.: SP) e CEP são opcionais.
- **Banco:** tabela `subscribers`, criada/atualizada sozinha no primeiro uso.
  Telefone e CEP são guardados só com números e aparecem formatados na tela.
- **Telefone e e-mail não podem se repetir** (os dois servem de login). O painel
  avisa "Este celular/e-mail já está cadastrado em outro assinante".
- **Lista:** os mais novos primeiro, com filtro por nome, telefone ou e-mail.
  Cada card tem **Editar**, **Redefinir senha** e **Excluir** (os dois últimos
  pedem confirmação).
- **Editar:** os dados sobem para o formulário ("Editando: nome"); mude o que
  precisar e clique em *Salvar alterações* (ou *Cancelar edição*). Campo opcional
  apagado fica vazio no cadastro.

**Área do assinante (`/area-assinante.html`)**

- **Acesso:** link **Área do assinante** (no celular, "Assinante") no cabeçalho
  da home.
- **Login:** celular (com ou sem máscara) **ou** e-mail, mais a senha.
- **Senha inicial:** `123mudar`, para todo assinante (os já cadastrados também).
  Ela não é gravada no banco: assinante sem senha própria = senha inicial.
- **Trocar a senha:** o assinante troca quando quiser, na própria página: a seção
  **Senha** fica fechada, só com o botão *Alterar senha*; ao clicar, os campos
  abrem (de 6 a 100 caracteres, diferente da inicial). Enquanto usar a inicial, a
  página mostra um aviso para trocar. Senhas próprias ficam no banco só embaralhadas (scrypt).
- **Esqueci a senha:** não há envio de e-mail. O assinante fala com você e você
  clica em **Redefinir senha** no card dele: volta para `123mudar` e as sessões
  abertas dele são derrubadas.
- **Segurança:** 5 senhas erradas seguidas bloqueiam aquele acesso por 15 minutos.
  A sessão dura 7 dias e usa a mesma variável `ADMIN_SESSION_SECRET` do painel
  (nenhuma variável nova). Trocar ou redefinir a senha encerra as outras sessões.
- **Conteúdo:** o cartão do questionário e os **Vinhos do clube** (abaixo). Novas
  informações exclusivas entram em próximas etapas.
- **Limite da Vercel:** o plano gratuito aceita 12 funções em `api/`, e agora há
  exatamente 12. Para criar mais uma API será preciso juntar duas existentes
  (como foi feito com `api/subscriber-area.js`, que atende login, sessão e senha).
- **Ainda não existe:** cadastro pelo site pelo próprio cliente e envio de
  e-mail/WhatsApp.

## Contratação do clube (Clube V&H Personnalité)

Página `/clube.html`: apresentação, plano (R$ 120,00/mês, dois vinhos, frete
incluso), perguntas frequentes e o formulário de contratação em 5 etapas.

- **Interruptor:** a contratação só aceita cadastros com a variável
  **`CLUBE_ABERTO=true`** na Vercel (Settings → Environment Variables; depois é
  preciso um novo deploy). Sem ela, a página mostra "as contratações abrem em
  breve" e o servidor recusa qualquer cadastro. Quem já é cliente continua entrando
  normalmente na área do assinante.
- **Textos legais:** `/termos.html` (Termos de Uso e Condições de Compra e
  Assinatura) e `/privacidade.html` (Política de Privacidade) foram gerados dos
  documentos da loja, datados de 24/10/2026, e estão ligados no rodapé das páginas
  públicas. A versão é única para os dois: `LEGAL_VERSION` em `js/clube.js`
  (hoje `2026-12-13`) é gravada em cada aceite do cadastro. **Ao mudar qualquer um
  dos textos, atualize a data "Última atualização" nas páginas e troque o
  `LEGAL_VERSION`.** A janela de entrega do clube (do dia 15 ao último dia de cada
  mês) vale nos Termos, na página do clube e no resumo da contratação.
- **Antes de ligar o interruptor:**
  1. Conferir os pontos abertos dos textos (e-mail e endereço da empresa, regra do
     cancelamento: veja o resumo da última entrega) e os cookies descritos na
     Política (seção 8), que refletem o que o site usa hoje.
  2. Fazer um cadastro de teste completo e, depois, excluir esse assinante no painel.
- **Etapas do cliente:** 1) CEP (só estado de São Paulo) · 2) dados pessoais e
  senha · 3) endereço de entrega · 4) questionário de paladar, agora ou depois na
  área dele · 5) revisão, aceites e "Solicitar minha assinatura".
- **O que o servidor confere de novo:** CPF, celular, maioridade (18+), CEP e
  estado de São Paulo, senha, aceites obrigatórios e o questionário (se enviado).
  Nada é criado pela metade: se uma etapa falhar, a conta também é desfeita.
- **Cliente que já existe** (e-mail, celular ou CPF já cadastrados): o site manda
  entrar na área, sem criar um segundo cadastro. O cliente já cadastrado por você
  entra, abre o clube e só completa CPF, nascimento e endereço.
- **Freio:** a partir de 30 solicitações em uma hora, novas são seguradas por um
  tempo (proteção contra cadastro em massa).
- **Assinatura:** nasce **Aguardando pagamento** e só vira **Ativa** quando **você**
  confirma o pagamento no painel. Enviar o link não ativa nada, e o cliente não
  consegue mudar a situação. Cada mudança fica no histórico (quem, quando, nota).
  Situações: Aguardando pagamento, Ativa, Pagamento pendente, Cancelada, Suspensa.
  Uma assinatura Cancelada é definitiva: o cliente pode fazer uma nova solicitação.
  Um cliente não pode ter duas assinaturas abertas ao mesmo tempo.
- **No painel (`/admin.html`, aba Clube):** lista de solicitações
  com contador de novas e filtros (Aguardando pagamento, Ativas, Pendentes,
  Canceladas, Todas). Cada cartão mostra dados, CPF, nascimento, endereço (com
  aviso se for fora de SP), situação do questionário e datas. Você pode: colar o
  **link de pagamento**; **Enviar por e-mail** ou **por WhatsApp** (abre o seu
  e-mail/WhatsApp com a mensagem pronta; o CPF nunca vai na mensagem); **Marcar como
  enviado**; **Confirmar pagamento**; marcar **pagamento pendente**; **cancelar**; e
  ver o **histórico**. Em cada assinante, a linha "Assinatura do clube" mostra a
  situação, e **Registrar como ativa** cadastra quem já era assinante antes do site.
- **Na área do assinante:** cartões **Minha assinatura** (situação, valor e o
  botão do link de pagamento enquanto houver pagamento a fazer) e **Meus dados**
  (endereço de entrega e CPF só com os dois últimos números). Para mudar dados, o
  cliente fala com a loja.
- **O que ainda não existe (próximas etapas):** envio automático de e-mail
  (hoje: botões prontos de e-mail e WhatsApp); cobrança recorrente automática e
  pagamento direto na contratação ("Modalidade B": depende de confirmar o que o
  provedor de pagamento oferece); histórico de pagamentos; edição de dados pelo
  próprio cliente. A página não promete débito automático.
- **Privacidade:** o CEP digitado é consultado no serviço ViaCEP (viacep.com.br)
  só para preencher o endereço; isso está dito na Política de Privacidade (seção 8),
  junto com o cookie de sessão, o armazenamento local (maioridade, carrinho e
  último pedido), o Google Fonts e o Mercado Pago. Se um dia entrar uma ferramenta
  de análise ou publicidade, a seção 8 precisa ser atualizada.
- **Banco:** colunas novas em `subscribers` (CPF, nascimento, referência de
  entrega) e tabelas `subscriptions`, `subscription_events` e `consents`, todas
  criadas sozinhas. Apagar um assinante apaga também tudo isso dele.
- **Limite da Vercel:** continua em 12 funções em `api/`.

## Questionário do clube (Clube V&H Personnalité)

Questionário de perfil de paladar, com 12 perguntas em 4 etapas.

- **Quem responde:** o próprio assinante, **dentro da Área do assinante** (depois
  do login). A página mostra o celular e o nome da conta (só leitura) e pede o
  **e-mail** (obrigatório): ele é gravado no cadastro e não pode ser de outro
  assinante. Ninguém responde por outra pessoa: o servidor usa sempre o assinante
  da sessão, nunca um número digitado na página.
- **Página:** `/questionario.html`, aberta pelo cartão "Clube V&H Personnalité"
  da área do assinante. Tem introdução, barra de progresso, Voltar/Continuar,
  revisão com "Alterar" e envio. As obrigatórias são conferidas a cada etapa e
  de novo no servidor.
- **Perguntas e textos:** ficam em `js/questionario.js`, copiados do arquivo
  `questionario_clube_vh_personnalite.json` sem alteração (versão **1.0**). Para
  mudar uma pergunta no futuro, crie uma versão nova (1.1, 2.0…); as respostas
  antigas continuam guardadas com a versão em que foram dadas.
- **Respostas:** tabela `questionnaire_responses` (criada sozinha). Cada envio é
  uma linha nova, com versão e data; as respostas "atuais" são a mais recente e as
  anteriores ficam como histórico. Apagar um assinante apaga as respostas dele.
- **No painel (`/admin.html`, aba Clube):** cada cartão mostra
  "Questionário: respondido em … (n envios)" ou "pendente". **Ver respostas** abre
  as respostas agrupadas por etapa (a atual e as anteriores).
- **Exportar:** botão **Exportar respostas do questionário (CSV)**. Baixa um
  arquivo com uma linha por assinante que respondeu (resposta mais recente) e uma
  coluna por pergunta. Abre direto no Excel em português (acentos e `;`).
- **Privacidade:** a página explica para que as respostas são usadas. Ainda não
  existe uma Política de Privacidade no site: quando ela for publicada, é só
  colocar o link no comentário marcado em `questionario.html`.
- **Ainda não existe:** convite com link individual, cadastro de novos assinantes
  pelo site, e a curadoria dos dois vinhos por assinante (será registrada no
  painel depois). Não há recomendação automática nem IA.
- **Limite da Vercel:** continua em 12 funções em `api/`: o questionário usa as
  APIs que já existiam (`api/subscriber-area.js` e `api/subscribers.js`).

## Vinhos do clube (o que cada assinante recebe, por mês)

- **Cadastrar (painel `/admin.html`, aba Clube):** no cartão do assinante,
  botão **Vinhos do clube**. Escolha o **mês de entrega**, procure o vinho na
  lista (ela mostra a quantidade em estoque de cada um; "sem estoque" aparece
  quando é 0) e clique em *Adicionar*. O mesmo vinho não entra duas vezes no mesmo
  mês do mesmo assinante. *Remover* tira um vinho cadastrado por engano.
- **Estoque:** o cadastro **não altera** as quantidades. Elas continuam sendo
  ajustadas por você na seção Estoque.
- **O que o assinante vê:** na área dele, **Meus vinhos do clube**, agrupados por
  mês, no formato da vitrine (foto, nome, tipo, país, uva, teor alcoólico,
  harmonizações e descrição), **sem preço e sem botão de compra**.
- **Quando aparece:** o vinho só aparece para o assinante **a partir do primeiro
  dia do mês** de entrega (horário de São Paulo). Meses futuros ficam em segredo;
  no painel eles aparecem marcados "ainda não liberado para o assinante".
- **Avaliação:** de 1 a 5 estrelas, e o assinante pode mudar a nota depois. Só dá
  para avaliar vinhos já liberados. No painel, a nota de cada vinho aparece ao
  lado dele.
- **Banco:** tabela `club_wines`, criada sozinha. Apagar um assinante apaga os
  vinhos dele. Um vinho que saia do catálogo continua aparecendo no painel (pelo
  código), mas deixa de aparecer para o assinante.
- **Limite da Vercel:** continua em 12 funções em `api/` (usa `api/subscribers.js`
  e `api/subscriber-area.js`).

## Black Friday (promoção de preços)

Dez vinhos entram na promoção, com **30% de desconto no PIX** e **25% no cartão**.
Quem liga e desliga é você, no painel, e vale **na hora**, sem novo deploy.

- **Ligar/desligar:** em `/admin.html`, aba **Promoção**, botão
  **Ligar a Black Friday** (ou **Desligar**). Ele pede confirmação. Desligada, o
  banner das ofertas sai da loja e os pedidos novos saem sem desconto.
- **O que o cliente vê ao ligar:** aparece o banner "Ver as ofertas", que leva à página
  `index.html#black-friday` com os 10 vinhos. Em cada vinho da promoção (na
  página das ofertas, na vitrine, na busca e no popup): **De R$ 91,32** (riscado),
  **R$ 63,92 no PIX −30%** e **R$ 68,49 no cartão −25%**. No carrinho e no
  fechamento do pedido aparece a linha **"Desconto Black Friday"**, que muda
  quando ele troca entre PIX e cartão.
- **Quem calcula é o servidor.** O navegador só mostra: no pedido, o servidor
  confere se a promoção está ligada, recalcula o preço de cada vinho e o desconto
  pela forma de pagamento escolhida e grava o desconto no pedido (coluna
  `promo_discount`; o painel mostra "Desconto Black Friday" em cada pedido).
  Preço ou desconto enviados pelo navegador são ignorados.
- **Frete grátis (a partir de R$ 150,00):** conta o valor **já com desconto**. Duas
  garrafas que custam R$ 182,64 saem a R$ 127,84 no PIX, então ainda pagam frete.
- **Cupom PRIMEIRA10:** **não acumula** nos vinhos da promoção; continua valendo
  (10%) para os outros vinhos do mesmo pedido. A tela avisa o cliente.
- **Como o preço é calculado:** preço atual × (1 − desconto), arredondado em
  centavos, a mesma conta da sua planilha. Os preços da planilha estão no teste
  `test/promocao.test.js`, que confere os 20 valores (cartão e PIX) um a um.
- **Custo, fornecedor, imposto e lucro** da planilha **não** entram no site.
- **Trocar os vinhos ou os percentuais:** em `js/promocao.js` (lista `wines` e
  `rates`). Se um preço mudar em `js/catalog.js`, o preço promocional acompanha
  sozinho, mas o teste acima vai falhar até você atualizar a tabela dele.
- **Cartão:** o desconto de 25% só ajuda enquanto o pagamento por cartão estiver
  funcionando no Mercado Pago (hoje a conta ainda está com o bloqueio).
- **Banco:** tabela `settings` (guarda o interruptor) e coluna `promo_discount` em
  `orders`, criadas sozinhas.
- **Limite da Vercel:** continua em 12 funções em `api/` (o interruptor usa
  `api/stock.js`).

## Banners da home (coleções e avisos)

Os banners no alto da home (antes das Harmonizações) vêm de `js/colecoes.js`. Há
dois tipos:

- **Aviso** (`teaser: true`): o título aparece **em cima** da imagem e não há link
  nem página. Hoje não há nenhum aviso no ar: a home mostra o banner da
  **Curadoria de Ano Novo** (imagens em `colecoes-img/ano-novo-*.jpg`), com o botão
  "Ver a curadoria". Ele não tem prazo: fica no ar até ser tirado de
  `js/colecoes.js` (ou até ganhar um `until`).
- **Coleção** (ex.: Halloween, Ano Novo, Black Friday): o banner tem um botão; clicar
  abre `index.html#slug`, e a própria home passa a mostrar só os vinhos da
  coleção, com carrinho, estoque, popup e busca iguais aos da vitrine ("← Voltar
  à loja" ou o botão voltar do navegador retornam). O link `index.html#slug` pode
  ser compartilhado. A coleção **Black Friday** (botão "Ver as ofertas") só
  aparece com a promoção **ligada** no painel; nesse caso ela fica abaixo do
  banner de Ano Novo. O aviso "Estamos preparando a Black Friday" e a coleção do
  Halloween foram removidos (links antigos, como `index.html#halloween`, apenas
  abrem a loja).
- **`showWhen`:** liga um banner ao interruptor da promoção: `'promo-on'` só
  aparece com a Black Friday ligada e `'promo-off'` só com ela desligada.

Para criar um banner novo:

1. Coloque dois recortes da imagem em `colecoes-img/`: um largo para o computador
   (5:2, ex.: 1600x640) e um mais fechado para o celular (2:1, ex. 960x480).
   Confira se o texto da imagem não é cortado nos dois.
2. Em `js/colecoes.js`, acrescente um objeto a `COLLECTIONS` com `slug` (letras
   minúsculas, números e hífen — é o que aparece depois do `#`), `title`,
   `bannerAlt`, `bannerDesktop`, `bannerMobile` e, se quiser, `until`. Para uma
   **coleção**, acrescente também `intro`, `ctaText` e `wines`. Para um **aviso**,
   `teaser: true` (sem `wines`).
3. Rode `npm test`: ele confere se todo vinho existe no catálogo, se as imagens
   existem e se nada sobrou na pasta.
4. Incremente o `CACHE_NAME` em `sw.js`.

**O banner sai do ar sozinho** quando tem `until`: é o primeiro dia em que ele já
NÃO aparece. Para estender, mude essa data; para deixá-lo no ar sem prazo, apague
a linha `until`. Se um vinho de uma coleção for tirado do catálogo, o `npm test`
falha até você tirá-lo também de `wines`.

## Google Analytics e aviso de cookies

`js/analytics.js` (ID `G-WMMJF4HPWJ`) só carrega o Analytics depois que o cliente
clica em **Aceitar**, e só no domínio `vinhoeharmonia.com.br` (testes no
computador não entram). Sem publicidade e sem dado pessoal. O link
**Preferências de cookies**, no rodapé, permite mudar a escolha.

- **Etapas registradas:** ver vinho (`view_item`), adicionar ao carrinho
  (`add_to_cart`), abrir a finalização (`begin_checkout`) e enviar o pedido
  (`purchase`). Atenção: `purchase` é **pedido registrado**, não pagamento
  confirmado.
- **Onde ver:** em analytics.google.com, relatório **Tempo real** (para testar) e
  **Monetização** (etapas da compra).
- Área do assinante, questionário e painel não são medidos.

## Curadoria de Ano Novo

Página dentro da própria loja, em **`index.html#ano-novo`**
(no ar: `https://www.vinhoeharmonia.com.br/#ano-novo`). Seis pratos (Peru Assado,
Churrasco, Bacalhau, Lombo, Salmão e, por último, Bolo de Chocolate), cada um com uma animação à esquerda e os
vinhos à direita (no celular, a animação em cima), com o mesmo carrinho, estoque,
popup e finalização da vitrine. Reaproveita a curadoria de Natal (por isso as
animações estão em `natal-video/`); o endereço antigo `#natal` apenas abre a loja.

- **Como o cliente chega:** pelo banner de Ano Novo na home, botão **"Ver a
  curadoria"**.
- **Para tirar do ar depois das festas:** em `js/colecoes.js`, remova a coleção
  `ano-novo` (ou acrescente `until`), ajuste os testes e o `CACHE_NAME` em `sw.js`.
  Para esconder só o banner e manter o endereço funcionando, use `hidden: true`.
- **Trocar vinhos de um prato:** lista `NATAL_DISHES` em `js/colecoes.js` (e a
  lista `MENU_DE_ANO_NOVO` em `test/ano-novo.test.js`).
- **Estoque:** vinho esgotado some do prato; prato sem nenhum vinho some da
  página. Volta sozinho quando o estoque for reposto.
- **Animações:** tocam sem som, em repetição, só quando aparecem na tela, com
  botão de pausar. Quem pediu menos movimento no aparelho vê a capa e toca se
  quiser.
- **Arquivos:** `natal-video/` tem a versão leve de cada vídeo (960x540, sem
  som) e a capa. Os originais ficam em `Animações/`, só no seu computador (fora
  do GitHub e do site). Vídeo novo precisa ser comprimido antes: o teste recusa
  arquivo acima de 1,2 MB, com som ou que só comece depois de baixar inteiro.

## Harmonizações (faixa da home e página de explicação)

A faixa "Harmonizações" da home (antes da lista de vinhos) e a página
`harmonizacao.html` leem os pratos de `js/harmonizacao.js`. A home mostra **três
cartões** (Pizza, Carnes e Peixes), lado a lado e sem rolagem; a lista `HOME`, no
fim desse arquivo, diz quais e com que título. A página de explicação mostra todos
os pratos. Cada card da home leva à seção do mesmo prato na página
(`harmonizacao.html#slug`). Para acrescentar um prato novo:

1. Coloque a foto em `harmonizacao-img/` (de preferência 960x600, horizontal,
   `.jpg`).
2. Em `js/harmonizacao.js`, acrescente um objeto ao fim de `TYPES` com `slug`
   (só letras minúsculas, números e hífen — é a âncora da página), `title`,
   `cardText` (até 180 caracteres), `intro` (até 600), `tips` (3 ou 4 dicas),
   `grapes` (uvas e estilos), `image` e `imageAlt`.
3. Rode `npm test` — ele confere os campos, os limites de texto e se toda foto
   existe na pasta, sem arquivo sobrando.
4. Incremente o `CACHE_NAME` em `sw.js`: `js/harmonizacao.js` faz parte do app
   shell cacheado (a página `harmonizacao.html` em si não é cacheada).

Assim como o blog, a página exige a confirmação de idade da home.

## Mini Blog (um tema novo por semana)

A página `blog.html` lê os posts de `js/blog.js`. Para publicar um tema novo:

1. Coloque a ilustração (de preferência 800x500, `.svg`, `.jpg` ou `.png`) na
   pasta `blog-img/`.
2. Em `js/blog.js`, acrescente um objeto **no início** de `POSTS` (o primeiro
   da lista aparece primeiro na página) com `slug`, `tag`, `title`, `summary`
   (texto curto, até 600 caracteres), `image` e `imageAlt` (descrição da
   imagem, para acessibilidade).
3. Rode `npm test` — ele confere se todo post tem imagem em `blog-img/` e se
   não sobrou arquivo sem uso na pasta.

O acesso ao blog exige a confirmação de idade da home: quem abre `blog.html`
direto, sem ter confirmado, é levado para a home primeiro. `blog.html` e
`js/blog.js` não ficam no cache do service worker, então não precisam de
troca de versão em `sw.js`; já o botão "Mini Blog" mora no `index.html`, que
precisa.

## Cupons

Editados em `COUPONS` dentro de `js/pricing.js` (hoje só `PRIMEIRA10` = 10%).

## Chave PIX

Como o site é um arquivo estático, a chave PIX fica escrita diretamente em
`js/store.js` (procure por `contato@vinhoeharmonia.com.br`) em vez de vir de
uma variável de ambiente — troque direto lá se um dia mudar.

## Fundo das fotos dos vinhos

As fotos dos vinhos têm fundo branco. Para não ofuscar o tema escuro, a foto se
mistura com uma cor de fundo (`--photo-bg` no começo de `css/styles.css`,
hoje a **areia `#e0cdb8`**), e o branco da foto aparece nessa cor. Vale para os
cartões, a janela do vinho e a área do assinante. As miniaturas do carrinho e
das sugestões continuam brancas. Para mudar o tom, troque só esse código e
aumente o `CACHE_NAME` em `sw.js`; o teste `test/cores.test.js` guarda a cor
escolhida e vai pedir que você atualize o código dele também.
