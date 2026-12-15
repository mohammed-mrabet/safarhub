<?php

declare(strict_types=1);

namespace App\Dto;

use Symfony\Component\Validator\Constraints as Assert;

final class RoomTypeInput
{
    /**
     * @param array<string, string> $name
     * @param array<string, string> $description
     */
    public function __construct(
        #[Assert\Collection(fields: [
            'fr' => [new Assert\NotBlank(), new Assert\Length(max: 80)],
            'en' => new Assert\Optional([new Assert\Length(max: 80)]),
            'ar' => new Assert\Optional([new Assert\Length(max: 80)]),
        ])]
        public readonly array $name = [],
        #[Assert\Collection(fields: [
            'fr' => new Assert\Optional([new Assert\Length(max: 2000)]),
            'en' => new Assert\Optional([new Assert\Length(max: 2000)]),
            'ar' => new Assert\Optional([new Assert\Length(max: 2000)]),
        ])]
        public readonly array $description = [],
        #[Assert\Range(min: 1, max: 12)]
        public readonly int $maxGuests = 2,
        #[Assert\Range(min: 1, max: 500)]
        public readonly int $totalUnits = 1,
        /** Centimes of MAD per night. */
        #[Assert\Range(min: 1000, max: 10000000)]
        public readonly int $basePrice = 50000,
        public readonly bool $active = true,
    ) {
    }
}
