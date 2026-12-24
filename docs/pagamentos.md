# Produtos, pedidos e recebimentos

## Padrão do catálogo

No cadastro completo, use `Modelo · capacidade`, por exemplo `iPhone 13 · 128 GB`.

- Modelo: até **60 caracteres**; nome completo com capacidade: até **80**.
- Garantia: até **80 caracteres**; descrição: até **1.200**.
- Fotos novas: JPG, PNG ou WebP, até **5 MB**, com largura e altura mínimas de **500 px**. Prefira **1.000 × 1.000 px**, com o aparelho inteiro e fundo limpo.

A validação informa quando uma imagem é pequena ou inválida antes de enviar. O painel não recorta o aparelho nem altera as fotos já cadastradas. Escolha **Usar como principal** para definir a primeira imagem; as fotos de cada cor aparecem quando o cliente seleciona aquela cor.

A prévia usa o card da vitrine em miniatura. O título ocupa até duas linhas; o nome completo fica disponível nos detalhes. Confira o resultado antes de salvar.

Em **Preço e publicação → Condição parcelada**, o modo **Automático** divide o preço à vista pelo número de parcelas (de 1 a 48). O campo, a prévia e o salvamento usam o mesmo valor. Quando necessário, a parcela é arredondada para cima ao centavo e o painel mostra o total e a diferença de arredondamento antes de salvar.

Informe a **taxa total da maquininha (%)** correspondente à quantidade de parcelas e escolha quem absorve a taxa. Em **Cliente**, o cálculo inclui o repasse para preservar o preço líquido: por exemplo, R$ 1.000 com taxa de 5% em 3 parcelas resulta em 3× R$ 350,88. Em **Loja**, o preço é dividido sem acrescentar a taxa, que é descontada do líquido estimado. O painel mostra o total ao cliente, a tarifa e o recebimento líquido estimados; as condições efetivas dependem da operadora.

Escolha **Manual** para personalizar a parcela. A taxa passa a ser usada somente na estimativa do líquido, sem alterar o valor manual. O rascunho manual é preservado ao alternar modos durante a edição. Taxa, responsável e modo de cálculo ficam salvos por produto e também são respeitados na edição rápida. Produtos anteriores a essa configuração mantêm suas condições, com taxa zero e modo manual até o gestor alterar. O custo por unidade não participa desse cálculo.

## Criar e confirmar o pedido

1. Abra **Pedidos → Criar pedido**. Informe o cliente, telefone com DDD, produtos e quantidades.
2. Escolha a forma de pagamento e confira a previsão. Para cartão ou crediário, informe o número de parcelas e a entrada, quando houver.
3. Confira o preço utilizado. **Preço à vista** usa o preço de cada produto. **Condição parcelada do catálogo** usa o valor da parcela multiplicado pelo número configurado no produto; produtos sem essa condição usam o preço à vista. O total é calculado novamente pelo banco.
4. Crie o pedido. Ele começa como **Aguardando**, com o plano registrado.
5. Abra o pedido e escolha **Confirmar venda**. O estoque é conferido e movimentado nesta confirmação.

Criar ou confirmar a venda não presume recebimento. A entrada também precisa de baixa explícita quando for paga.

O telefone recebe máscara com DDD e é validado antes de criar o pedido. Nos campos em reais, digitar `500` significa **R$ 500,00**; ao sair do campo, o valor recebe duas casas decimais. Também é possível colar `R$ 1.250,25`. A prévia e o banco usam o mesmo valor em centavos.

## Pix e acompanhamento das vendas

O gestor configura a chave em **Configurações → Pix da loja**. A configuração é privada e pertence somente à loja atual; novas lojas começam sem Pix configurado.

Depois de confirmar a venda, use **QR Code Pix** no pagamento, entrada ou parcela desejada. O código contém exatamente o valor daquela baixa, com opções de copiar ou baixar a imagem. Confira o crédito no banco e use **Confirmar recebimento**; gerar o QR Code não registra pagamento automaticamente.

A aba **Vendas** reúne pedidos confirmados e pagos, com total vendido, recebimentos, saldo, forma de pagamento e vendedor. Pedidos aguardando ou cancelados permanecem fora dessa seção.

