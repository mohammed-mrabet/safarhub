<?php

declare(strict_types=1);

namespace App\Dto;

use Symfony\Component\Validator\Constraints as Assert;

final class ExcursionInput
{
    public const INCLUDES = ['transport', 'guide', 'lunch', 'dinner', 'breakfast', 'entrance_fees', 'camel_ride', 'camp_night', 'tea', 'pickup'];

    /**
     * @param array<string, string> $title
     * @param array<string, string> $description
     * @param list<string>          $includes
     */
    public function __construct(
        #[Assert\Collection(fields: [
            'fr' => [new Assert\NotBlank(), new Assert\Length(max: 120)],
            'en' => new Assert\Optional([new Assert\Length(max: 120)]),
            'ar' => new Assert\Optional([new Assert\Length(max: 120)]),
        ])]
        public readonly array $title = [],
        #[Assert\Collection(fields: [
            'fr' => [new Assert\NotBlank(), new Assert\Length(min: 20, max: 4000)],
            'en' => new Assert\Optional([new Assert\Length(max: 4000)]),
            'ar' => new Assert\Optional([new Assert\Length(max: 4000)]),
        ])]
        public readonly array $description = [],
        #[Assert\NotBlank]
        #[Assert\Length(max: 80)]
        public readonly string $city = '',
        #[Assert\NotBlank]
        #[Assert\Length(max: 200)]
        public readonly string $meetingPoint = '',
        #[Assert\Range(min: 1, max: 240)]
        public readonly int $durationHours = 8,
        #[Assert\All([new Assert\Choice(choices: self::INCLUDES)])]
        public readonly array $includes = [],
        #[Assert\Range(min: 1000, max: 10000000)]
        public readonly int $priceAdult = 50000,
        #[Assert\Range(min: 0, max: 10000000)]
        public readonly int $priceChild = 25000,
        #[Assert\Choice(choices: ['flexible', 'moderate', 'non_refundable'])]
        public readonly string $cancellationPolicy = 'flexible',
        #[Assert\Regex(pattern: '/^[A-Za-z0-9-]{1,64}$/')]
        public readonly ?string $orgId = null,
    ) {
    }
}
