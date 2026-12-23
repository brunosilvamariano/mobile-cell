# Cadastrar uma loja e conectar seu domínio

O mesmo template público pode atender várias lojas em domínios diferentes. O domínio canônico identifica a configuração pública; o `store_id`, as permissões e as regras RLS isolam catálogo, estoque, pedidos, clientes e equipe.

A Áuria é a operação legada. Cadastrar outra loja não copia seus produtos, marca, contatos ou reputação. A nova vitrine começa vazia, com ícone SVG genérico, até receber seus próprios cadastros.

## Antes de começar

- Tenha acesso autorizado à Central Clarideias, ao projeto público na Vercel e ao DNS do domínio que o cliente já possui.
- O banco atual já tem `009_central_multistore.sql` e a migração lógica `storefront_domain_config`, cujo arquivo é `20261222225329_storefront_domain_config.sql`, mantidos no projeto privado da central. Não reaplique essas migrações.
- Não execute `supabase/seed.sql` para novos clientes. Esse seed pertence ao catálogo histórico da Áuria.

Este roteiro não compra nem registra domínios. Nome no cadastro, registro do domínio, hospedagem e DNS são etapas distintas.

## 1. Cliente e loja na central

Em **Central → Clientes**, cadastre o cliente e seus contatos. Em **Lojas → Nova loja**, selecione esse cliente, informe nome e identificador e preencha o domínio canônico exato.

No campo **Domínio do site**, use somente o hostname, sem `https://`, caminho, porta ou barra final. O domínio precisa corresponder exatamente ao endereço que o visitante usará. O cadastro não remove `www` automaticamente nem trata apex e `www` como a mesma loja.

Se quiser oferecer os dois endereços, configure o redirecionamento na Vercel do alias para o domínio canônico cadastrado. Não atribua o mesmo domínio a duas lojas.

Preencher esse campo não altera DNS, não compra ou registra o domínio, não cria hospedagem e não efetua pagamentos. A central apenas mantém a relação entre o endereço e a loja.

## 2. Domínio no projeto público da Vercel

Abra o projeto **`mobilecelulares`** e sua área **Settings → Domains**. Adicione o domínio do cliente ao projeto público, no ambiente correspondente à publicação da vitrine.

A aplicação **`clarideias-central`** é outro projeto e atende a central em `painel.clarideias.com.br`. O domínio da agência e o domínio da central não devem ser transferidos ou alterados para cadastrar uma loja de cliente.

No modelo compartilhado, todos os domínios públicos usam a mesma implantação de `mobilecelulares`. O banco resolve a loja pelo domínio de cada requisição. Não é necessário criar outro projeto Vercel para cada cliente.

## 3. DNS e HTTPS

