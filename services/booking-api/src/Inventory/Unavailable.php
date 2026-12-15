<?php

declare(strict_types=1);

namespace App\Inventory;

/** The requested rooms or seats are no longer available (sold out, closed or just taken). */
final class Unavailable extends \RuntimeException
{
}
