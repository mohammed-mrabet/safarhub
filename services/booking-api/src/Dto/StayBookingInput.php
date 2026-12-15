<?php

declare(strict_types=1);

namespace App\Dto;

use Symfony\Component\Validator\Constraints as Assert;

final class StayBookingInput
{
    use GuestFields;

    public function __construct(
        #[Assert\NotBlank]
        #[Assert\Uuid]
        public readonly string $roomTypeId = '',
        #[Assert\NotBlank]
        #[Assert\Date]
        public readonly string $checkIn = '',
        #[Assert\NotBlank]
        #[Assert\Date]
        public readonly string $checkOut = '',
        #[Assert\Range(min: 1, max: 5)]
        public readonly int $units = 1,
        #[Assert\Range(min: 1, max: 20)]
        public readonly int $adults = 2,
        #[Assert\Range(min: 0, max: 10)]
        public readonly int $children = 0,
        #[Assert\NotBlank]
        #[Assert\Length(min: 2, max: 120)]
        public readonly string $guestName = '',
        #[Assert\NotBlank]
        #[Assert\Email(mode: 'strict')]
        #[Assert\Length(max: 254)]
        public readonly string $guestEmail = '',
        #[Assert\Regex(pattern: '/^\+?[0-9 ().-]{6,30}$/', message: 'Invalid phone number.')]
        public readonly string $guestPhone = '',
        #[Assert\Length(max: 500)]
        public readonly string $specialRequests = '',
        #[Assert\Choice(choices: ['fr', 'en', 'ar'])]
        public readonly string $locale = 'fr',
        #[Assert\Regex(pattern: '/^[A-Za-z0-9]{3,32}$/', message: 'Invalid promo code.')]
        public readonly ?string $promoCode = null,
    ) {
    }
}
