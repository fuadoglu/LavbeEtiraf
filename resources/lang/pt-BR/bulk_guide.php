<?php

return [
    'guide' => 'Exemplo de CSV e instruções de escrita',
    'example' => 'Exemplo de CSV pronto para usar',
    'format' => 'Use UTF-8 e separe os campos com vírgulas. Ponha aspas duplas retas em campos com vírgula, aspas ou quebra de linha. Dentro do campo, duplique cada ocorrência de aspas duplas retas.',
    'sample_title' => 'Acreditei quando meu pai disse que estava bem',
    'sample_body' => 'No domingo, meu pai pegou a chaleira de novo. A mão dele tremia e eu disse: "Deixa que eu sirvo." Fazia meses que eu perguntava como ele estava. Só naquela hora eu percebi que nunca tinha oferecido ajuda, porque tinha medo da resposta.',
    'prompt_title' => 'Instruções prontas para copiar',
    'prompt_steps' => 'Escolha o idioma e a categoria e copie as instruções. Cole o CSV resultante no formulário abaixo e confira a prévia.',
    'copy' => 'Copiar instruções',
    'copied' => 'Instruções copiadas.',
    'copy_manually' => 'O texto está selecionado. Use o comando de cópia do navegador.',
    'fields' => [
        'locale' => 'Use um dos códigos de idioma permitidos para sua conta, exatamente como aparece. Para português do Brasil, use pt-br.',
        'category' => 'Escolha o código de uma categoria. A descrição aparece abaixo do seletor.',
        'title' => 'Obrigatório. Escreva um título natural no idioma do relato. Até :title_limit caracteres.',
        'body' => 'Obrigatório. Escreva o relato no mesmo idioma do título. Até :body_limit caracteres.',
        'author' => 'Nome público opcional. Use :author_header e mantenha o quinto campo em todas as linhas. Deixe vazio para publicar de forma anônima. Até :author_limit caracteres.',
    ],
    'prompt' => <<<'PROMPT'
Escreva exatamente :count desabafos fictícios para a Lavbe em {language}. Use os códigos {locale} e {category} ({topic}) em todas as linhas. Escopo da categoria — {description}

Escreva em primeira pessoa, com uma voz adulta diferente em cada relato. Parta de uma cena do cotidiano, de um detalhe concreto e de uma razão para a pessoa falar disso agora. Use maneiras de falar e situações que soem naturais no idioma. Inclua referências locais quando fizerem sentido para o personagem, sem tratar toda a comunidade como se tivesse a mesma rotina ou visão de mundo.

Varie contextos, começos, ritmos, emoções e finais. Dê espaço a momentos discretos, afetuosos ou constrangedores. Tire o título do que acontece no relato. Evite caça-cliques, fórmulas repetidas, tradução literal e lição de moral empurrada. Invente as histórias sem usar pessoas reais ou dados que as identifiquem. Respeite as regras da comunidade 18+.

Entregue apenas CSV UTF-8 bruto. A primeira linha deve ser `:header`, seguida de exatamente :count linhas de dados. Repita {locale} e {category} em cada linha. Use até :title_limit caracteres no título e :body_limit no texto. Coloque título e texto entre aspas duplas retas e duplique as aspas internas. Use uma linha física por relato. Sem Markdown, comentários, campo de autor, linhas em branco ou numeração. Confira a contagem, as colunas, os limites e as repetições.
PROMPT,
];
