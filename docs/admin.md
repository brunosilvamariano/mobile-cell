# Administração das lojas

O painel de cada loja abre em `/admin` no domínio dela. O layout usa navegação superior e conteúdo de até 1440 px, com adaptação para celular. Clientes, lojas e vínculos de acesso também podem ser organizados pela [Central Clarideias](https://painel.clarideias.com.br/), uma aplicação separada.

## Pré-requisitos do ambiente atual

A conexão com Supabase e a identificação do domínio são obrigatórias. Sem configuração válida, o sistema informa a falha; não apresenta uma operação simulada nem usa outra loja como padrão.

O ambiente conectado já recebeu estas migrações, mantidas no projeto privado `central-clarideias`:

- `009_central_multistore.sql`: clientes, lojas, vínculos, auditoria e isolamento da operação por loja.
- `20261222225329_storefront_domain_config.sql`: identificação pública por domínio e configuração de marca e contatos. O nome lógico da migração no ambiente remoto é `storefront_domain_config`; o timestamp do arquivo não deve ser tratado como uma versão remota a executar novamente.

Não reaplique essas migrações no ambiente atual. Os arquivos 001–008 e `supabase/seed.sql` deste repositório pertencem ao histórico da implantação legada. Eles não são o procedimento para cadastrar outra loja. O seed contém o catálogo da Áuria e não deve ser executado para novos clientes.

Um banco inteiramente novo exige provisionamento do esquema completo, revisado pelo responsável técnico. Este guia descreve a operação do ambiente já migrado; não orienta aplicar arquivos SQL isolados nem inserir usuários diretamente na antiga view `members`.

## Entrada e perfis

Cada pessoa entra com e-mail e senha próprios no `/admin` da loja. A sessão administrativa é separada por loja e as consultas e alterações são verificadas no banco pelo `store_id` e pelo usuário autenticado.

- **Proprietário / administrador da loja (`owner`):** gerencia a operação e os vendedores conforme as permissões locais.
- **Vendedor (`staff`):** consulta os dados operacionais permitidos, registra seus pedidos e acessa seus clientes. Não recebe acesso ao financeiro, aos custos ou à edição do catálogo.
- **Administrador legado (`superadmin` local):** perfil existente da operação original; não deve ser confundido com a autorização global para entrar na central.

A Central Clarideias exige um administrador global ativo. Ser proprietário ou vendedor em uma loja não concede acesso à central. A liberação inicial de administradores globais pertence ao procedimento restrito do projeto da central.

Para liberar uma pessoa em outra loja, use **Central → Acessos**, escolha explicitamente a loja e conceda `owner` ou `staff`. É possível criar um novo login ou vincular um login existente pelo e-mail. Vincular não troca a senha nem remove vínculos de outras lojas.

No próprio painel, **Equipe → Adicionar pessoa** permite criar logins conforme o perfil do gestor. Proprietários criam vendedores; os perfis legados oferecem somente as opções permitidas pelo banco. Senhas iniciais têm de 12 a 128 caracteres e não aparecem na edição. Compartilhe-as com a pessoa por um canal privado.

A criação de um login exige `SUPABASE_SECRET_KEY` no servidor. Essa chave é usada pelo Auth administrativo, nunca pelo navegador. Um e-mail existente não deve ter sua senha substituída para resolver um conflito: confira os vínculos e use a vinculação explícita na central.

Se uma criação retornar `ACCESS_SETUP_PENDING`, confira o Auth e a equipe antes de repetir. A identidade pode ter sido criada sem confirmação do vínculo. O servidor preserva essa identidade para não apagar acessos de outras lojas.

## Marca e contatos públicos

Em **Configuração → Identidade da loja**, o gestor ajusta nome, logo e as informações exibidas somente no site desta loja:

1. WhatsApp com código do país, DDD e número, sem espaços ou traços.
2. E-mail de atendimento.
3. Instagram.
4. Link de localização.
5. Link de avaliações no Google.
6. Cidade e estado.
7. Endereço.
8. Horário de atendimento.

Campos de contato vazios não são preenchidos com dados da agência ou da Áuria. Sem WhatsApp, o envio do pedido fica indisponível e a interface informa a configuração pendente. Sem logo própria, novas lojas usam o ícone SVG genérico acompanhado do nome.

A logo aceita PNG, JPG ou WebP de até 5 MB, é preparada para armazenamento e fica no espaço da loja. Nome, logo, contatos e dados comerciais de outra loja não são importados durante essa personalização.

## Produtos e fotos

Para cadastrar a partir de uma lista de texto, use **Produtos → Importar lista**. O reconhecimento é local, sem API paga, com revisão e prévia antes do cadastro. Os novos itens começam ocultos e com estoque zero. Consulte [a importação de listas](importar-lista.md).

Cadastre os produtos na própria loja, com fotos, capacidade ou tamanho, preço, parcelas, garantia e publicação. Cada variante mantém seu identificador, enquanto a vitrine agrupa as opções do mesmo modelo em um card.

No cadastro completo, digite somente o **nome do modelo** e selecione uma ou várias **capacidades** (por exemplo, 128, 256 e 512 GB). Em **Preço e publicação**, alterne as abas para preencher preço, custo, bateria dos seminovos, parcelamento, taxa e visibilidade de cada versão. As imagens, cores, descrição e garantia são comuns às versões selecionadas. Os valores financeiros e a bateria são independentes.

Ao editar um produto, somente a versão aberta começa selecionada. É possível selecionar outras capacidades já cadastradas para editar juntas; deixar uma versão desmarcada preserva seu cadastro. Para ocultá-la na vitrine, selecione-a e desative **Exibir esta versão no catálogo**. O salvamento das selecionadas é atômico e conserva os estoques; versões novas começam com estoque zero e recebem entrada por **Movimentar estoque**.

A prévia oferece **Card do catálogo** e **Página do produto**, com ampliação para conferir celular e computador. Ela usa os componentes da vitrine, permite testar capacidades e cores e mostra a descrição com seus parágrafos. Custo e configurações privadas de taxa não aparecem na prévia. As alterações são publicadas somente ao salvar.

O preço acompanha a capacidade escolhida. A seleção de cor usa a foto cadastrada para aquela cor; quando não existe foto individual, a interface identifica a referência geral. A mesma seleção acompanha detalhes do produto e carrinho.

Fotos por cor cadastradas no produto têm prioridade sobre as referências do modelo. As substituições históricas de imagens do catálogo da Áuria são aplicadas somente à loja legada. As novas lojas usam suas próprias referências.

Informe a saúde da bateria de cada seminovo somente após a medição. O campo aceita inteiro de 0 a 100; sem valor, a vitrine exibe consulta. Não é um valor presumido pelo modelo do aparelho.

A remoção de uma referência de foto no cadastro não representa, por si só, exclusão definitiva do arquivo no Storage. Consulte [a documentação das imagens](catalog-photos.md) e preserve [a procedência por cor](product-color-image-sources.json).

## Estoque, pedidos e financeiro

Enviar o carrinho pelo WhatsApp não confirma uma venda, não recebe pagamento e não baixa estoque. Após o atendimento, o responsável registra o pedido no painel.

- Pedido pendente não movimenta o saldo.
- Confirmar o pedido baixa o estoque em uma transação; falta de unidades impede a confirmação completa.
- Registrar pagamento gera a entrada correspondente.
- Cancelar exige estornar antes os recebimentos ativos e repõe somente as unidades que ainda não voltaram por devolução.

O banco valida permissões e protege as mudanças de estado contra repetição. Preços e custos dos itens são copiados para o pedido, preservando a venda registrada quando o catálogo muda. Valores são armazenados em centavos.

Movimentos manuais de estoque exigem quantidade e motivo. Para comprar aparelhos de um fornecedor, use **Protocolos → Registrar compra**: o gestor confirma separadamente o recebimento dos produtos e o pagamento da compra. A criação do protocolo, sozinha, não movimenta estoque nem dinheiro. O saldo representa lançamentos registrados, sem conciliação bancária automática.

Os protocolos identificam compras de estoque, vendas, cancelamentos, estornos e devoluções. Cada registro reúne responsável, data, motivo, produtos, situação e histórico, com PDF para download. Consulte [o fluxo de protocolos e períodos](protocolos.md). Os valores dos protocolos são referências da operação; os recebimentos e pagamentos efetivos aparecem no Financeiro.

## Entrega

A integração atual do Melhor Envio pertence somente à Áuria. A configuração do token e do ambiente fica no servidor; a existência dessa integração não habilita outras lojas.

Nas demais lojas, o comprador escolhe combinar entrega ou retirada diretamente no atendimento. A mensagem indica frete sob consulta, e o valor mostrado é o subtotal dos produtos. Isso não representa promessa de frete grátis.

## Suspensão e histórico

Suspender uma loja bloqueia seu painel e as operações da equipe. Desativar um cliente bloqueia os painéis de todas as lojas vinculadas. Os sites públicos continuam disponíveis, e cadastros, pedidos e auditoria são preservados.

A situação efetiva considera cliente, loja e vínculo. Marcar um vínculo como ativo não substitui a liberação do cliente e da loja. Desativar um vínculo permanece possível enquanto o cliente ou a loja está suspenso.

Carrinho e consentimento de persistência usam chaves por loja. A importação das chaves antigas é restrita à operação legada; as outras lojas não recebem o carrinho, o consentimento nem dados do comprador de outra operação.

## Publicação e contingência

Para cadastrar outro cliente e conectar seu domínio, siga [o onboarding multiloja](multiloja.md). A central não executa registro de domínio, DNS, hospedagem, emissão de cobrança ou publicação automática.

Os backups e os artefatos de contingência das migrações ficam no diretório privado de artifacts do projeto `central-clarideias`, fora do repositório público. A contingência desta entrega mantém o esquema aditivo e os contatos novos, revertendo a publicação para o deployment definido no plano quando necessário. Não remova colunas nem restaure snapshots antigos sobre cadastros novos como parte de uma simples reversão de interface.

Valide mudanças com `npm run typecheck`, `npm run test:stores`, `npm run test:storefront`, `npm run test:members`, `npm run test:store-http` e `npm run build`. Esses testes locais não criam usuários nem pedidos no banco conectado.
