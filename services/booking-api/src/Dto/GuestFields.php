<?php

declare(strict_types=1);

namespace App\Dto;

use App\Entity\Guest;
use App\Security\ApiUser;

/** Shared by the booking inputs. */
trait GuestFields
{
    public function guest(ApiUser $user): Guest
    {
        $phone = trim($this->guestPhone);

        return new Guest($user->getId(), trim($this->guestName), mb_strtolower(trim($this->guestEmail)), '' === $phone ? null : $phone);
    }

    public function requests(): ?string
    {
        $text = trim($this->specialRequests);

        return '' === $text ? null : $text;
    }
}
