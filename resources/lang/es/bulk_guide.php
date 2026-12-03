<?php

return [
    'guide' => 'Ejemplo de CSV e instrucciones de escritura',
    'example' => 'Ejemplo de CSV listo para usar',
    'format' => 'Usa UTF-8 y separa los campos con comas. Entrecomilla los campos con comas, comillas o saltos de línea y duplica toda comilla doble recta que aparezca dentro.',
    'sample_title' => 'Creí a mi padre cuando dijo que estaba bien',
    'sample_body' => 'El domingo mi padre volvió a agarrar la tetera. Le temblaba la mano y le dije: "Ya sirvo yo". Llevaba meses preguntándole cómo estaba. Entonces entendí que nunca le había ofrecido ayuda porque me daba miedo su respuesta.',
    'prompt_title' => 'Instrucciones listas para copiar',
    'prompt_steps' => 'Elige el idioma y la categoría y copia las instrucciones. Pega el CSV resultante en el formulario y revisa la vista previa.',
    'copy' => 'Copiar instrucciones',
    'copied' => 'Instrucciones copiadas.',
    'copy_manually' => 'El texto está seleccionado. Usa la función de copia del navegador.',
    'fields' => [
        'locale' => 'Copia exactamente uno de los códigos permitidos para tu cuenta. El código del portugués de Brasil es pt-br.',
        'category' => 'Elige un código de categoría. Su descripción aparece debajo del selector.',
        'title' => 'Obligatorio. Escribe un título natural en la lengua del relato. Hasta :title_limit caracteres.',
        'body' => 'Obligatorio. Redacta el relato en el mismo idioma que el título. Hasta :body_limit caracteres.',
        'author' => 'Nombre público opcional. Usa :author_header y conserva el quinto campo en cada fila. Déjalo vacío para mantener el anonimato. Hasta :author_limit caracteres.',
    ],
    'prompt' => <<<'PROMPT'
Escribe exactamente :count confesiones ficticias para Lavbe en {language}. Usa los códigos {locale} y {category} ({topic}) en cada entrada. Alcance de la categoría — {description}

Escribe en primera persona, con una voz adulta distinta en cada relato. Parte de una escena cotidiana, un detalle que pueda verse y una razón concreta para contarlo ahora. Usa palabras, ritmos y detalles sociales naturales para la lengua elegida. Incluye referencias locales cuando encajen con la persona, sin convertir una comunidad en un estereotipo.

Varía situaciones, aperturas, intensidad y desenlaces. Deja espacio para momentos tranquilos, tiernos o incómodos. Saca el título de lo que realmente ocurre en el relato. Evita el sensacionalismo, las fórmulas repetidas, las traducciones literales y las moralejas forzadas. Usa historias inventadas y evita datos identificables. Respeta las reglas de la comunidad 18+.

Devuelve solo CSV UTF-8 sin formato. La primera línea es `:header` y le siguen exactamente :count filas de datos. Repite {locale} y {category}. El título admite :title_limit caracteres y el texto :body_limit. Rodea cada título y texto con comillas dobles rectas y duplica las comillas internas. Una línea física por relato. Omite Markdown, comentarios, autores, numeración y líneas vacías. Revisa recuento, columnas, límites y repeticiones.
PROMPT,
];
