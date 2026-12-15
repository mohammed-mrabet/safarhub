<?php

declare(strict_types=1);

namespace App\Domain;

enum BookingKind: string
{
    case Stay = 'stay';
    case Excursion = 'excursion';
}
