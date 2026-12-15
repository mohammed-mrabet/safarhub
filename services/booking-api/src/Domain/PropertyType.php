<?php

declare(strict_types=1);

namespace App\Domain;

enum PropertyType: string
{
    case Hotel = 'hotel';
    case Riad = 'riad';
    case GuestHouse = 'guesthouse';
    case Kasbah = 'kasbah';
}
