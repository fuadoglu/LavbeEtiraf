<?php

return [
    'guide' => 'Formato e colunas do CSV',
    'example' => 'Exemplo de CSV pronto para usar',
    'format' => 'Use UTF-8 e separe os campos com vírgulas. Ponha aspas duplas retas em campos com vírgula, aspas ou quebra de linha. Dentro do campo, duplique cada ocorrência de aspas duplas retas.',
    'sample_title' => 'Acreditei quando meu pai disse que estava bem',
    'sample_body' => 'No domingo, meu pai pegou a chaleira de novo. A mão dele tremia e eu disse: "Deixa que eu sirvo." Fazia meses que eu perguntava como ele estava. Só naquela hora eu percebi que nunca tinha oferecido ajuda, porque tinha medo da resposta.',
    'prompt_title' => 'Instruções prontas para copiar',
    'prompt_steps' => 'Escolha os idiomas, as categorias e a quantidade de relatos. Se quiser, adicione subtemas. Confira a distribuição, copie o prompt e cole abaixo o CSV gerado.',
    'copy' => 'Copiar instruções',
    'copied' => 'Texto copiado.',
    'copy_manually' => 'O texto está selecionado. Use o comando de cópia do navegador.',
    'fields' => [
        'locale' => 'Use um dos códigos de idioma permitidos para sua conta, exatamente como aparece. Para português do Brasil, use pt-br.',
        'category' => 'Informe em cada linha o código da categoria principal do relato.',
        'subtopic' => 'Insira esta coluna depois de category. Copie o código exato de um único subtema da categoria ou deixe o campo vazio para a seleção automática. Você pode omitir a coluna se não tiver escolhido nenhum subtema para o lote.',
        'title' => 'Obrigatório. Escreva um título natural no idioma do relato. Até :title_limit caracteres.',
        'body' => 'Obrigatório. Escreva o relato no mesmo idioma do título. Até :body_limit caracteres.',
        'author' => 'Na importação direta, adicione author como última coluna para exibir o nome. Exemplo de cabeçalho — :author_header. Use até :author_limit caracteres ou deixe o último campo vazio para publicar anonimamente.',
    ],
    'prompt' => <<<'PROMPT'
Escreva exatamente :count relatos fictícios em primeira pessoa para o Lavbe. Siga a quantidade de cada grupo, os limites temáticos e a distribuição de tamanhos. Crie histórias diferentes para cada idioma.

{pairs}

{topics}

{lengths}

Escreva em primeira pessoa, com uma voz adulta diferente em cada relato. Parta de uma cena do cotidiano, de um detalhe concreto e de uma razão para a pessoa falar disso agora. Use maneiras de falar e situações que soem naturais no idioma. Inclua referências locais quando fizerem sentido para o personagem, sem tratar toda a comunidade como se tivesse a mesma rotina ou visão de mundo.

Dê a cada narrador uma verdade concreta difícil de admitir. Mostre isso em um gesto, um silêncio deliberado ou uma reação inesperada. Uma pessoa pode ir direto ao ponto, outra rir de si mesma e outra ainda estar com raiva. Varie o que fica sem resposta. Evite alongar os relatos curtos. Nos longos, cada detalhe deve esclarecer o ocorrido ou a decisão. Distribua os tamanhos entre as categorias sempre que possível.

Varie contextos, começos, ritmos, emoções e finais. Dê espaço a momentos discretos, afetuosos ou constrangedores. Tire o título do que acontece no relato. Evite caça-cliques, fórmulas repetidas, tradução literal e lição de moral empurrada. Invente as histórias sem usar pessoas reais ou dados que as identifiquem. Respeite as regras da comunidade 18+.

Retorne apenas CSV bruto em UTF-8. A primeira linha deve ser exatamente `:header`, seguida de :count linhas de dados com os códigos indicados. Use até :title_limit caracteres no título e :body_limit no texto. Coloque aspas duplas retas em volta dos dois campos e duplique as aspas internas. Mantenha cada relato em uma única linha física. Não inclua Markdown, explicações, números, linhas vazias ou autor. Confira o total, as quantidades por grupo e o tamanho dos textos. Verifique se as colunas correspondem ao cabeçalho e se há enredos repetidos.
PROMPT,
];