No **Financeiro**, as baixas dos pedidos entram na categoria **Vendas**. **Novo lançamento** registra despesas avulsas ou outras entradas. Para comprar aparelhos de um fornecedor, use **Protocolos → Registrar compra** e confirme separadamente o recebimento do estoque e o pagamento ao fornecedor. O lançamento avulso não altera quantidades.

## Cartão na maquininha da loja

Passe o cartão na loja. O painel registra o número de parcelas como condição da compra e mantém **uma baixa para o saldo pago no cartão**. Se houver entrada, ela aparece separadamente e recebe sua própria baixa.

Depois de concluir a transação na maquininha, use **Dar baixa**, confira a data e confirme o recebimento. O parcelamento do cartão é administrado pela operadora; este painel acompanha o registro da venda realizada na loja.

## Crediário direto com a loja

Cada parcela tem valor e vencimento mensais. A entrada, quando combinada, aparece em uma linha própria. Os centavos são distribuídos para que a soma corresponda exatamente ao total.

Nos meses mais curtos, o vencimento se ajusta ao último dia do mês. Por exemplo, um plano iniciado em 31 de janeiro terá vencimento em 28 ou 29 de fevereiro e voltará a 31 de março.

Quando o cliente pagar:

1. Abra o pedido e localize a parcela.
2. Clique em **Dar baixa**, informe a data do recebimento e a forma utilizada: dinheiro, Pix, débito ou crédito.
3. Confira o valor e clique em **Confirmar recebimento**.

A baixa gera uma entrada no financeiro e um recibo identificado. O saldo diminui conforme os pagamentos registrados; o pedido fica **Pago** ao completar o total. Vencimentos em atraso aparecem nos pedidos para acompanhamento.

Use logins individuais: o vendedor acessa seus próprios pedidos e clientes; o gestor acompanha a loja. O responsável pela venda e a pessoa que registrou cada recebimento ficam no histórico.

## Recibo e WhatsApp

Em **Recibos e recebimentos**, abra o registro e escolha **Baixar recibo PDF**. O comprovante inclui loja, cliente, produtos, vendedor, pessoa que recebeu, data, forma de pagamento, valor da baixa, total recebido e saldo na emissão, além da identificação da loja, espaço para assinatura e agradecimento.

O recibo é um **comprovante não fiscal**. Seus dados preservam a situação no momento da emissão; pagamentos posteriores não reescrevem o comprovante antigo.

**WhatsApp do cliente** abre a conversa com um resumo preenchido. Para enviar o arquivo, baixe o PDF e anexe na conversa. Quando o navegador oferecer suporte, **Compartilhar PDF** abre o compartilhamento do aparelho. A mensagem e o arquivo são enviados pelo usuário no WhatsApp.

Na aba **Clientes**, abra o histórico e use **Conversar no WhatsApp** para iniciar outro atendimento. Telefones sem DDD ou inválidos precisam ser conferidos antes de abrir a conversa. As mensagens continuam sendo recebidas no WhatsApp utilizado pela equipe.

## Estornar e cancelar

O gestor pode abrir um recebimento e escolher **Registrar estorno**, informando o motivo. O painel preserva o histórico, marca o recibo como estornado, registra a saída correspondente no financeiro e reabre a parcela.

Esse comando registra uma devolução já realizada ou corrige uma baixa indevida. Ele não transfere dinheiro nem executa estorno na maquininha, no banco ou no Pix.

Antes de cancelar um pedido com recebimentos, o gestor precisa estornar as baixas ativas. O cancelamento de uma venda confirmada devolve somente os itens que ainda não voltaram ao estoque por um protocolo de devolução. O motivo fica registrado no protocolo de cancelamento. Pedidos anteriores a este controle preservam seus registros originais.

Vendas confirmadas e estornos recebem protocolos automaticamente. A aba **Protocolos** reúne esses registros com compras, cancelamentos e devoluções; consulte [o fluxo completo](protocolos.md). No Financeiro, use os filtros por dia, semana, mês ou intervalo para conferir entradas, saídas e saldo do período. Os totais são calculados sobre todos os lançamentos correspondentes, inclusive os de outras páginas.
