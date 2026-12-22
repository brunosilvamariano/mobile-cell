# Administração Áuria Mobile

O painel está em **/admin**. Sem banco configurado, exibe somente o catálogo existente e instruções; não simula vendas, autenticação ou faturamento.

## Instalação

1. Crie um projeto em https://supabase.com/dashboard. Guarde a senha do banco em local seguro.
2. Em um projeto novo, execute as migrações de `supabase/migrations/` na ordem numérica (001 a 008). Execute cada uma uma única vez.
3. Execute `supabase/seed.sql`. Importa o catálogo atual com estoque zero. Repetir não sobrescreve alterações.
4. Em Authentication → Providers, desative novas inscrições públicas. Crie sua conta em Authentication → Users, confirmando o e-mail.
5. Execute no SQL Editor, substituindo o e-mail pela sua conta:

```sql
insert into public.members(user_id,email,role,active)
select id,email,'superadmin',true from auth.users
where email='SEU_EMAIL_AQUI'
on conflict(user_id) do update set role='superadmin',active=true;
```

6. Copie `.env.example` para `.env.local` e preencha a URL do projeto e a **publishable key** em Project Settings → API Keys. Nunca use service_role ou secret key no navegador.
7. Para cadastrar funcionários pelo painel, adicione também `SUPABASE_SECRET_KEY`, obtida em Project Settings → API Keys → Secret keys. Essa chave fica exclusivamente no servidor, sem prefixo `NEXT_PUBLIC_`. Reinicie o servidor. Na Vercel configure as três variáveis no ambiente correspondente e faça um novo deployment. Não envie a chave por chat nem a inclua no Git.
8. Entre em /admin, confira os produtos e registre o estoque inicial de cada item.

## Perfis

- **Superadmin:** gerencia toda a operação e libera/suspende contas.
- **Proprietário:** catálogo, fotos, estoque, todos os pedidos e clientes, financeiro e gestão de vendedores.
- **Vendedor:** consulta catálogo e estoque compartilhados; registra e confirma somente seus pedidos e consulta somente seus clientes. Não edita produtos, movimenta estoque manualmente, consulta custos ou acessa o financeiro.

Em **Equipe → Adicionar pessoa**, o gestor informa nome, e-mail, senha de 12 a 128 caracteres e perfil, e clica em **Criar acesso**. O funcionário entra no mesmo `/admin` com seu próprio e-mail e senha. A conta é criada no Supabase Auth pelo servidor, sem trocar a sessão do gestor, e vinculada à equipe com o nome que aparecerá nas vendas. O cadastro confirma o e-mail administrativamente e não envia convite. Compartilhe as credenciais diretamente com a pessoa por um canal privado.

Proprietários criam somente vendedores; administradores podem escolher os três perfis. Senhas não são gravadas na tabela de membros nem exibidas na edição. Editar uma pessoa altera nome/perfil; suspender preserva o histórico e bloqueia consultas e alterações no banco, mesmo com uma sessão ainda aberta. Não há cadastro público ou senha padrão.

A criação exige a chave privada `SUPABASE_SECRET_KEY` no servidor e a migração 008 já instalada. Sem a chave, o formulário informa que a função precisa ser ativada; login e edição de acessos existentes continuam independentes dela. Um e-mail já cadastrado gera conflito, sem trocar sua senha ou vincular silenciosamente uma conta existente. Se o e-mail já existe no Auth e ainda não aparece na equipe, o responsável pelo sistema pode vinculá-lo com a função `configure_member`. Após a ativação da central de gestão multiloja, esse vínculo também pode ser feito em **Acessos → Vincular login existente**, escolhendo explicitamente a loja e o perfil. Outros vínculos e a senha da pessoa são preservados.

O endpoint `POST /api/admin/members` verifica o token no Auth, consulta o perfil ativo e revalida a permissão no banco ao vincular a conta. Todas as consultas de membros e o vínculo usam o acesso do gestor e respeitam as regras existentes do banco. A chave privada é usada somente pelo Auth administrativo; não precisa receber permissões extras nas tabelas. Se a conta for criada, mas o vínculo não puder ser confirmado, a API retorna `ACCESS_SETUP_PENDING` e preserva a identidade no Auth. Não há exclusão automática: a ausência na equipe desta loja não prova ausência de vínculos em outras lojas, inclusive quando outro administrador está vinculando a conta ao mesmo tempo. Confira a equipe e procure o responsável para verificar ou vincular o login existente antes de repetir o cadastro. Não são retornadas senhas, chaves ou mensagens internas do Auth.

Validação: `npm run test:members` cobre autenticação, perfis, validação, e-mail duplicado, falhas parciais e respostas perdidas com clientes simulados, sem criar contas no banco conectado.

