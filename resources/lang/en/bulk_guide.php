<?php

return [
    'guide' => 'CSV example and writing prompt',
    'example' => 'Ready-to-use CSV example',
    'format' => 'Use UTF-8 and separate fields with commas. Wrap fields containing commas, quotes or line breaks in straight double quotes. Double any straight double quotes inside the field.',
    'sample_title' => 'I believed Dad when he said he was fine',
    'sample_body' => 'On Sunday Dad reached for the kettle again. His hand was shaking, so I said, "I\'ll pour it." I\'d been asking how he was for months. It hit me that I hadn\'t offered to help because I was scared of hearing the answer.',
    'prompt_title' => 'Copy-ready prompt',
    'prompt_steps' => 'Choose a language and category, then copy the prompt. Paste the resulting CSV into the form below and check the preview.',
    'copy' => 'Copy prompt',
    'copied' => 'Prompt copied.',
    'copy_manually' => 'The text is selected. Use your browser’s copy command.',
    'fields' => [
        'locale' => 'Use an exact language code from the choices available to your account. For example, use pt-br for Brazilian Portuguese.',
        'category' => 'Choose one category code. Its scope appears beneath the selector.',
        'title' => 'Required. Write a natural title in the story’s language. Maximum :title_limit characters.',
        'body' => 'Required. Write the story in the same language as the title. Maximum :body_limit characters.',
        'author' => 'Optional public name. Use :author_header and keep the fifth field in every row. Leave it empty for anonymity. Maximum :author_limit characters.',
    ],
    'prompt' => <<<'PROMPT'
Write exactly :count fictional first-person confessions for Lavbe in {language}. Use locale {locale} and category {category} ({topic}) for every entry. Scope of the category — {description}

Give each adult narrator a distinct voice. Build the confession around a plausible scene, a concrete detail and a tension the narrator has a reason to talk about now. Draw on everyday relationships, routines and ways of speaking that would sound natural in the chosen language. Use regional details only where they fit, and avoid casting the whole language community as one culture.

Vary viewpoints, circumstances, emotional intensity, openings and endings. Let some stories be quiet, awkward or warm. Base each title on the actual story and avoid clickbait, formulaic prose, literal translations and tidy moral lessons. Keep the stories original and fictional. Omit real identities and identifying information and follow the 18+ community rules.

Return raw UTF-8 CSV only. Use `:header` as the first line and exactly :count data rows. Repeat {locale} and {category} in each row. Keep titles within :title_limit characters and bodies within :body_limit. Enclose each title and body in straight double quotes and double any straight double quote inside a field. Put each confession on one physical line. Omit Markdown, commentary, author fields, blank lines and numbering. Check row count, field count, limits and uniqueness before returning the CSV.
PROMPT,
];
