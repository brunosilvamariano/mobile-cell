# Clarideias · Vitrine e administração multiloja

Template de loja de celulares com catálogo, detalhes dos produtos, carrinho e finalização pelo WhatsApp. Next.js, React, TypeScript e Supabase sustentam a vitrine pública e o painel administrativo de cada loja.

A Áuria Mobile é a operação legada preservada. Novas lojas usam o mesmo template com identidade, contatos, catálogo e acessos próprios, identificados pelo domínio e pelo `store_id`.

[Vitrine Áuria](https://mobilecelulares.vercel.app/) · [Central Clarideias](https://painel.clarideias.com.br/) · [Administração](docs/admin.md) · [Cadastrar outra loja e domínio](docs/multiloja.md)

## Funcionamento

- Modelos agrupados por produto, com escolha de capacidade, tamanho e cor; fotos acompanham a seleção.
- Busca, filtros, preços em centavos, parcelas, garantia e saúde de bateria informada para seminovos.
- Carrinho e consentimento de persistência separados por loja; nenhuma informação do comprador é salva no carrinho persistido.
- Pedido revisado pelo visitante e enviado à loja pelo WhatsApp. O envio não confirma venda, pagamento ou baixa de estoque.
- Painel `/admin` com navegação superior, conteúdo de até 1440 px, catálogo, estoque, pedidos, clientes, financeiro e equipe.
- Permissões no banco por loja e por usuário. Cada vendedor utiliza seu próprio login.

Uma nova loja começa com catálogo e contatos vazios e um ícone SVG genérico. Ela não recebe produtos, endereço, WhatsApp, avaliações ou depoimentos da Áuria. As avaliações legadas ficam restritas à operação original.

A cotação atual do Melhor Envio é exclusiva da Áuria. Outras lojas combinam entrega ou retirada e eventual frete no atendimento; o subtotal dos produtos não representa frete grátis.

## Desenvolvimento

Use Node.js 22. Configure `.env.local` a partir de `.env.example` com a conexão autorizada ao Supabase. Para localhost, selecione o UUID da loja com `STOREFRONT_STORE_ID`; essa variável não serve de fallback para domínios desconhecidos.

```bash
npm ci
npm run dev
```

O servidor abre em [localhost:3000](http://localhost:3000). A aplicação atual exige a identificação da loja e a conexão com o banco; não substitui falhas por um catálogo estático.

`NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` configuram o acesso público. `SUPABASE_SECRET_KEY`, quando necessária para criar logins, fica exclusivamente no servidor, sem prefixo público, fora do Git e dos logs.

## Publicação e banco

O projeto público na Vercel é `mobilecelulares`. A central é outro projeto, `clarideias-central`, com repositório e implantação separados. Cadastrar um domínio na central não registra o domínio, não altera DNS, não cria hospedagem e não efetua pagamentos.

As migrações multiloja `009_central_multistore.sql` e `20261222225329_storefront_domain_config.sql` são mantidas no projeto privado da central e já foram aplicadas ao ambiente conectado. Não reaplique essas migrações nem execute o seed da Áuria para cadastrar novos clientes. Veja [o roteiro de operação](docs/admin.md) e [o onboarding de domínios](docs/multiloja.md).

## Verificação

```bash
npm run typecheck
npm run test:stores
npm run test:storefront
npm run test:members
npm run test:store-http
npm run build
```

`test:stores` verifica a resolução de domínios e previews; `test:storefront` cobre identidade renderizada, carrinho e consentimento entre lojas; `test:members` verifica autorização e criação de acessos com clientes simulados. `test:store-http` sobe um servidor local com dados de teste, sem alterar o Supabase conectado.

Para uma revisão manual da fixture HTTP, execute `npm run test:store-http -- --serve` em um terminal interativo. O servidor usa a porta 3107 e uma saída de build isolada; digite `q` no mesmo terminal para encerrá-lo.

## Procedência e atribuição

A procedência das imagens está em [catálogo e fotos](docs/catalog-photos.md), [fontes dos produtos](docs/product-image-sources.json) e [fotos por cor](docs/product-color-image-sources.json). Preserve as informações de origem e as condições de uso dos respectivos recursos.

Os ícones WhatsApp e sacola utilizam Ionicons via React Icons. A [licença MIT e a atribuição](docs/licenses/ionicons.txt) acompanham o projeto.

Desenvolvido por [Bruno Mariano](https://brunomarianosilva.com.br/).