Na configuração do domínio, copie os registros e valores que a Vercel recomenda especificamente para aquele endereço. A orientação pode exigir A, CNAME ou verificação de propriedade, conforme o caso. Não reutilize um IP ou destino de outro domínio por suposição. Consulte [o procedimento oficial de domínio personalizado da Vercel](https://vercel.com/docs/domains/working-with-domains/add-a-domain).

Configure esses registros no provedor DNS autorizado pelo cliente. Preserve os registros que atendem e-mail e outros serviços. Depois, confira no painel da Vercel a validação do domínio, a emissão do certificado e o acesso pelo endereço HTTPS canônico.

Se houver alias `www` ou apex, teste também o redirecionamento até o domínio cadastrado na central.

## 4. Liberar o administrador e os vendedores

Em **Central → Acessos**, escolha explicitamente a loja.

- Para uma pessoa nova, crie o login com nome, e-mail, senha inicial e perfil.
- Para um login já existente, use **Vincular login existente** pelo e-mail. A senha e os vínculos de outras lojas são preservados.
- Conceda `owner` ao administrador da loja e `staff` ao vendedor, conforme a responsabilidade real de cada pessoa.

Esses perfis são locais. Eles não concedem acesso à Central Clarideias. Cada pessoa entra no `/admin` do domínio da própria loja com seu e-mail e senha; abrir o link de outro painel não inicia sessão automaticamente.

Criar ou ativar vínculos exige cliente e loja ativos. A suspensão de um painel não remove seus registros nem tira o site público do ar. Desativar o cliente bloqueia os painéis de todas as lojas vinculadas.

## 5. Identidade, atendimento e catálogo

No `/admin` da nova loja, abra **Configuração → Identidade da loja**. Ajuste nome e logo e preencha as oito informações públicas de atendimento:

1. WhatsApp com código do país, DDD e número.
2. E-mail.
3. Instagram.
4. Link de localização.
5. Link de avaliações no Google.
6. Cidade e estado.
7. Endereço.
8. Horário.

Use somente informações fornecidas pela própria loja. Campos vazios não recebem um telefone da agência, um endereço de outra loja ou avaliações da Áuria. O link de avaliações configurado para outra loja é apenas um link; as notas, contagens e os depoimentos legados não são herdados.

Cadastre os produtos, fotos, variantes, cores, preços e estoque inicial da loja. Publique somente os itens conferidos. Enquanto o catálogo estiver vazio, a vitrine apresenta um estado de preparação, sem exibir produtos da Áuria.

Sem WhatsApp configurado, o envio do pedido permanece indisponível. A cotação atual do Melhor Envio é exclusiva da Áuria; nas outras lojas, entrega ou retirada e eventual frete são combinados no atendimento, sem frete grátis implícito.

## Conferência antes da entrega

Abra o domínio canônico no desktop e no celular. Confira nome, logo, título da página, produtos, preços, cores, contatos e links. Verifique que nenhum dado da Áuria ou de outro cliente aparece.

Monte um carrinho e revise a mensagem do WhatsApp sem enviá-la. Confira o destino, o nome da loja e as opções escolhidas. Entre como administrador e como vendedor autorizado para conferir as respectivas permissões. Não use uma conta compartilhada para atribuir vendas a pessoas diferentes.

Confirme também o redirecionamento de aliases, o certificado HTTPS e que um domínio não cadastrado não apresenta outra loja como fallback.

## Implantação separada e preview

É possível usar o mesmo código em outra implantação autorizada. O domínio público continua precisando de cadastro exato na central, vínculo com o projeto correto na Vercel e DNS validado.

`STOREFRONT_STORE_ID` recebe o UUID da loja para localhost no desenvolvimento e para os hostnames de preview explicitamente reconhecidos pela implantação. Um domínio real cadastrado é sempre consultado primeiro. Essa variável não seleciona lojas em domínios desconhecidos e não substitui a configuração do domínio de produção.

Parâmetros de URL como `store_id`, caminhos e headers encaminhados pelo visitante não são seletores de loja. O domínio aceito resolve a identidade pública; as operações privadas ainda exigem autenticação e autorização por loja no banco.

## Verificação local e reversão

```bash
npm run test:stores
npm run test:storefront
npm run test:members
npm run test:store-http
npm run build
```

Para conferir as lojas de teste no navegador, use `npm run test:store-http -- --serve` em um terminal interativo. A fixture usa a porta 3107, dados explicitamente de teste e a saída `.next-store-tests`, sem gravar no Supabase conectado. Os endereços locais são exibidos pelo processo. Digite `q` no mesmo terminal para encerrar o servidor e suas fixtures.

Os backups das migrações e os artefatos de contingência estão no projeto privado `central-clarideias`. A reversão de uma publicação deve preservar o esquema aditivo e os contatos já cadastrados; use o plano de deployment correspondente em vez de remover colunas ou reaplicar migrações.

Consulte também [a operação do painel](admin.md), [a procedência das fotos](catalog-photos.md) e [a atribuição dos ícones](licenses/ionicons.txt).
