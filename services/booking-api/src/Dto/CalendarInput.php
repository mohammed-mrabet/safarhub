<?php

declare(strict_types=1);

namespace App\Dto;

use Symfony\Component\Validator\Constraints as Assert;

/** Bulk update of the nights [from, to) whose weekday is listed (1 = Monday … 7 = Sunday). */
final class CalendarInput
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
        #[Assert\Range(min: 1000, max: 10000000)]
        public readonly ?int $price = null,
        #[Assert\Range(min: 0, max: 500)]
        public readonly ?int $allotment = null,
        public readonly ?bool $closed = null,
    ) {
    }
}
