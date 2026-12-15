<?php

declare(strict_types=1);

namespace App\Entity;

/** Who travels, as entered at checkout (may differ from the account holder's name). */
final class Guest
{
    public function __construct(
        public readonly string $customerId,
        public readonly string $name,
        public readonly string $email,
        public readonly ?string $phone,
    ) {
    }
}
