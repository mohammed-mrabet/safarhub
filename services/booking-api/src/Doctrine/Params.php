<?php

declare(strict_types=1);

namespace App\Doctrine;

use Doctrine\Common\Collections\ArrayCollection;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Query\Parameter;
use Symfony\Component\Uid\Uuid;

/**
 * Doctrine ORM 3 takes a collection of Parameter objects: build it from a plain array.
 * Parameters compared with DATE columns must be bound as dates (not date-times),
 * or SQLite compares "2027-02-10" with "2027-02-10 00:00:00" as strings, and
 * entities are bound by their UUID with the uuid type.
 */
final class Params
{
    /**
     * @param array<string, mixed> $values
     * @param list<string>         $dates  names of the parameters to bind as DATE
     *
     * @return ArrayCollection<int, Parameter>
     */
    public static function of(array $values, array $dates = []): ArrayCollection
    {
        $params = [];
        foreach ($values as $name => $value) {
            if (\in_array($name, $dates, true)) {
                $params[] = new Parameter($name, $value, Types::DATE_IMMUTABLE);
            } elseif (\is_object($value) && method_exists($value, 'getId') && $value->getId() instanceof Uuid) {
                // An entity: bind its UUID with the uuid type (binary on SQLite, native on PostgreSQL).
                $params[] = new Parameter($name, $value->getId(), 'uuid');
            } else {
                $params[] = new Parameter($name, $value);
            }
        }

        return new ArrayCollection($params);
    }
}
