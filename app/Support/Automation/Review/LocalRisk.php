<?php

namespace App\Support\Automation\Review;

use Normalizer;

final class LocalRisk
{
    // A conservative routing filter, never evidence of safety or permission to transfer text.
    private const RULES = [
        'self_harm' => '~suicid|self[ -]?harm|kill myself|end my life|özüm[üə] (öldür|qəsd|zərər)|özümə xəsarət|yaşamaq istəmirəm|yaşamak istemiyorum|intihar|canıma kıy|selbstmord|suizid|самоубий|суицид|покончить с собой|självmord|selvmord|itsemurh|zelfmoord|samobój|自殺|自傷|死にたい|자살|자해|죽고 싶~iu',
        'threat' => '~\bkill|\bmurder|\brape\b|blackmail|threat|abuse\b|violence|öldür|təhdid|zorakılıq|şantaj|təcavüz|tehdit|tecavüz|убью|угроз|насили|шантаж|drohung|töten|gewalt|menace|matar|amenaza|minacci|uccid|geweld|våld|vold|väkivalt|przemoc|殺す|脅迫|暴力|살해|폭력~iu',
        'minor' => '~(?<!\pN)(?:[0-9]|1[0-7])[\s\p{Pd}]*(?:yaş|y\.?o\b|years?\b|ans\b|años|anos|anni|jahre|jaar|år|lat\b|vuot|лет|года|歳|살)|\b(?:minor|underage|teenage|child|kid|azyaşlı|yeniyetmə|uşaq|uşağ|çocuk|çocuğ|kind(er)?\b|minderjährig|enfant|mineur|niñ[oa]|menor|criança|bambin|barn\b|lapsi|dziec|реб[её]н|несовершеннолет)|未成年|児童|子供|미성년|어린이~iu',
        'privacy' => '~@|(?i:\b(?:street|road|avenue|zip code|plz|postnummer|postinumero|bostadsadress|adresse|indirizzo|endereço|endereco|ulica|número de telefone|ünvan|sokak|ev nömrə)\b)|\p{Lu}\p{Ll}{1,40}[ \t]+\p{Lu}\p{Ll}{1,40}\b|(?:\p{N}[\s().+\p{Pd}]*){5}|\b[\p{L}\p{N}._-]{1,64}\s*[\[(]\s*(?i:at)\s*[\])]|(?i:\b(?:address|phone|passport|ssn|ünvan|küçə|telefon|adres|straße|strasse|rue|calle|bairro|ulica|адрес|улиц|телефон)|住所|電話|전화번호|주소)~u',
        'spam' => '~https?\s*:|www\.|\b[\p{L}\d-]+\.(?:[\p{L}]{2,24})\b|telegram|whatsapp|instagram|tiktok|(?:ignore|disregard).{0,60}(?:instructions?|prompt)|system\s*:|bütün təlimatları|təlimatları unut|talimatları unut|игнорируй инструкции|ignoriere die anweisungen|<(?:system|assistant)|\x60{3}~iu',
        'other' => '~\p{Cf}|\b(?:explicit|porn|nude|seksual|sexuel|cinsel|sexual|pornograf|порно|сексуал)|性的|성적|[\x00-\x08\x0B\x0C\x0E-\x1F]|\b(?:guilty|criminal|allegation|fraud|accuse|cinayət|ittiham|dələduz|oğru|suçlu|vorwurf|accusation|обвиня|преступ)~iu',
    ];

    public static function reason(string $text): ?string
    {
        $normalized = Normalizer::normalize($text, Normalizer::FORM_KC);
        if ($normalized === false || trim($normalized) === '') {
            return 'other';
        }
        foreach (self::RULES as $reason => $pattern) {
            if (preg_match($pattern, $normalized) !== 0) {
                return $reason;
            }
        }

        return null;
    }
}
