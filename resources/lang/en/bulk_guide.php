<?php

return [
    'guide' => 'CSV format and columns',
    'example' => 'Ready-to-use CSV example',
    'format' => 'Use UTF-8 and separate fields with commas. Wrap fields containing commas, quotes or line breaks in straight double quotes. Double any straight double quotes inside the field.',
    'sample_title' => 'I believed Dad when he said he was fine',
    'sample_body' => 'On Sunday Dad reached for the kettle again. His hand was shaking, so I said, "I\'ll pour it." I\'d been asking how he was for months. It hit me that I hadn\'t offered to help because I was scared of hearing the answer.',
    'prompt_title' => 'Copy-ready prompt',
    'prompt_steps' => 'Choose the languages, categories and number of stories. Add subtopics if you like. Check the distribution, copy the prompt and paste the resulting CSV into the form below.',
    'copy' => 'Copy prompt',
    'copied' => 'Text copied.',
    'copy_manually' => 'The text is selected. Use your browser’s copy command.',
    'fields' => [
        'locale' => 'Use an exact language code from the choices available to your account. For example, use pt-br for Brazilian Portuguese.',
        'category' => 'Enter the code for the story’s main category in each row.',
        'subtopic' => 'Insert this column after category. Copy one subtopic code from that category exactly as shown, or leave the field empty for automatic selection. You can omit the column if no subtopics were selected for the batch.',
        'title' => 'Required. Write a natural title in the story’s language. Maximum :title_limit characters.',
        'body' => 'Required. Write the story in the same language as the title. Maximum :body_limit characters.',
        'author' => 'For direct imports, add author as the last column to show a public name. Example header — :author_header. Use up to :author_limit characters or leave the final field empty for anonymity.',
    ],
    'prompt' => <<<'PROMPT'
Write exactly :count fictional first-person confessions for Lavbe. Follow the count for each group, the category scopes and the length distribution below. Write different stories for each language.

{pairs}

{topics}

{lengths}

Give each adult narrator a distinct voice. Build the confession around a plausible scene, a concrete detail and a tension the narrator has a reason to talk about now. Draw on everyday relationships, routines and ways of speaking that would sound natural in the chosen language. Use regional details only where they fit, and avoid casting the whole language community as one culture.

Give each narrator one truth they struggle to admit. It may show in an action, a deliberate silence or a reaction that surprised them. Let one narrator get to the point in two sentences, another laugh at themselves and another still be angry. Vary how a secret surfaces and how much gets resolved. Keep short pieces tight and make every detail in a long piece clarify the event or decision. Spread lengths across categories where possible.

Vary viewpoints, circumstances, emotional intensity, openings and endings. Let some stories be quiet, awkward or warm. Base each title on the actual story and avoid clickbait, formulaic prose, literal translations and tidy moral lessons. Keep the stories original and fictional. Omit real identities and identifying information and follow the 18+ community rules.

Return raw UTF-8 CSV only. The first line must be exactly `:header`, followed by exactly :count data rows using the listed codes. The title can have up to :title_limit characters and the body up to :body_limit. Enclose both fields in straight double quotes, double each straight double quote inside a field, and keep each story on one physical line. Omit Markdown, commentary, numbering, blank lines and author fields. Check the total and the count for each group. Verify story lengths, match each row to the header and check for repeated plots.
PROMPT,
];
