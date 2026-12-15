<?php

declare(strict_types=1);

namespace App\Entity;

use App\Repository\DepartureRepository;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;
use Symfony\Component\Uid\Uuid;

/**
 * One departure of an excursion, with a limited number of seats. Like room
 * nights, `sold` only changes through conditional SQL updates.
 */
#[ORM\Entity(repositoryClass: DepartureRepository::class)]
#[ORM\Table(name: 'departure')]
#[ORM\Index(name: 'idx_departure_start', columns: ['excursion_id', 'starts_at'])]
class Departure
{
    public const OPEN = 'open';
    public const CANCELLED = 'cancelled';

    #[ORM\Id]
    #[ORM\Column(type: 'uuid')]
    private Uuid $id;

    #[ORM\Column(type: Types::SMALLINT)]
    private int $sold = 0;

    #[ORM\Column(length: 12)]
    private string $status = self::OPEN;

    public function __construct(
        #[ORM\ManyToOne(targetEntity: Excursion::class)]
        #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
        private Excursion $excursion,
        /** UTC. */
        #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
        private \DateTimeImmutable $startsAt,
        #[ORM\Column(type: Types::SMALLINT)]
        private int $capacity,
    ) {
        $this->id = Uuid::v7();
    }

    public function cancel(): void
    {
        $this->status = self::CANCELLED;
    }

    public function getId(): Uuid
    {
        return $this->id;
    }

    public function getExcursion(): Excursion
    {
        return $this->excursion;
    }

    public function getStartsAt(): \DateTimeImmutable
    {
        return $this->startsAt;
    }

    public function getCapacity(): int
    {
        return $this->capacity;
    }

    public function getSold(): int
    {
        return $this->sold;
    }

    public function getStatus(): string
    {
        return $this->status;
    }

    public function isOpen(): bool
    {
        return self::OPEN === $this->status;
    }

    public function seatsLeft(): int
    {
        return $this->isOpen() ? max(0, $this->capacity - $this->sold) : 0;
    }
}
