<?php

return [
    'guide' => 'Formato y columnas del CSV',
    'example' => 'Ejemplo de CSV listo para usar',
    'format' => 'Usa UTF-8 y separa los campos con comas. Entrecomilla los campos con comas, comillas o saltos de línea y duplica toda comilla doble recta que aparezca dentro.',
    'sample_title' => 'Creí a mi padre cuando dijo que estaba bien',
    'sample_body' => 'El domingo mi padre volvió a agarrar la tetera. Le temblaba la mano y le dije: "Ya sirvo yo". Llevaba meses preguntándole cómo estaba. Entonces entendí que nunca le había ofrecido ayuda porque me daba miedo su respuesta.',
    'prompt_title' => 'Instrucciones listas para copiar',
    'prompt_steps' => 'Elige los idiomas, las categorías y la cantidad. Revisa la distribución, copia las instrucciones y pega el CSV obtenido abajo.',
    'copy' => 'Copiar instrucciones',
    'copied' => 'Texto copiado.',
    'copy_manually' => 'El texto está seleccionado. Usa la función de copia del navegador.',
    'fields' => [
        'locale' => 'Copia exactamente uno de los códigos permitidos para tu cuenta. El código del portugués de Brasil es pt-br.',
        'category' => 'Elige un código de categoría. Su descripción aparece debajo del selector.',
        'title' => 'Obligatorio. Escribe un título natural en la lengua del relato. Hasta :title_limit caracteres.',
        'body' => 'Obligatorio. Redacta el relato en el mismo idioma que el título. Hasta :body_limit caracteres.',
        'author' => 'Nombre público opcional. Usa :author_header y conserva el quinto campo en cada fila. Déjalo vacío para mantener el anonimato. Hasta :author_limit caracteres.',
    ],
    'prompt' => <<<'PROMPT'
Escribe para Lavbe exactamente :count confesiones ficticias en primera persona. Respeta la cantidad por combinación de idioma y categoría, el alcance de los temas y la distribución de longitudes. Crea historias distintas para cada idioma.

{pairs}

{topics}

{lengths}

Escribe en primera persona, con una voz adulta distinta en cada relato. Parte de una escena cotidiana, un detalle que pueda verse y una razón concreta para contarlo ahora. Usa palabras, ritmos y detalles sociales naturales para la lengua elegida. Incluye referencias locales cuando encajen con la persona, sin convertir una comunidad en un estereotipo.

Dale a cada narrador una verdad concreta que le cueste admitir. Muéstrala con un acto, un silencio deliberado o una reacción inesperada. Una persona puede ir al grano, otra reírse de sí misma y otra seguir enfadada. Varía lo que queda por resolver. No alargues un relato breve con relleno. En uno largo, cada detalle debe aclarar el hecho o la decisión. Reparte las longitudes entre géneros temáticos.

Varía situaciones, aperturas, intensidad y desenlaces. Deja espacio para momentos tranquilos, tiernos o incómodos. Saca el título de lo que realmente ocurre en el relato. Evita el sensacionalismo, las fórmulas repetidas, las traducciones literales y las moralejas forzadas. Usa historias inventadas y evita datos identificables. Respeta las reglas de la comunidad 18+.

Devuelve solo CSV sin formato y en UTF-8. La primera línea debe ser exactamente `:header`, seguida de :count filas de datos con los códigos indicados. Usa hasta :title_limit caracteres para el título y :body_limit para el texto. Encierra ambos campos entre comillas dobles rectas y duplica los caracteres de comilla que contengan. Usa una línea física por relato. Omite Markdown, explicaciones, números, líneas vacías y autor. Revisa total, cantidades por combinación, longitudes, cuatro columnas y tramas repetidas.
PROMPT,
];
