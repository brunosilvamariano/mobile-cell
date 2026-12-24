# Importação interna de listas

O gestor acessa **Produtos → Importar lista**, cola o texto do WhatsApp e escolhe **Analisar lista**. O reconhecimento usa regras locais no navegador. Não usa modelo generativo, não consulta uma API de IA, não transmite o texto a um fornecedor de IA e não cobra por análise.

Use uma linha por versão, com nome, capacidade e preço à vista. Cabeçalhos de condição e modelo são aceitos:

```text
LACRADOS
iPhone 16 128 GB Rosa — R$ 4.499,00
SEMINOVOS
iPhone 13
128 GB Meia-noite — R$ 2.000,00
256 GB Azul — R$ 2.300,00
```

O limite é de 12.000 caracteres e 25 versões por análise. Textos não interpretados permanecem em uma área de conferência. Preços com entrada, parcelamento ou vários valores precisam de correção manual. Uma marca desconhecida nunca recebe automaticamente a foto do modelo anterior.

Na revisão, o gestor pode corrigir modelo, capacidade/tamanho, condição, preço e cores; excluir itens da seleção; e visualizar o card real do catálogo. O sistema usa somente as fotos já existentes da biblioteca do projeto. Modelos ou cores sem correspondência exata exigem revisão ou cadastro manual. A imagem de referência não comprova o estado de um seminovo.

Cada item selecionado precisa ser conferido antes de cadastrar. Não se presumem bateria, garantia, custo, estoque ou condição parcelada. Os produtos são criados **ocultos, com estoque zero**, sem substituir produtos existentes. Complete o cadastro e publique quando estiver pronto.

O salvamento usa as RPCs existentes, com as permissões da loja atual. Cada produto confirmado é mantido; uma falha interrompe a sequência e identifica o item. Repetir a tentativa no mesmo diálogo conserva o identificador do produto. Depois de uma falha de conexão, atualize o catálogo antes de iniciar uma nova importação.

Essa primeira versão não atualiza preços de produtos existentes. Abra o cadastro existente para fazer alterações. Um modelo generativo poderia ampliar o reconhecimento de listas irregulares, mas exigiria infraestrutura própria ou um provedor com custos e limites configurados.

Validação: `npm run test:import-list`, `npm run typecheck` e `npm run build`.
