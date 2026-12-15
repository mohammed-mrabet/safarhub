<?php

declare(strict_types=1);

namespace App\Dto;

use Symfony\Component\Validator\Constraints as Assert;

/** Creates one departure per selected day of [from, to], at the same local time. */
final class DeparturesInput
{
    /** @param list<int> $weekdays */
    public function __construct(
        #[Assert\NotBlank]
        #[Assert\Date]
        public readonly string $from = '',
        #[Assert\NotBlank]
        #[Assert\Date]
        public readonly string $to = '',
        #[Assert\Count(min: 1, max: 7)]
        #[Assert\All([new Assert\Range(min: 1, max: 7)])]
        public readonly array $weekdays = [1, 2, 3, 4, 5, 6, 7],
        /** Local time in Morocco. */
        #[Assert\Regex(pattern: '/^([01]\d|2[0-3]):[0-5]\d$/')]
        public readonly string $time = '09:00',
        #[Assert\Range(min: 1, max: 200)]
        public readonly int $capacity = 12,
    ) {
    }
}
