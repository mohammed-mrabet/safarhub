<?php

declare(strict_types=1);

namespace App\Dto;

use Symfony\Component\Validator\Constraints as Assert;

final class ReviewInput
{
    public function __construct(
        #[Assert\Range(min: 1, max: 5)]
        public readonly int $rating = 0,
        #[Assert\NotBlank]
        #[Assert\Length(min: 10, max: 2000)]
        public readonly string $comment = '',
        #[Assert\Choice(choices: ['fr', 'en', 'ar'])]
        public readonly string $locale = 'fr',
    ) {
    }
}
