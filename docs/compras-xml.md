# Compras por XML para controle interno

Em **Produtos → Importar XML de compra** ou **Protocolos → Importar XML de compra**, selecione o XML original da NF-e do fornecedor. A primeira versão aceita NF-e modelo 55, layout 4.00, de saída normal, até 1 MB e 100 itens. PDF, foto, ZIP, devolução fiscal e outros documentos precisam de outro fluxo; o cadastro manual permanece disponível.

O arquivo é lido no navegador, sem consulta à SEFAZ e sem API de IA. O sistema confere a estrutura, a identificação do documento, os formatos monetários e a soma dos itens. Não verifica assinatura digital, autorização, cancelamento ou autenticidade fiscal. O registro é de controle interno e não substitui validação ou escrituração fiscal.

## Conferência

Antes de registrar, o gestor confere fornecedor, destinatário, emissão, número, série, chave, itens e valores. Os preços unitários originais conservam as casas decimais do XML; os totais são armazenados em centavos, sem conversão por ponto flutuante.

O total da compra vem do `vNFTot`, quando presente, ou de `vNF`. São preservados o total bruto dos produtos, descontos, frete, seguro, outras despesas e os demais valores do resumo do XML. Bases e impostos aparecem como campos informativos, sem recálculo ou soma automática entre si. Somar todos esses campos seria incorreto, pois alguns já estão incluídos nos produtos.

Vincule **cada linha** a um produto da loja e confira as unidades para o estoque. Quantidades comerciais podem representar caixas ou frações. O preenchimento automático de unidades ocorre somente para unidades comerciais reconhecidas e quantidades inteiras; as demais exigem conversão explícita. Linhas diferentes podem apontar para o mesmo produto, mantendo os valores originais de cada uma. Se o produto não existir, **Cadastrar produto** abre o formulário e conserva a nota em revisão.

Confirme que o destinatário corresponde à loja e que vínculos e valores estão corretos. A importação não presume essa correspondência apenas pelo domínio, pois o cadastro atual não exige CNPJ da loja.

Ao escolher o produto, o painel compara os modelos Apple reconhecidos, suas versões (como Pro e Pro Max), gerações e capacidades/tamanhos. Uma diferença identificada aparece em vermelho, junto às duas descrições, e bloqueia o registro até corrigir a seleção. A confirmação geral não libera uma divergência identificada.

Se não for possível identificar o modelo ou a versão com segurança, o painel pede uma conferência manual específica para o item. Mudar o produto ou a quantidade invalida essa conferência e a confirmação geral. Marcas e descrições não reconhecidas não são tratadas como correspondência automática.

## Registro e ações posteriores

Ao registrar, o sistema cria um protocolo CMP com fornecedor, responsável, data, observações, total exato, linhas originais e vínculos. O XML é guardado em uma tabela privada com RLS, disponível somente para a gestão da loja. Não há alteração do preço de venda ou do custo no cadastro do catálogo.

O protocolo oferece **Baixar XML original da compra** e **Baixar protocolo PDF**, incluindo os valores originais da nota. O resumo não usa a aproximação de custo unitário por unidade de estoque para reconstruir os totais. Isso evita erros de centavos e não confunde desconto ou frete com preço do aparelho.

Registrar a nota não movimenta estoque nem caixa. Após conferir os aparelhos, o gestor confirma a entrada no estoque. Após efetuar o pagamento, confirma o pagamento da compra; a saída financeira usa o total exato do documento. As confirmações mantêm histórico e proteção contra repetição.

A chave é única por loja. Repetir a importação do mesmo documento retorna o protocolo existente, sem criar outro estoque ou pagamento. Uma chave já registrada com conteúdo divergente é recusada; os dados existentes não são substituídos. O cancelamento de um protocolo não libera a chave para outra importação nem cancela uma NF-e.

## Correção após receber os aparelhos

Em **Protocolos → compra → Corrigir produtos da compra**, o gestor escolhe os produtos corretos e confere a prévia dos saldos. O motivo e a confirmação são obrigatórios. A opção atende compras manuais e por XML, inclusive concluídas e pagas; não permite mudar quantidades nem valores. O painel mantém a comparação com a descrição do XML nos vínculos alterados.

A confirmação transfere o saldo líquido entre os produtos e atualiza os itens e os vínculos do protocolo em uma única transação. Se faltar estoque na origem, nenhuma alteração é aplicada. O número da compra, seu recebimento, o status, os valores, o lançamento financeiro e o documento original são preservados. O histórico e o PDF mostram quem corrigiu, quando, por quê e os produtos anteriores e novos. A revisão do protocolo bloqueia confirmações desatualizadas; repetir uma requisição não duplica a transferência nem o pagamento.

Se os saldos já foram corrigidos por movimentações manuais, reconcilie esses ajustes antes de confirmar outra transferência. A correção não presume que uma movimentação manual pertença a esta compra.

## Testes da importação e da correção

`npm run test:invoices` verifica leitura de XML, decimais, rejeição de DTD/documentos inválidos, PDF, isolamento por loja, acesso de vendedores, imutabilidade, transação atômica, duplicidade e valores de estoque/financeiro. Os testes usam dados sintéticos e PostgreSQL em memória, sem documentos reais ou comunicação com a SEFAZ.
