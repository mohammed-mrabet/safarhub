<?php

declare(strict_types=1);

namespace App\Http;

use App\Domain\LocalizedText;
use Symfony\Component\HttpFoundation\Request;

/** Strict parsing of query-string parameters. */
final class Query
{
    public static function locale(Request $request): string
    {
        $locale = (string) $request->query->get('locale', '');
        if (\in_array($locale, LocalizedText::LOCALES, true)) {
            return $locale;
        }
        $preferred = $request->getPreferredLanguage(LocalizedText::LOCALES);

        return \is_string($preferred) ? $preferred : 'fr';
    }

    /** A Y-m-d date, or null when absent. */
    public static function date(Request $request, string $name): ?\DateTimeImmutable
    {
        $value = $request->query->get($name);
        if (null === $value || '' === $value) {
            return null;
        }
        $date = \DateTimeImmutable::createFromFormat('!Y-m-d', (string) $value);
        if (false === $date || $date->format('Y-m-d') !== $value) {
            throw new ApiException(400, \sprintf('"%s" must be a date (YYYY-MM-DD).', $name));
        }

        return $date;
    }

    public static function int(Request $request, string $name, int $default, int $min, int $max): int
    {
        $value = $request->query->get($name);
        if (null === $value || '' === $value) {
            return $default;
        }
        if (!preg_match('/^\d{1,6}$/', (string) $value)) {
            throw new ApiException(400, \sprintf('"%s" must be a whole number.', $name));
        }

        return max($min, min($max, (int) $value));
    }

    public static function string(Request $request, string $name, int $maxLength = 80): ?string
    {
        $value = trim((string) $request->query->get($name, ''));

        return '' === $value ? null : mb_substr($value, 0, $maxLength);
    }
}