## Produtos e estoque

A seção **Produtos** reúne cadastro, preço, publicação e saldo disponível. Os filtros permitem encontrar itens por condição e disponibilidade. Cada linha tem ações de **Cadastro**, **Estoque** e **Histórico**. Somente gestores editam o cadastro e registram entradas ou saídas manuais com motivo.

O formulário de estoque usa quantidades positivas e uma escolha explícita entre entrada e saída. Mostra o saldo previsto e impede saídas acima do disponível, mantendo a verificação definitiva no banco. O histórico por produto consulta os últimos 100 registros daquele item; a aba Movimentações de estoque mostra os últimos 100 da operação.

Os seletores compartilham o componente AdminSelect, com SVG, menu adaptado ao espaço disponível, suporte a teclado e integração com os formulários.

## Pedidos, estoque e financeiro

Enviar um carrinho pelo WhatsApp **não confirma uma venda**. O vendedor ou gestor registra o pedido após conversar com o cliente. Pedido pendente não baixa estoque; confirmar baixa as unidades em uma transação. Estoque insuficiente impede a confirmação completa. Registrar pagamento gera uma única entrada vinculada ao pedido. Cancelar repõe o estoque; cancelar um pedido pago também registra um estorno. As operações são protegidas contra repetição por bloqueio de registro e mudança de estado.

Os preços e custos dos itens são copiados para o pedido no servidor. Alterações futuras no produto não modificam a venda registrada. Valores são armazenados em centavos. Custos de aquisição não geram uma despesa automaticamente: registre o pagamento ao fornecedor em Financeiro para evitar dupla contagem. O saldo exibido é de lançamentos registrados, sem conciliação bancária ou apuração fiscal.

## Catálogo e fotos

A vitrine consulta os produtos publicados quando o banco está configurado. Sem configuração, mantém o catálogo original. Se o banco configurado falhar, a consulta acusa erro em vez de publicar dados antigos silenciosamente. O cadastro aceita imagens JPG, PNG e WebP até 5 MB. Remover uma foto retira a referência do produto; não apaga arquivos do Storage automaticamente. Desmarcar Publicar na loja oculta o produto e preserva histórico de vendas.

## Segurança e manutenção

RLS protege as tabelas; a vitrine recebe apenas campos públicos pela view store_products. Mutações passam por funções que validam o usuário no banco. Custos e lançamentos financeiros são exclusivos dos gestores. Vendedores consultam views com custo oculto; pedidos, itens e histórico são limitados ao próprio responsável pelas regras do banco. Nunca torne tabelas de pedidos ou membros públicas.

Antes de produção: execute a migração num ambiente de homologação, teste cada perfil com contas separadas, teste confirmação/cancelamento concorrentes, configure recuperação de senha no Supabase Auth e mantenha backups conforme o plano contratado. A migração 008 foi aplicada ao projeto atual em 19/12/2026; instalação em outro banco exige todas as migrações.

## Identidade da loja

Execute também `supabase/migrations/002_branding.sql` no SQL Editor. A migração é repetível e preserva as operações existentes.

Em **Configuração → Identidade da loja**, proprietários e superadministradores podem atualizar o nome e enviar a logo. A identidade aparece no login e no menu do painel. São aceitos PNG, JPG e WebP de até 5 MB; o navegador converte a imagem para WebP, preservando transparência, com até 800 pixels e 2 MB. O bucket `brand-assets` guarda arquivos com nomes únicos. Trocar a logo não apaga os arquivos anteriores. O botão **Usar logo original** restaura a marca incluída no projeto.

A leitura pública disponibiliza apenas nome e caminho da logo. Alterações exigem um gestor autenticado; funcionários e visitantes não podem salvar a identidade nem enviar arquivos nesse bucket.

A tela de acesso utiliza fotografia criada para o projeto, campos com rótulos, alternância de visibilidade da senha, aviso de Caps Lock e ajuda de acesso. O link de ajuda direciona ao responsável pelo sistema; não dispara recuperação de senha automática.

## Validação antes da entrega

Execute também `supabase/migrations/003_product_validation.sql` em instalações existentes. A migração reforça os campos obrigatórios de fotos e itens de pedido. Consulte [o relatório de validação](admin-validation.md) para cobertura, correções e limites dos testes.

## Modelos, capacidades e cores

A vitrine reúne as versões com o mesmo nome de modelo (trecho anterior a ` · `) e a mesma condição em um único card. Mantenha o padrão `iPhone 13 · 128 GB`, `iPhone 13 · 256 GB`, ou `Apple Watch Series 9 · 41 mm GPS`. Pro, Pro Max e condições diferentes continuam separados. Preço, parcela, garantia e estoque permanecem vinculados a cada cadastro, sem mesclar unidades nem alterar históricos.

