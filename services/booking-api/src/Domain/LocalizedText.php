<?php

declare(strict_types=1);

namespace App\Domain;

/**
 * Text in the platform's languages. French is required, English and Arabic
 * fall back to French when missing.
 */
final class LocalizedText
{
    public const LOCALES = ['fr', 'en', 'ar'];

    /**
     * @param array<string, mixed> $raw
     *
     * @return array<string, string>
     */
    public static function clean(array $raw): array
    {
        $out = [];
        foreach (self::LOCALES as $locale) {
            $value = $raw[$locale] ?? null;
            if (\is_string($value) && '' !== trim($value)) {
                $out[$locale] = trim($value);
            }
        }

        return $out;
    }

    /** @param array<string, string> $text */
    public static function in(array $text, string $locale): string
    {
        return $text[$locale] ?? $text['fr'] ?? '';
    }
}
