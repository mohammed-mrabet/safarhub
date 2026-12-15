<?php

declare(strict_types=1);

namespace App\Dto;

use Symfony\Component\Validator\Constraints as Assert;

final class PromoCodeInput
{
    public function __construct(
        #[Assert\Regex(pattern: '/^[A-Za-z0-9]{4,32}$/', message: '4 to 32 letters or digits.')]
        public readonly string $code = '',
        #[Assert\Range(min: 1, max: 50)]
        public readonly int $percentOff = 10,
        #[Assert\NotBlank]
        #[Assert\Date]
        public readonly string $validFrom = '',
        #[Assert\NotBlank]
        #[Assert\Date]
        public readonly string $validUntil = '',
        #[Assert\Range(min: 1, max: 100000)]
        public readonly int $maxRedemptions = 100,
        #[Assert\Range(min: 1, max: 30)]
        public readonly int $minNights = 1,
        /** Admins: null for a platform-wide code. */
        #[Assert\Regex(pattern: '/^[A-Za-z0-9-]{1,64}$/')]
        public readonly ?string $orgId = null,
    ) {
    }
}
