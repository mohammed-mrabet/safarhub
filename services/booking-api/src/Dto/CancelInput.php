<?php

declare(strict_types=1);

namespace App\Dto;

use Symfony\Component\Validator\Constraints as Assert;

final class CancelInput
{
    public function __construct(
        #[Assert\Length(max: 300)]
        public readonly string $reason = '',
    ) {
    }
}