As páginas `/produtos/[modelo-condicao]` permitem escolher a versão e a cor desejada. O preço e a garantia acompanham a versão selecionada. Capacidade e cor ficam discriminadas no carrinho e na mensagem do WhatsApp. O carrinho é preservado durante a navegação; salvá-lo entre visitas continua dependendo da preferência de cookies. O cálculo do frete usa o código original do produto e soma as quantidades de cores do mesmo cadastro.

Aplique `supabase/migrations/005_product_colors.sql` em outras instalações antes de editar cores. A migração já foi aplicada no Supabase deste projeto. Não altera estoque, preços, pedidos ou permissões. Em **Produtos → Cadastro**, edite **Cores para consulta**, separadas por vírgula, e a descrição que aparece na página do produto. Atualizações de clientes antigos que omitem o campo de cores preservam o valor salvo.

`colors = null` utiliza os acabamentos de referência do fabricante em `src/data/model-details.json`. Uma lista vazia remove as cores nomeadas e mantém somente **Sem preferência**. As cores são preferências para atendimento, não saldo ou disponibilidade garantida por cor. Imagens continuam sendo as referências do modelo, sem troca artificial de cor. Os detalhes técnicos trazem um link à fonte oficial; produtos novos sem ficha conhecida mostram os dados do cadastro, sem inventar especificações.

Validação: `npm run test:catalog` verifica agrupamento, separação por condição, preços por capacidade, cores distintas no carrinho, carrinhos antigos, quantidades por SKU, dados do frete e mensagem do pedido. `npm run test:db` inclui a migração de cores e valida os perfis, a persistência e a rejeição de listas inválidas.

## Compra direta e fotos por cor

Os cards permitem selecionar capacidade/tamanho, escolher a cor e adicionar ao carrinho sem navegação. O preço acompanha a capacidade escolhida. A foto e o título abrem os detalhes, preservando capacidade e cor pela URL. O card começa com a imagem geral do modelo. Ao clicar nas bolinhas de cor, a foto muda para a referência individual da cor selecionada. O botão original de adicionar é mantido e, após a inclusão, dá lugar ao controle − / No carrinho / + da capacidade e cor selecionadas. A página de detalhes e a miniatura do carrinho podem mostrar a referência individual da cor escolhida. O CTA usa o padrão original centralizado com ícone de sacola.

`src/data/product-color-photos.json` contém as 76 referências individuais das cores dos iPhones do catálogo. Arquivos otimizados são incluídos em `public/products/colors`; os originais e a procedência estão em `docs/product-color-image-sources.json`. Para reconstruir esses arquivos: `node scripts/prepare-color-photos.mjs`. A preparação preserva os aparelhos originais, sem recoloração ou geração de detalhes.

Aplique `006_product_color_photos.sql` em novas instalações após a migração 005; a 006 já foi aplicada no Supabase deste projeto. O campo opcional `color_photos` guarda substituições por cadastro e tem prioridade sobre as referências padrão do modelo. Em **Produtos → Cadastro → Foto de cada cor**, envie JPG, PNG ou WebP de até 5 MB para a cor desejada. **Usar foto padrão** remove somente a substituição do cadastro, preservando o arquivo enviado no armazenamento. Clientes antigos que omitem esse campo não apagam os vínculos existentes.

Quando ainda não existe foto individual de uma cor (por exemplo, nos relógios atuais ou em um modelo novo), a interface identifica a imagem como referência geral do modelo. Não apresenta essa referência como se fosse uma foto da cor escolhida. **Sem preferência** também utiliza a imagem geral. A disponibilidade da cor continua sendo confirmada no atendimento; esta mudança não cria estoque por cor nem movimenta o saldo dos produtos.

## Saúde da bateria dos seminovos

Campo opcional `battery_health`, percentual inteiro entre 0 e 100. Preenchimento no editor do produto quando a condição for Seminovo. O valor aparece no card, nos detalhes e nas especificações; sem medição cadastrada, o site mostra consulta. A migração `007_battery_health.sql` acrescenta o campo na tabela, na view pública e na função de gravação, preservando valores em atualizações antigas que omitam o campo. Aplicada no Supabase em 19/12/2026; consulta final retornou 30 produtos e 0 percentuais preenchidos. Nenhum número de saúde foi presumido. Validação local inclui 87 verificações do banco.

## Painel e equipe

Consulte [admin-premium.md](admin-premium.md) para a organização atual do painel, acesso individual dos vendedores e validações.
