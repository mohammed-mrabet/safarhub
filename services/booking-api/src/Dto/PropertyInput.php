<?php

declare(strict_types=1);

namespace App\Dto;

use Symfony\Component\Validator\Constraints as Assert;

final class PropertyInput
{
    public const AMENITIES = ['wifi', 'pool', 'spa', 'hammam', 'parking', 'restaurant', 'breakfast', 'air_conditioning', 'terrace', 'airport_shuttle', 'family_rooms', 'accessible'];

    /**
     * @param array<string, string> $description fr (required), en, ar
     * @param list<string>          $amenities
     */
    public function __construct(
        #[Assert\NotBlank]
        #[Assert\Length(min: 2, max: 120)]
        public readonly string $name = '',
        #[Assert\Choice(choices: ['hotel', 'riad', 'guesthouse', 'kasbah'])]
        public readonly string $type = 'riad',
        #[Assert\NotBlank]
        #[Assert\Length(max: 80)]
        public readonly string $city = '',
        #[Assert\NotBlank]
        #[Assert\Length(max: 200)]
        public readonly string $address = '',
        #[Assert\Collection(fields: [
            'fr' => [new Assert\NotBlank(), new Assert\Length(min: 20, max: 4000)],
            'en' => new Assert\Optional([new Assert\Length(max: 4000)]),
            'ar' => new Assert\Optional([new Assert\Length(max: 4000)]),
        ])]
        public readonly array $description = [],
        #[Assert\Range(min: 1, max: 5)]
        public readonly ?int $stars = null,
        #[Assert\All([new Assert\Choice(choices: self::AMENITIES)])]
        #[Assert\Count(max: 12)]
        public readonly array $amenities = [],
        #[Assert\Choice(choices: ['flexible', 'moderate', 'non_refundable'])]
        public readonly string $cancellationPolicy = 'flexible',
        #[Assert\Range(min: 0, max: 100000)]
        public readonly int $touristTaxPerAdultNight = 0,
        #[Assert\Regex(pattern: '/^([01]\d|2[0-3]):[0-5]\d$/')]
        public readonly string $checkInTime = '14:00',
        #[Assert\Regex(pattern: '/^([01]\d|2[0-3]):[0-5]\d$/')]
        public readonly string $checkOutTime = '12:00',
        /** Admins only: the partner organisation that owns it. */
        #[Assert\Regex(pattern: '/^[A-Za-z0-9-]{1,64}$/')]
        public readonly ?string $orgId = null,
    ) {
    }
}
