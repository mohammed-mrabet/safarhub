<?php

declare(strict_types=1);

namespace App\Dto;

use Symfony\Component\Validator\Constraints as Assert;

final class TransitionInput
{
    public function __construct(
        #[Assert\Choice(choices: ['check_in', 'check_out', 'complete', 'no_show', 'cancel'])]
        public readonly string $transition = '',
        #[Assert\Positive]
        public readonly int $expectedVersion = 0,
        #[Assert\Length(max: 300)]
        public readonly string $reason = '',
    ) {
    }
}
