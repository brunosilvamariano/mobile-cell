# Protocolos e controle por período

No menu **Protocolos**, cada operação recebe um identificador por loja, tipo e mês, como `CMP-202612-000001`. O histórico registra quem criou e confirmou cada etapa. Os dados continuam separados por loja; vendedores consultam somente os protocolos ligados às próprias vendas e atendimentos. Compras e custos de aquisição ficam com o gestor.

| Tipo | Quando é registrado |
| --- | --- |
| CMP — Compra de estoque | O gestor registra fornecedor, produtos, quantidades e custos. |
| VEN — Venda | A confirmação do pedido gera o protocolo automaticamente. |
| CAN — Cancelamento | O pedido é cancelado, com justificativa. |
| REE — Estorno / reembolso | O gestor estorna um recebimento com motivo. |
| DEV — Devolução | A equipe abre um atendimento vinculado à venda e aos itens devolvidos. |

## Compra de estoque

Para registrar uma compra a partir da nota, use **Importar XML de compra**, disponível em Produtos e Protocolos. O fluxo conserva o XML e seus valores e exige conferir os vínculos com o estoque. Consulte [a importação interna de notas](compras-xml.md).

1. Cadastre o produto no catálogo, se necessário.
2. Abra **Protocolos → Registrar compra** e informe fornecedor, data, itens, quantidade e custo unitário.
3. Após conferir os aparelhos recebidos, escolha **Registrar entrada no estoque** no protocolo. A confirmação adiciona as unidades e preserva o movimento de estoque.
4. Após pagar o fornecedor, escolha **Registrar pagamento da compra** e informe a data. A confirmação registra uma saída na categoria Compra de estoque.

As duas confirmações são independentes e protegidas contra repetição. Quando ambas estão registradas, a compra fica concluída. Criar o protocolo não movimenta estoque nem dinheiro. Os custos informados na compra pertencem a esse registro; não substituem automaticamente o custo cadastrado do produto. **Novo lançamento** no Financeiro permanece disponível para despesas avulsas e outras entradas.

## Devolução, estorno e cancelamento

Abra a venda e use **Abrir devolução**. Selecione os itens, quantidades e motivo. O gestor registra o retorno físico ao estoque somente depois de conferir os aparelhos. **Concluir atendimento** encerra o protocolo com uma descrição da solução; essa ação, sozinha, não altera estoque nem pagamentos.

O reembolso ou a correção de uma baixa é registrado no recebimento original, em **Registrar estorno**. O sistema conserva o recibo, registra a saída no financeiro e gera REE. Esse registro não transfere dinheiro nem executa uma ação no banco ou na maquininha.

Para cancelar integralmente uma venda, primeiro estorne os recebimentos ativos e depois informe o motivo do cancelamento. O estoque retorna somente nas unidades que ainda não foram recebidas por devoluções, evitando duplicação. O saldo a receber do pedido cancelado fica encerrado. Uma devolução parcial não recalcula automaticamente a venda: o protocolo acompanha os itens e a solução, e os recebimentos continuam vinculados ao pedido original.

## Datas, filtros e totais

Protocolos e Financeiro oferecem Hoje, Ontem, Esta semana, Este mês, Mês anterior, Últimos 30 dias, Período personalizado e Todo o período. A semana começa na segunda-feira. As datas automáticas usam o fuso `America/Sao_Paulo`.

O filtro dos protocolos considera a data da ocorrência. O Financeiro considera a data registrada do recebimento ou pagamento; uma venda ainda não recebida não representa entrada de dinheiro. A aba Vendas filtra a data de criação da venda, e identifica os recebimentos como valores **destas vendas**.

Os totais financeiros são calculados no banco sobre o filtro completo antes da paginação. O valor de referência de um protocolo não gera uma segunda entrada ou saída. Use tipo, situação, busca e período para localizar registros sem somar compras, vendas e estornos como se fossem a mesma medida.

## Documentos e histórico anterior

Em um protocolo, **Baixar protocolo PDF** reúne identificação da loja, cliente ou fornecedor, itens, valor de referência, situação e histórico. É um documento de controle interno; o recibo de recebimento continua disponível no pedido. O botão de WhatsApp abre a conversa, e o usuário anexa o PDF baixado.

Vendas e estornos anteriores à implantação recebem protocolos derivados, identificados como **Registro anterior**. Os registros operacionais originais não são reescritos. Quando a data original da operação não está disponível, o histórico informa que a criação do pedido foi usada como referência.

## Validação e publicação

A migração `20261224202511_operation_tickets.sql` adiciona três tabelas com RLS e um contador privado sem acesso direto por usuários. As RPCs validam a loja e o perfil. O contador é acessado somente pelas funções internas; a indicação informativa de RLS sem política nesse contador representa o bloqueio intencional de acesso direto.

Execute `npm run test:operations`, `npm run test:payments`, `npm run test:sales`, `npm run test:inputs` e a build. A suíte usa PostgreSQL local em memória, com dados isolados, e não cria vendas nem pagamentos no Supabase conectado.
