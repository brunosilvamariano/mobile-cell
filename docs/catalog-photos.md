# Fotos do catálogo Áuria Mobile

A troca foi aplicada em 30 produtos do catálogo local, no seed e no Supabase. Os 20 arquivos WebP foram enviados ao bucket público `product-images`, pasta `auria-catalog-v1`. Variações de capacidade e tamanho usam a imagem oficial da respectiva família; as composições podem mostrar várias cores, sem afirmar disponibilidade de uma cor específica.

- Imagens: produto isolado, sem mãos, pessoas, etiquetas de revendas ou cenários.
- Padrão atual: 1200 × 750 px, fundo transparente, enquadramento centralizado, WebP qualidade 94.
- Procedência: `product-image-sources.json`, com artigo oficial e URL de cada arquivo. Imagens oficiais da Apple não têm licença aberta: disponibilidade pública e crédito não substituem autorização de reutilização comercial. Essa autorização não foi verificada.
- Auditoria e reversão: `catalog-photo-audit.json`, `rollback-catalog-photos.sql` e migração `004_catalog_photos.sql`. A migração altera somente fotos cuja lista antiga e nome ainda coincidam com a auditoria.
- Reprodução das imagens: `node scripts/prepare-product-images.mjs` (requer rede e sharp já instalado).

Verificação: 30 produtos publicados antes e depois; todos os campos públicos exceto fotos permaneceram iguais; 20 URLs retornaram imagem WebP válida; zero produtos com referência a `zenatocell` nas fotos, incluindo a consulta direta à tabela no SQL Editor. Nenhum lançamento de estoque foi realizado. TypeScript e build passaram. A vitrine local foi recarregada e conferida visualmente.

A foto genérica do interior da loja usada no login já fazia parte do projeto. Ela foi preservada e copiada para o diretório da identidade atual. A seção do Google foi preservada conforme solicitado anteriormente.

## Fotos por cor e apresentação

O mapa `src/data/product-color-photos.json` cobre as 94 combinações de modelo e cor oferecidas: 76 de iPhones e 18 de Apple Watch (SE 2, Series 9, Series 10 e Ultra 2). `product-color-image-sources.json` registra a fonte de cada arquivo. A foto vermelha do Series 9 vem da página do modelo MRXK3ZP/A da Best Denki; as demais fotos por cor vêm do CDN da Apple. As notas de direitos acima se aplicam também a esses arquivos.

As imagens por cor usam o mesmo quadro transparente de 1200 × 750 px, sem pessoas ou cenários, sem recolorir produtos. O script `prepare-color-photos.mjs` reproduz todos os arquivos do manifesto. Os cards, a galeria do produto e os banners têm a mesma superfície cinza suave; as fotos ficam inteiras e centralizadas. O mapa compartilhado fornece a foto escolhida nos cards, detalhes e carrinho, preservando os uploads personalizados do cadastro.

## Revisão de enquadramento e acabamento

As fotos de iPhone 16 e 18 Pro/Pro Max foram trocadas de closes de câmera (`_AV2`) para vistas completas do modelo na respectiva cor. As oito fotos do iPhone 16 Pro/Pro Max tiveram a moldura embutida removida antes do enquadramento. O processamento preserva os pixels internos do produto e remove somente o fundo uniforme conectado à borda. Todos os 114 arquivos foram versionados com `-v2` para evitar a exibição de imagens antigas em cache.

A vitrine resolve somente as URLs do conjunto gerenciado `auria-catalog-v1` para os novos arquivos locais. As referências no banco e uploads personalizados continuam preservados; o site passa a renderizar os arquivos revisados sem precisar regravar produtos ou movimentar estoque. Cards, banner principal, banners de categoria e detalhes recebem a mesma versão.

Nos Apple Watch, o seletor identifica a cor da caixa, e o texto explica a cor da pulseira da foto (por exemplo, caixa prateada com pulseira azul). O seletor de quantidade nos detalhes usa menos/mais, limites 1–99 e saída acessível. O CTA segue o contorno da vitrine.

Validação de imagens: `node tests/catalog.images.mjs`, conferindo dimensões, transparência nos cantos, preenchimento vertical de cada cor e exclusão dos closes. Auditoria visual: 94 combinações de cor e 20 imagens gerais em folhas de contato, além de conferência da vitrine e página do produto.

## Seleção pela pulseira

As 18 opções de Apple Watch agora representam a cor real da pulseira fotografada. O arquivo `watch-finishes.json` associa escolha, caixa e pulseira e permite ler nomes anteriores do cadastro/carrinho. Exemplos: SE 2 Azul → caixa prateada com pulseira azul; Series 10 Rosa → caixa ouro rosa com pulseira rosa; Ultra 2 Branco → caixa natural com pulseira branca. O site oferece somente essas combinações fotografadas, sem prometer uma pulseira prateada ou dourada com foto de outra cor. Os arquivos de foto recebem o sufixo `band-v3` para renovar o cache. O mapa é compartilhado por card, detalhes, carrinho e cadastro.
