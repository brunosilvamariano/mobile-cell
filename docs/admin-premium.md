# Painel da loja e acessos individuais

Atualizado em 19/12/2026. O painel existente continua em `/admin`, com a identidade da loja e sem alterações no fluxo público de carrinho e WhatsApp.

## Estrutura visual atual

Navegação horizontal com ícones em uma faixa superior; conteúdo e cabeçalho centralizados com largura máxima real de 1440 px; resumo financeiro horizontal; gráfico coral; pendências amarelas; últimos pedidos. Catálogo com seleção lilás, foto correspondente à cor, preço inicial e tabela de versões. Edição em painel lateral; equipe em tabela com formulário contextual; login centralizado. A paleta usa os tokens da Clarideias: preto #1b1a1f, coral #f75b38, amarelo #ffd43b e tons auxiliares. A folha ativa é `src/styles/admin-studio.css`. As folhas antigas de tema não são importadas.

A revisão de interface cobriu navegação, busca e seleção de modelos, filtros, abertura dos editores de versão e cadastro completo, formulário de pedido, equipe, configurações e login. Início, catálogo, edição e login também foram conferidos em 390 px. Nenhuma venda ou conta de teste foi gravada no banco conectado.

## Organização

- Início: indicadores reais, pendências de pedidos, catálogo sem estoque e bateria de seminovos a informar. Filtro de 7, 30 ou 90 dias.
- Produtos: modelos agrupados com versões por capacidade, busca, filtros de pendências, edição rápida de preço/bateria/publicação, cadastro completo com prévia, fotos por cor e movimentações de estoque.
- Pedidos: etapas, busca, responsável e histórico de criação e mudanças de situação.
- Clientes: nome, contato e histórico reunidos a partir dos pedidos. O mesmo contato pode ter atendimentos separados por vendedor.
- Equipe: cadastro de acesso individual com nome, e-mail, senha e perfil; edição e ativação/suspensão preservam o histórico.
- Financeiro e configuração: disponíveis para a gestão.

## Cinco vendedores

Cada vendedor precisa de uma conta própria no Supabase Auth. Um login compartilhado identifica apenas a conta compartilhada; escolher manualmente o nome não garante autoria nem separa dados.

Após a ativação única de `SUPABASE_SECRET_KEY` no servidor, o gestor cria os logins em **Equipe → Adicionar pessoa**, informando nome, e-mail, senha e perfil Vendedor. O servidor cria a conta no Supabase Auth e libera o acesso sem trocar a sessão do gestor. Proprietários só cadastram vendedores; administradores podem atribuir os demais perfis. Não há cadastro público, senha padrão ou exibição de senhas na edição. Consulte [o guia de configuração](admin.md) para os detalhes. Nenhuma conta adicional foi criada nesta atualização.

| Acesso | Vendedor | Proprietário / administrador |
| --- | --- | --- |
| Catálogo e estoque | Consulta compartilhada | Consulta e edição |
| Pedidos e clientes | Somente seus | Toda a loja |
| Confirmar pedido | Somente seu, sujeito ao estoque | Toda a loja |
| Pagamento e cancelamento de pedido pago | Não | Sim |
| Custos e financeiro | Não | Sim |
| Equipe | Não | Proprietário gerencia vendedores; administrador gerencia todos |

O banco atribui a venda à pessoa autenticada, preserva o nome registrado originalmente e impede trocar a autoria. O histórico também identifica quem confirmou, recebeu ou cancelou o pedido. Alterar o nome do colaborador preserva os registros anteriores. Suspender o acesso bloqueia as operações mesmo que a sessão continue aberta.

## Dados dos clientes

Pedidos e histórico não são públicos. As regras RLS e as views de itens restringem os vendedores aos próprios atendimentos. Custos de produtos e de itens não são expostos nas views dos vendedores. A gestão acompanha a operação inteira. Os testes verificam a restrição diretamente no banco, incluindo tentativas de consultar e alterar pedidos de outro vendedor.

Cadastre apenas nome e contato necessários ao atendimento. Não envie documentos de clientes aos buckets públicos usados para fotos de produtos. Esta atualização não implementa cadastro independente de clientes, importação de conversas do WhatsApp ou cobrança online. O envio do carrinho pelo WhatsApp continua sem criar automaticamente um pedido; o atendimento deve ser registrado no painel.

## Banco e verificação

`supabase/migrations/008_individual_sellers.sql` adiciona nome do colaborador, atribuição imutável, histórico de pedidos, acesso individual e views sem custos. Aplicada ao projeto atual, preservando 30 produtos, um membro e zero pedidos existentes. Em novos ambientes, aplicar as migrações 001 a 008 na ordem, uma vez cada.

`npm run test:db` executa 113 verificações com PGlite em memória, incluindo dois vendedores, gestão, suspensão, custos privados e autoria. Não cria usuários nem pedidos de teste no banco conectado. A revisão no navegador conferiu agrupamento de versões, edição rápida, cadastro completo, formulário de pedido com responsável automático, clientes e equipe, sem salvar registros de teste no banco conectado.

## Aplicação das referências aprovadas

As referências são composições visuais, sem importar valores ou clientes dos mockups. Indicadores, gráfico e tabela usam os dados disponíveis; a variação percentual aparece somente quando há uma base anterior válida. Lançamentos futuros não entram no resumo do período atual.

A conferência de layout mediu 1440 px no cabeçalho e no conteúdo em viewport de 1920 px. Conferidos seleção de modelos, troca para foto rosa, tabela de versões, edição rápida, perfis individuais da equipe e contorno do campo de upload. O navegador de teste não compartilhou a sessão do Chrome nesta revisão: a conferência interna utilizou uma rota temporária restrita ao desenvolvimento com catálogo público e dados de apresentação, removida antes da compilação final. Nenhuma venda, acesso ou alteração de produto foi gravada no banco conectado.

## Refinamento dos formulários e do perfil

Produto, pedido, pessoa e lançamento financeiro usam o cabeçalho compartilhado `AdminDrawerHeader`, com contexto, descrição curta e fechamento por ícone. Rodapés padronizados mantêm ações visíveis, com fechamento bloqueado durante salvamento. O produto usa `AdminImageUpload` com formatos e tamanho indicados, prévia e fotos individuais por cor. Foram preservados os campos e as RPCs existentes.

O perfil no topo mostra nome, cargo e botão acessível de saída direta. O menu suspenso e seus atalhos de busca, configurações e loja foram removidos; Configurações segue na navegação principal. A busca continua no catálogo.

A revisão em navegador cobriu os quatro formulários, a prévia do produto, controles por cor e fechamento por Escape. Em 390 px, nome e cargo permanecem visíveis, upload limitado à própria área e botões do cadastro de produto dentro da altura da tela. A ação de saída foi testada em uma prévia temporária com callback local, sem encerrar a sessão real do usuário. A rota de prévia foi removida antes da compilação. Nenhum arquivo foi enviado ou registro gravado no banco durante a revisão.
