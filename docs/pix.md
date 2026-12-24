# Pix no painel da loja

O QR Code é estático e preparado localmente a partir da chave cadastrada pela loja, valor em centavos e referência do pagamento. Não há consulta ao banco nem confirmação automática. O vendedor confere o recebimento no aplicativo bancário e registra a baixa pelo fluxo existente do pedido.

`src/lib/pix.ts` segue o [Manual de Padrões para Iniciação do Pix, versão 2.11.0, §§2.5–2.6](https://www.bcb.gov.br/content/estabilidadefinanceira/pix/Regulamento_Pix/II_ManualdePadroesparaIniciacaodoPix.pdf). A referência usa todos os bits do UUID do pagamento, codificados em 25 caracteres alfanuméricos. O código não inclui dados do cliente, vendedor, custo ou observações. O banco do pagador identifica o titular real pela chave cadastrada no DICT; o nome informado no painel não substitui esse cadastro.

Os limites dos campos e o checksum CRC16/CCITT-FALSE seguem a tabela 1 do [Manual BR Code 2.0.0](https://aprendervalor.bcb.gov.br/content/config/Documents/BR_Code_MANUAL_Version_2_May_2020.pdf). Nome e cidade são convertidos para letras latinas sem acentos e maiúsculas, com limites de 25 e 15 caracteres. Valores longos são rejeitados, sem cortes silenciosos. O CRC apenas verifica a integridade do protocolo e não autentica pagamentos.

Os formatos de chave seguem a [documentação oficial do DICT](https://bcb.gov.br/content/estabilidadefinanceira/pix/API-DICT.html). O telefone brasileiro é convertido para formato internacional; e-mail fica em minúsculas; documentos têm pontuação removida. O CNPJ aceita a versão alfanumérica e seus dígitos verificadores conforme o [manual da Receita Federal](https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/publicacoes/documentos-tecnicos/cnpj/manual-dv-cnpj.pdf).

`PixPaymentCode` recebe `{ config, amount, reference, label? }`: configuração Pix privada da loja, valor inteiro em centavos e UUID estável do pagamento. A imagem usa `qrcode` localmente, correção M e margem de quatro módulos, com opções de copiar o código ou baixar PNG. A configuração pertence ao contexto administrativo autenticado; não deve ser incluída nas respostas públicas da vitrine.

Verificação: `node tests/pix.mjs`. Os testes usam exemplos públicos de documentação, incluindo o vetor BCB com CRC `1D3D`; não usam dados bancários reais. Eles verificam formato e imagem, sem consultar a existência da chave no banco ou executar uma transferência.
